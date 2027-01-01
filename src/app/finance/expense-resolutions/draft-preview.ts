"use server";

import { draftAutomation } from "@/features/finance/expense-payment-review.server";
import { loadVendorContext } from "@/features/finance/vendor-context.server";
import { draftPurpose, explicitAccount, suggestVendor, specialPurpose, type VendorDraft, type VendorChoice } from "@/features/finance/vendor-classification";
import { listExpenseBudgetProfiles } from "@/features/finance/budget-profile-repository";
import { projectAnnualExpenseBudget } from "@/features/finance/expense-resolution-budget-refresh";
import { isIsoDay, seoulToday } from "@/features/approval/approval-effective-policy";
import { revalidatePath } from "next/cache";
import { bankDraftPreparationSelection, type BankDraftBudgetShortage, type BankDraftPreparationSelection, bankDraftStates, canPrepareBankDraftSubmissions, isOwnBankDraft, type BankDraftPreparationRow } from "@/features/finance/bank-draft-submission";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { financeFailure } from "@/features/finance/finance-access-error";
import { parseBankDraftSupplement, salaryReasons, type BankDraftSupplement } from "@/features/finance/bank-draft-supplement";
import { validateSavedExpenseResolution } from "@/features/finance/expense-resolution-domain";
import { evaluateDirectExpensePolicy } from "@/features/finance/direct-expense-policy";
import { validateExpenseCompliance, type ExpenseComplianceSettings } from "@/features/finance/expense-compliance";
import { getExpenseComplianceSettings } from "@/features/finance/expense-compliance-repository";
import { getResolutionSubject } from "@/features/finance/expense-resolution-display";
import { filterExpenseResolutions, type ExpenseResolutionFilters } from "@/features/finance/expense-resolution-insights";
import { parseExpenseResolutionListRequest, type ExpenseResolutionListItem, type ExpenseResolutionListRequest } from "@/features/finance/expense-resolution-list";
import { expenseProject, standardProject } from "@/features/finance/expense-project";
import { listExpenseResolutionPageFromSupabase } from "@/features/finance/expense-resolution-repository";
import { prepareBankDraftSubmissionsAction } from "../expense-authorizations/submission-preparation-actions";

export type DraftPreviewRequest = {
  search: Pick<ExpenseResolutionListRequest, "month" | "query" | "sort" | "attention" | "project">;
  filters: ExpenseResolutionFilters;
  selectedIds: string[];
  resume?: boolean;
  deferredIds?: string[];
};

type RoutePlan = {
  id: string;
  version: number;
  updatedAt: string;
  referenceDate: string;
  repairRoute: boolean;
  choice: { budgetId: string; name: string; detailId: string; detail: string } | null;
};
type CleanupCheck = RoutePlan | { id: string; prior: true };
type Range = { from: string; through: string };
export type DraftGroup = {
  fillReasons?: boolean;
  range: Range;
  date: string;
  rows: (BankDraftPreparationRow & { amount: number })[];
  classification?: { choices: VendorChoice[]; drafts: VendorDraft[]; available?: Record<string, number> };
  budgetRows?: BankDraftPreparationRow[];
  supplements: (BankDraftPreparationSelection & {
    office?: boolean; project?: string; number: string; subject: string; amount: number;
    salary?: { hasSkip: boolean; hasPost: boolean };
  })[];
  repairs: { number: string; subject: string; amount: number; plan: RoutePlan }[];
  shortages: BankDraftBudgetShortage[];
  outside: string[];
};
export type DraftPreview = {
  groups: DraftGroup[];
  skipped: { id: string; number: string; subject: string; amount: number; reason: string; editBudget?: boolean; editDraft?: boolean }[];
  completed: { id: string; number: string; subject: string }[];
  scopeIds: string[];
  scopeAmount: number;
  canAdjust: boolean;
  groupRecurring?: boolean;
};

type ReviewDocument = ExpenseResolutionListItem & NonNullable<ExpenseResolutionListItem["workFields"]>;

