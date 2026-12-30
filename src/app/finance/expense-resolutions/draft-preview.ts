"use server";

import { isIsoDay, seoulToday } from "@/features/approval/approval-effective-policy";
import { revalidatePath } from "next/cache";
import { bankDraftPreparationSelection, type BankDraftBudgetShortage, type BankDraftPreparationSelection, bankDraftStates, canPrepareBankDraftSubmissions, isOwnBankDraft, type BankDraftPreparationRow } from "@/features/finance/bank-draft-submission";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { getResolutionSubject } from "@/features/finance/expense-resolution-display";
import { filterExpenseResolutions, type ExpenseResolutionFilters } from "@/features/finance/expense-resolution-insights";
import { parseExpenseResolutionListRequest, type ExpenseResolutionListItem, type ExpenseResolutionListRequest } from "@/features/finance/expense-resolution-list";
import { listExpenseResolutionPageFromSupabase } from "@/features/finance/expense-resolution-repository";
import { prepareBankDraftSubmissionsAction } from "../expense-authorizations/submission-preparation-actions";

export type DraftPreviewRequest = {
  search: Pick<ExpenseResolutionListRequest, "month" | "query" | "sort" | "attention">;
  filters: ExpenseResolutionFilters;
  selectedIds?: string[];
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
  range: Range;
  date: string;
  rows: (BankDraftPreparationRow & { amount: number })[];
  repairs: { number: string; subject: string; amount: number; plan: RoutePlan }[];
  shortages: BankDraftBudgetShortage[];
  outside: string[];
};
export type DraftPreview = {
  groups: DraftGroup[];
  skipped: { id: string; number: string; subject: string; reason: string; editBudget?: boolean }[];
  completed: { id: string; number: string; subject: string }[];
  scopeIds: string[];
  canAdjust: boolean;
};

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

export async function previewActionableDrafts({ search, filters, selectedIds }: DraftPreviewRequest): Promise<DraftPreview> {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("통장 선출금 초안 상신 권한이 없습니다.");
  const request = parseExpenseResolutionListRequest({
    scope: "actionable", q: search.query, month: search.month, sort: search.sort, attention: search.attention,
  });
  const list = await listExpenseResolutionPageFromSupabase({ ...request, allActionable: true }, actor);
  if (!list || list.items.length !== list.pagination.total) throw new Error("처리할 일 목록이 변경되었습니다. 다시 조회해 주세요.");
  const selected = selectedIds ? new Set(selectedIds) : undefined;
  const rows = filterExpenseResolutions(list.items, filters).filter(row => !selected || selected.has(row.id));
  if (selected && rows.length !== selected.size) throw new Error("선택한 문서가 변경되었습니다. 다시 조회해 주세요.");

  const today = seoulToday();
  const years = new Map<string, ExpenseResolutionListItem[]>();
  const groups: DraftGroup[] = [];
  const skipped: DraftPreview["skipped"] = [];
  const completed: DraftPreview["completed"] = [];
  function skip(row: ExpenseResolutionListItem, reason: string, editBudget = false) {
    skipped.push({ id: row.id, number: row.resolutionNo, subject: getResolutionSubject(row), reason, editBudget });
  }
  for (const row of rows) {
    const date = row.actualExpenseDate;
    if (row.approvalStatus === "승인완료") completed.push({ id: row.id, number: row.resolutionNo, subject: getResolutionSubject(row) });
    else if (row.approvalStatus !== "작성중") skip(row, row.workLabel ?? row.approvalStatus);
    else if (row.expenseKind !== "BANK_POST_APPROVAL") skip(row, "통장 선출금 외 문서 · 개별 상신");
    else if (!isOwnBankDraft(row, actor.user_id)) skip(row, "다른 작성자의 문서");
    else if (!date || !isIsoDay(date) || date > today) skip(row, "실제 지출일 확인 필요");
    else {
      const year = date.slice(0, 4);
      if (!years.has(year)) years.set(year, []);
      years.get(year)!.push(row);
    }
  }
  // The preparation workflow accepts at most one year. Its results also include
  // drafts outside the search, so intersect with the filtered list before returning.
  for (const drafts of years.values()) {
    const dates = drafts.map(row => row.actualExpenseDate!).sort();
    const range = { from: dates[0], through: dates[dates.length - 1] };
    const [initial, checks] = await Promise.all([
      prepareBankDraftSubmissionsAction(range), cleanup(actor, range) as Promise<CleanupCheck[]>,
    ]);
    const plans = new Map(checks.map(check => [check.id, check]));
    const ids = new Set(drafts.map(row => row.id));
    const outside = initial.rows.filter(row => !ids.has(row.id) && row.reviewDetail?.canExclude).map(row => row.id);
    const preview = outside.length ? await prepareBankDraftSubmissionsAction(range, undefined, undefined, outside) : initial;
    const byId = new Map(preview.rows.map(row => [row.id, row]));
    const group: DraftGroup = { range, date: preview.date, rows: [], repairs: [], shortages: [], outside };
    const shortageIds = new Set<string>();
    for (const draft of drafts) {
      const row = byId.get(draft.id);
      const plan = plans.get(draft.id);
      if (plan && "prior" in plan) {
        skip(draft, "기존 상신·결재 이력 확인 필요");
      } else if (!row || row.version !== draft.authorization?.version || row.updatedAt !== draft.workUpdatedAt || row.date !== draft.actualExpenseDate) {
        skip(draft, "문서 변경 또는 연결 상태 확인 필요");
      } else if (plan && (row.state === "RECORD_REVIEW" && plan.repairRoute || row.state === "BUDGET_REVIEW" && plan.choice)
        && plan.updatedAt === row.updatedAt && plan.version === row.version && plan.referenceDate === preview.date) {
        group.repairs.push({ number: draft.resolutionNo, subject: getResolutionSubject(draft), amount: draft.totalPaymentAmount, plan });
      } else if (row.state === "PREPARE" || row.state === "READY") {
        group.rows.push({ ...row, amount: draft.totalPaymentAmount });
      } else {
        if (row.state === "BUDGET_SHORTAGE" && row.budget) shortageIds.add(row.budget.id);
        skip(draft, bankDraftStates[row.state] ?? "상신 조건 확인 필요", ["BUDGET_REVIEW", "CLASSIFICATION_REVIEW", "ALLOCATION_REVIEW"].includes(row.state));
      }
    }
    group.shortages = (preview.shortages ?? []).filter(item => shortageIds.has(item.budgetId));
    if (group.rows.length || group.repairs.length || group.shortages.length) groups.push(group);
  }
  return { groups, skipped, completed, scopeIds: rows.map(row => row.id), canAdjust: actor.permissions.includes("ADMIN") };
}