function checkDocument(doc: ReviewDocument, settings: ExpenseComplianceSettings | null, budget: BankDraftPreparationRow["budget"]) {
  const errors = validateSavedExpenseResolution(doc).errors;
  let office = false;
  if (doc.creationSource === "DIRECT") {
    const policy = evaluateDirectExpensePolicy({ ...doc, budgetItem: budget?.name || doc.budgetItem, amount: doc.totalPaymentAmount, source: "DIRECT" }, settings ?? undefined);
    office = policy.decision === "ALLOWED" && doc.expenseType === "운영비" && !!budget && !budget.projectFund && budget.remaining >= 0
      && !specialPurpose.test([doc.subject, doc.reason, doc.memo, doc.operationExpenseDetail, budget.name].join(" "));
    if (policy.decision === "REQUIRED") errors.push("승인된 기안을 연결해야 합니다.", ...policy.reasons);
    if (!doc.approvalSkipReason?.trim()) errors.push("기안 생략 사유가 필요합니다.");
  }
  errors.push(...validateExpenseCompliance({
    expenseKind: "BANK_POST_APPROVAL", actualExpenseDate: doc.actualExpenseDate, postApprovalReason: doc.postApprovalReason,
    bankTransactionId: doc.bankTransactionId, bankTransactionCount: doc.bankTransactions?.length,
    evidenceKind: doc.evidenceKind ?? "NONE", evidenceStatus: doc.evidenceStatus ?? "NONE",
    missingEvidenceReason: doc.missingEvidenceReason, settings: settings ?? undefined,
  }).errors);
  return { errors: [...new Set(errors)], office };
}

function reviewFields(row: ExpenseResolutionListItem, settings: ExpenseComplianceSettings | null, budget: BankDraftPreparationRow["budget"]) {
  if (!row.workFields) return { errors: ["필수 항목을 다시 확인해 주세요."] };
  const doc = { ...row, ...row.workFields };
  const check = checkDocument(doc, settings, budget);
  const bankDraft = doc.creationSource === "DIRECT" && doc.resolutionType === "SINGLE"
    && doc.expenseBurdenType === "ORGANIZATION_PAID" && doc.bankTransactionId
    && doc.evidenceKind === "BANK_TRANSFER" && doc.evidenceStatus === "GENERAL"
    && doc.evidenceAttached === false && !doc.evidenceFiles?.length
    && !doc.missingEvidenceReason?.trim();
  if (!bankDraft) return check;

  const account = doc.accountAllocations?.[0];
  const projectName = standardProject("일반운영", doc.actualExpenseDate?.slice(0, 4));
  const salary = check.office && budget && (!doc.projectName?.trim() || doc.projectName === projectName)
    && doc.accountAllocations?.length === 1 && account?.accountTitle === "급여" && account.salaryRecipientName?.trim()
    && !account.salaryRecipientDeferred && doc.representativeAccountTitle === "급여"
    && !!doc.budgetId && doc.budgetId === budget.id && !!doc.expenseDetailId && doc.expenseDetailId === budget.detailId
    && doc.budgetItem === budget.name && account.budgetItem === budget.name && /^인건비>급여>(조합장|상근임원|직원)$/.test(budget.name);
  const hasSkip = !!doc.approvalSkipReason?.trim();
  const hasPost = !!doc.postApprovalReason?.trim();
  if (!salary && (doc.projectName?.trim() || hasSkip || hasPost || account?.accountTitle === "급여" || doc.representativeAccountTitle === "급여")) return check;

  // Validate the proposed result as a document, without saving or masking other blockers.
  const proposed = checkDocument({
    ...doc, projectName: doc.projectName || projectName, evidenceStatus: "ALTERNATIVE",
    approvalSkipReason: hasSkip ? doc.approvalSkipReason : salaryReasons.approvalSkipReason,
    postApprovalReason: hasPost ? doc.postApprovalReason : salaryReasons.postApprovalReason,
    missingEvidenceReason: salaryReasons.missingEvidenceReason,
  }, settings, budget);
  if (proposed.errors.length) return { ...check, errors: [...new Set([...check.errors, ...proposed.errors])] };
  return { ...check, supplement: true, salary: salary ? { hasSkip, hasPost } : undefined };
}

export async function supplementActionableDrafts(range: Range, expected: BankDraftPreparationSelection[], outside: string[], fields: BankDraftSupplement) {
  const actor = await requireExpenseActor("MANAGE").catch(error => {
    if (financeFailure(error) === "AUTH_REQUIRED") return null;
    throw error;
  });
  // Return a safe, explicit result before any write. Next redacts thrown errors in production.
  if (!actor) return "AUTH_REQUIRED" as const;
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("초안 보완 권한이 없습니다.");
  const values = parseBankDraftSupplement(fields);
  if (!values || !isIsoDay(range.from) || !isIsoDay(range.through) || range.from > range.through
    || !Array.isArray(expected) || !expected.length || expected.length > 500 || new Set(expected.map(row => row.id)).size !== expected.length) {
    throw new Error("보완 대상과 필수 항목을 확인해 주세요.");
  }
  const { data, error } = await expenseDb().schema("finance").rpc("supplement_bank_drafts", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
    p_expected: expected, p_excluded: outside,
    p_fields: { ...values, projectName: standardProject(values.projectName, range.from.slice(0, 4)) || values.projectName },
  });
  // These RPC failures reject the whole request. Do not expose raw database messages.
  if (error?.code === "P0001") {
    if (error.message === "보완 대상과 필수 항목을 확인해 주세요.") {
      return { error: "서버에서 보완 항목을 허용하지 않아 저장되지 않았습니다. 입력한 기안 생략 사유와 서버의 허용 목록을 확인해 주세요." };
    }
    if (error.message === "보완 대상이 변경되었습니다. 다시 검증해 주세요.") {
      return { error: "보완 대상이 변경되어 저장되지 않았습니다. 다시 검증한 뒤 선택한 문서를 확인해 주세요." };
    }
    return { error: "결의서 검증을 통과하지 못해 보완 내용이 저장되지 않았습니다. 다시 검증해 주세요." };
  }
  if (error?.code === "PGRST202") return { error: "서버에 일괄 보완 기능이 준비되지 않아 저장되지 않았습니다. 관리자에게 문의해 주세요." };
  if (error || data !== expected.length) throw new Error("보완 대상을 다시 검증해 주세요.");
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/expense-authorizations");
  return data as number;
}

async function cleanup(actor: Awaited<ReturnType<typeof requireExpenseActor>>, range: Range, expected?: RoutePlan[]) {
  const { data, error } = await expenseDb().schema("finance").rpc("cleanup_bank_drafts", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
    p_expected: expected ?? null,
  });
  if (error || !Array.isArray(data)) throw new Error("초안 정리 대상이 변경되었거나 조회할 수 없습니다.");
  return data;
}

// Keep the approval request separate. The database recomputes the proposed
// repairs and the budget workflow checks the exact returned versions again.
export async function prepareActionableDrafts(range: Range, plans: RoutePlan[], expected: BankDraftPreparationSelection[], outside: string[]) {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("상신 준비 권한이 없습니다.");
  const checked = new Map(expected.map(row => [row.id, row]));
  if (plans.length) {
    const changed: Pick<RoutePlan, "id" | "version" | "updatedAt">[] = await cleanup(actor, range, plans);
    revalidatePath("/finance/expense-resolutions");
    revalidatePath("/finance/expense-authorizations");
    const byId = new Map(plans.map(plan => [plan.id, plan]));
    const refreshed = await prepareBankDraftSubmissionsAction(range, undefined, undefined, outside);
    const rows = new Map(refreshed.rows.map(row => [row.id, row]));
    for (const saved of changed) {
      const plan = byId.get(saved.id);
      const row = rows.get(saved.id);
      if (!plan || row?.state !== "PREPARE" || refreshed.date !== plan.referenceDate
        || row.updatedAt !== saved.updatedAt || row.version !== saved.version) continue;
      if (plan.choice && (row.budget?.id !== plan.choice.budgetId || row.budget.detailId !== plan.choice.detailId)) continue;
      checked.set(row.id, bankDraftPreparationSelection(row, refreshed.date));
    }
    // A newly matched draft can change capacity for an earlier candidate.
    for (const [id, selection] of checked) {
      const row = rows.get(id);
      if (row?.state !== "PREPARE" || selection.version !== row.version || selection.updatedAt !== row.updatedAt) checked.delete(id);
    }
  }
  if (checked.size) await prepareBankDraftSubmissionsAction(range, [...checked.values()], undefined, outside);
  return { cleaned: plans.length, prepared: checked.size };
}

type DraftSearch = Pick<DraftPreviewRequest, "search" | "filters">;

async function matchingDrafts({ search, filters }: DraftSearch, mode: true | "selection") {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("통장 선출금 초안 상신 권한이 없습니다.");
  const request = parseExpenseResolutionListRequest({
    scope: "actionable", q: search.query, month: search.month, sort: search.sort, attention: search.attention, project: search.project,
  });
  const list = await listExpenseResolutionPageFromSupabase({ ...request, allActionable: mode }, actor);
  if (!list || list.items.length !== list.pagination.total) throw new Error("처리할 일 목록이 변경되었습니다. 다시 조회해 주세요.");
  return { actor, matches: filterExpenseResolutions(list.items, filters) };
}

// Freeze the matching IDs on explicit selection. Do not send draft fields or attachments to the client.
export async function selectMatchingBankDrafts(request: DraftSearch) {
  const { actor, matches } = await matchingDrafts(request, "selection");
  return matches.filter(row => isOwnBankDraft(row, actor.user_id))
    .map(({ id, totalPaymentAmount }) => ({ id, totalPaymentAmount }));
}

export async function previewActionableDrafts({ search, filters, selectedIds, resume, deferredIds = [] }: DraftPreviewRequest): Promise<DraftPreview> {
  if (!Array.isArray(selectedIds) || !selectedIds.length) throw new Error("상신할 문서를 선택해 주세요.");
  const { actor, matches } = await matchingDrafts({ search, filters }, true);
  const selected = new Set(selectedIds);
  const rows = matches.filter(row => selected.has(row.id));
  if (!resume && rows.length !== selected.size) throw new Error("선택한 문서가 변경되었습니다. 다시 조회해 주세요.");

  const deferred = new Set(deferredIds);
  const today = seoulToday();
  const years = new Map<string, ExpenseResolutionListItem[]>();
  const groups: DraftGroup[] = [];
  const skipped: DraftPreview["skipped"] = [];
  const completed: DraftPreview["completed"] = [];
  function skip(row: ExpenseResolutionListItem, reason: string, editBudget = false) {
    skipped.push({ id: row.id, amount: row.totalPaymentAmount, number: row.resolutionNo, subject: getResolutionSubject(row), reason, editBudget });
  }
  for (const row of rows) {
    const date = row.actualExpenseDate;
    if (row.approvalStatus === "승인완료") completed.push({ id: row.id, number: row.resolutionNo, subject: getResolutionSubject(row) });
    else if (row.approvalStatus !== "작성중") skip(row, row.workLabel ?? row.approvalStatus);
    else if (row.expenseKind !== "BANK_POST_APPROVAL") skip(row, "통장 선출금 외 문서 · 개별 상신");
    else if (!isOwnBankDraft(row, actor.user_id)) skip(row, "다른 작성자의 문서");
    else if ((row.accountAllocations?.[0]?.accountTitle || row.representativeAccountTitle) === "급여"
      && !row.accountAllocations?.[0]?.salaryRecipientName && !row.workFields?.budgetId) {
      skipped.push({ id: row.id, amount: row.totalPaymentAmount, number: row.resolutionNo, subject: getResolutionSubject(row),
        reason: "수정에서 급여 지급 대상자를 선택해 주세요.", editDraft: true });
    }
    else if (!date || !isIsoDay(date) || date > today) skip(row, "실제 지출일 확인 필요");
    else {
      const year = date.slice(0, 4);
      if (!years.has(year)) years.set(year, []);
      years.get(year)!.push(row);
    }
  }
  // The preparation workflow accepts at most one year. Its results also include
  // drafts outside the search, so intersect with the filtered list before returning.
  const [settings, rules] = await Promise.all([
    years.size ? getExpenseComplianceSettings(actor.organization_id) : null,
    draftAutomation(actor.organization_id),
  ]);
  for (const drafts of years.values()) {
    const dates = drafts.map(row => row.actualExpenseDate!).sort();
    const range = { from: dates[0], through: dates[dates.length - 1] };
    const [initial, checks] = await Promise.all([
      prepareBankDraftSubmissionsAction(range), cleanup(actor, range) as Promise<CleanupCheck[]>,
    ]);
    const plans = new Map(checks.map(check => [check.id, check]));
    const ids = new Set(drafts.map(row => row.id));
    const outside = initial.rows.filter(row => (!ids.has(row.id) || deferred.has(row.id)) && row.reviewDetail?.canExclude).map(row => row.id);
    const preview = outside.length ? await prepareBankDraftSubmissionsAction(range, undefined, undefined, outside) : initial;
    const byId = new Map(preview.rows.map(row => [row.id, row]));
    const group: DraftGroup = { range, date: preview.date, rows: [], supplements: [], repairs: [], shortages: [], outside };
    const catalog = rules.suggest_vendor && drafts.some(d => ["BUDGET_REVIEW", "CLASSIFICATION_REVIEW"].includes(byId.get(d.id)?.state ?? ""))
      ? await loadVendorContext(actor.organization_id, Number(range.from.slice(0, 4)), actor.user_id) : undefined;
    const reviewedIds = new Set<string>();
    const shortageIds = new Set<string>();
    for (const draft of drafts) {
      const row = byId.get(draft.id);
      const plan = plans.get(draft.id);
      if (plan && "prior" in plan) {
        skip(draft, "기존 상신·결재 이력 확인 필요");
      } else if (!row || row.version !== draft.authorization?.version || row.updatedAt !== draft.workUpdatedAt || row.date !== draft.actualExpenseDate) {
        skip(draft, "문서 변경 또는 연결 상태 확인 필요");
      } else if (row.state === "BUDGET_EXCLUDED") {
        (group.budgetRows ??= []).push(row);
        skip(draft, "이번 반영에서 제외");
      } else if (plan && (row.state === "RECORD_REVIEW" && plan.repairRoute || row.state === "BUDGET_REVIEW" && plan.choice)
        && plan.updatedAt === row.updatedAt && plan.version === row.version && plan.referenceDate === preview.date) {
        group.repairs.push({ number: draft.resolutionNo, subject: getResolutionSubject(draft), amount: draft.totalPaymentAmount, plan });
      } else if (row.state === "PREPARE" || row.state === "READY") {
        if (row.budget) {
          (group.budgetRows ??= []).push(row);
          if (row.shortageSubmissionState) {
            shortageIds.add(row.budget.id);
            reviewedIds.add(row.id);
          }
        }
        const check = reviewFields(draft, settings, row.budget);
        if ("supplement" in check) {
          group.supplements.push({ project: expenseProject(draft), ...(check.office ? { office: true } : {}), salary: check.salary,
            id: row.id, version: row.version, updatedAt: row.updatedAt, referenceDate: preview.date,
            number: draft.resolutionNo, subject: getResolutionSubject(draft), amount: draft.totalPaymentAmount });
        } else if (check.errors.length) {
          skipped.push({ id: draft.id, amount: draft.totalPaymentAmount, number: draft.resolutionNo, subject: getResolutionSubject(draft),
            reason: check.errors.join(" "), editDraft: true });
        } else group.rows.push({ ...row, amount: draft.totalPaymentAmount });
      } else {
        if (row.state === "BUDGET_SHORTAGE" && row.budget) {
          (group.budgetRows ??= []).push(row);
          shortageIds.add(row.budget.id);
          reviewedIds.add(row.id);
        }
        const vendor = draft.vendorName?.trim() || draft.representativeVendorName?.trim();
        const account = explicitAccount(draft.accountAllocations?.[0]?.accountTitle) || explicitAccount(draft.representativeAccountTitle);
        if (catalog?.choices.length && vendor && ["BUDGET_REVIEW", "CLASSIFICATION_REVIEW"].includes(row.state)
          && draft.creationSource === "DIRECT" && draft.bankTransactionId && !draft.voucherNo && !draft.voucherStatus
          && !draft.workFields?.budgetId && !draft.workFields?.expenseDetailId && draft.resolutionType === "SINGLE") {
          const purpose = draftPurpose({ ...draft, memo: draft.workFields?.memo ?? "", singleItems: draft.workFields?.singleItems,
            relatedMeeting: draft.workFields?.relatedMeeting ?? "" });
          const result = suggestVendor(catalog, vendor, purpose, account);
          group.classification ??= { choices: catalog.choices, drafts: [] };
          group.classification.drafts.push({ id: draft.id, version: row.version, updatedAt: row.updatedAt, referenceDate: preview.date,
            number: draft.resolutionNo, subject: getResolutionSubject(draft), amount: draft.totalPaymentAmount,
            vendor, account, suggestion: result.choice, reason: result.reason, requiresReview: result.kind === "review" });
          continue;
        }
        skip(draft, bankDraftStates[row.state] ?? "상신 조건 확인 필요", ["BUDGET_REVIEW", "CLASSIFICATION_REVIEW", "ALLOCATION_REVIEW"].includes(row.state));
      }
    }
    if (group.classification) {
      const period = range.through.slice(0, 7);
      const profiles = await listExpenseBudgetProfiles(actor.organization_id, [period]).catch(() => undefined);
      const ids = new Set(group.classification.choices.map(choice => choice.budgetId));
      const available: Record<string, number> = {};
      for (const profile of Object.values(profiles ?? {})) {
        if (!profile.budgetId || !ids.has(profile.budgetId) || profile.budgetPeriod !== period) continue;
        const annual = projectAnnualExpenseBudget(profile, 0);
        if (annual) available[profile.budgetId] = annual.remaining;
      }
      group.classification.available = available;
    }
    group.shortages = (preview.shortages ?? []).filter(item => shortageIds.has(item.budgetId))
      .map(item => item.incidental?.documents.some(doc => !reviewedIds.has(doc.id)) ? { ...item, incidental: undefined } : item);
    if (group.classification || group.budgetRows?.length || group.rows.length || group.supplements.length || group.repairs.length || group.shortages.length) groups.push({ ...group, fillReasons: rules.fill_reasons });
  }
  return { groups, groupRecurring: rules.group_recurring, skipped, completed, scopeIds: rows.map(row => row.id),
    scopeAmount: rows.reduce((sum, row) => sum + row.totalPaymentAmount, 0), canAdjust: actor.permissions.includes("ADMIN") };
}
