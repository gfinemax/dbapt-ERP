import { isExpenseNameSort, sortExpenseNames, type ExpenseNameRow } from "./expense-resolution-name-sort";
import { expenseProject, projectNameOptions, standardProject } from "./expense-project";
import { inboxPage, type InboxIndexRow, type InboxQuery } from "./expense-inbox-list";
import { getResolutionSubject, type ExpenseSubjectFields } from "./expense-resolution-display";
import { expenseSubjectColumns } from "./expense-subject-index";
import { canApproveExpense } from "./expense-access-model";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { expenseBinding, isMissingExpenseBinding, requireExpenseActor, requireExpenseRecord } from "./expense-authorization";
import type { ExpenseAuthorization } from "./expense-authorization";
import type { AccountAllocation, BatchExpenseItem, ManagedExpenseResolution, SingleExpenseItem } from "./expense-resolution-types";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";
import { normalizeExpenseTiming, normalizeInputMethod, normalizeResolutionMode } from "./expense-resolution-domain";
import { draftReviewFields, expenseResolutionListFields, getExpenseResolutionSearchPattern, isPendingExpenseVoucher, nextFinanceMonth, type DraftReviewFields, type ExpenseResolutionListItem, type ExpenseResolutionListPage, type ExpenseResolutionListRequest } from "./expense-resolution-list";
import { hasAccountingPermission, type ReimbursementMember } from "./reimbursement-domain";
import { expenseResolutionWorkLabel } from "./expense-resolution-insights";
import { voucherReviewCategory } from "./expense-voucher-reason";
import { canProcessPayment } from "./expense-payment-status";

export const expenseResolutionRepositorySchema = "finance";

export type ExpenseBankDraftReviewContract = {
  accountSubjectId: string;
  approvalBasisKey: string;
  budgetId: string;
  duplicateResolutionId?: string;
  duplicateResolutionReviewed?: boolean;
  evidencePolicyKey: string;
  expenseDetailId: string;
  purposeKey: string;
  taxPolicyKey: string;
};

type ExpenseResolutionRow = {
  updated_at?: string;
  operating_account_2026?: string | null;
  binding?: ExpenseAuthorization | null;
  resolution_data: ManagedExpenseResolution;
  my_decisions?: { created_at: string; outcome: string; step: string | null }[];
};

const actionableListFields = [
  "id", "approvalStatus", "paymentStatus", "expenseKind", "creationSource", "approvalSkipReason",
  "approvalLine", "approvalPolicy", "approvalParticipants", "approvalRoute", "voucherNo", "voucherStatus",
  "voucherGenerated", "approvedAt", "actualPaidAmount", "paidAt", "disbursedAt", "budgetId", "budgetOverReason",
] as const satisfies readonly (keyof ManagedExpenseResolution)[];

type ExpenseResolutionListRow = ExpenseResolutionListItem & Omit<ExpenseResolutionRow, "resolution_data">;
type ExpenseResolutionWorkRow = Pick<ManagedExpenseResolution, typeof actionableListFields[number]> & {
  binding: ExpenseAuthorization | null;
  budgetCheckStatus?: string;
};

type ExpenseResolutionItemRow = {
  item_data: BatchExpenseItem | SingleExpenseItem;
  item_kind: "BATCH" | "SINGLE";
  item_no: number;
  resolution_id: string;
};

type ExpenseAccountAllocationRow = {
  allocation_data: AccountAllocation;
  resolution_id: string;
};

type ExpenseEvidenceRow = {
  attachment_data?: ExpenseEvidenceAttachment;
  content_type: string;
  evidence_type: string;
  file_size: number;
  id: string;
  item_id: string | null;
  ocr_data: ExpenseEvidenceAttachment["ocrData"];
  ocr_status: ExpenseEvidenceAttachment["ocrStatus"];
  original_filename: string;
  resolution_id: string;
  storage_bucket: string;
  storage_path: string;
  uploaded_at: string;
  uploaded_by_label: string;
};

const expenseResolutionSelect = "resolution_data";

export function mapExpenseResolutionToUpsert(resolution: ManagedExpenseResolution, organizationId?: string) {
  return {
    ...(organizationId ? { organization_id: organizationId } : {}),
    id: resolution.id,
    creation_source: resolution.creationSource ?? (resolution.approvalDocumentId ? "APPROVAL_LINKED" : "DIRECT"),
    direct_expense_decision: resolution.directExpenseDecision ?? "ALLOWED",
    direct_expense_reasons: resolution.directExpenseReasons ?? [],
    approval_skip_reason: resolution.approvalSkipReason ?? null,
    approval_document_id: resolution.approvalDocumentId || null,
    resolution_no: resolution.resolutionNo,
    author_label: resolution.author,
    current_approver_label: resolution.currentApprover ?? null,
    approval_status: resolution.approvalStatus,
    payment_status: resolution.paymentStatus,
    resolution_mode: normalizeResolutionMode(resolution),
    expense_timing: normalizeExpenseTiming(resolution),
    input_method: normalizeInputMethod(resolution),
    execution_method: resolution.executionMethod ?? null,
    expense_burden_type: resolution.expenseBurdenType ?? null,
    original_resolution_id: resolution.originalResolutionId || null,
    settlement_due_date: resolution.settlementDueDate || null,
    settlement_manager_label: resolution.settlementManager ?? null,
    project_name: resolution.projectName || null,
    subject: resolution.subject || null,
    total_payment_amount: resolution.totalPaymentAmount,
    actual_paid_amount: resolution.actualPaidAmount ?? null,
    settlement_status: resolution.settlementStatus,
    voucher_no: resolution.voucherNo ?? null,
    voucher_status: resolution.voucherStatus ?? null,
    expense_kind: resolution.expenseKind ?? "GENERAL",
    expense_detail_id: resolution.expenseDetailId || null,
    accounting_date: resolution.accountingDate || null,
    actual_expense_date: resolution.actualExpenseDate || null,
    drafted_at: resolution.draftedAt || resolution.createdAt,
    approved_at: resolution.approvedAt || null,
    disbursed_at: resolution.disbursedAt || resolution.paidAt || null,
    is_post_approval: resolution.isPostApproval ?? resolution.expenseKind === "BANK_POST_APPROVAL",
    post_approval_reason: resolution.postApprovalReason ?? null,
    evidence_kind: resolution.evidenceKind ?? "NONE",
    evidence_status: resolution.evidenceStatus ?? "NONE",
    missing_evidence_reason: resolution.missingEvidenceReason ?? null,
    actual_spender_label: resolution.advancePayer ?? null,
    settlement_recipient_label: resolution.settlementRecipient ?? null,
    settlement_amount: resolution.settlementAmount ?? (resolution.expenseKind === "PERSONAL_REIMBURSEMENT" ? resolution.totalPaymentAmount : null),
    settlement_completed_at: resolution.settlementCompletedAt || null,
    bank_transaction_id: resolution.bankTransactionId || null,
    budget_id: resolution.budgetId || null,
    budget_month: resolution.budgetMonth || null,
    resolution_data: stripExpenseAuthorization(resolution),
    updated_at: new Date().toISOString(),
  };
}

export function mapExpenseResolutionItemsToRows(resolution: ManagedExpenseResolution) {
  const batchRows = resolution.expenseItems.map((item, index) => ({
    id: item.id,
    item_data: item,
    item_kind: "BATCH" as const,
    item_no: item.itemNo || index + 1,
    resolution_id: resolution.id,
    supply_amount: Number(item.supplyAmount) || 0,
    total_amount: item.totalAmount,
    updated_at: new Date().toISOString(),
    vat_amount: Number(item.vatAmount) || 0,
  }));
  const singleRows = (resolution.singleItems ?? []).map((item, index) => ({
    id: item.id,
    item_data: item,
    item_kind: "SINGLE" as const,
    item_no: index + 1,
    resolution_id: resolution.id,
    supply_amount: item.supplyAmount,
    total_amount: item.totalAmount,
    updated_at: new Date().toISOString(),
    vat_amount: item.vatAmount,
  }));
  return [...batchRows, ...singleRows];
}

export function mapExpenseAccountAllocationsToRows(resolution: ManagedExpenseResolution) {
  return (resolution.accountAllocations ?? []).map((allocation) => ({
    account_title: allocation.accountTitle,
    allocation_data: allocation,
    amount: Number(allocation.amount) || 0,
    budget_item: allocation.budgetItem || null,
    description: allocation.description || null,
    id: allocation.id,
    item_id: null,
    resolution_id: resolution.id,
    updated_at: new Date().toISOString(),
  }));
}

export function mapExpenseEvidenceToRows(resolution: ManagedExpenseResolution) {
  return (resolution.evidenceFiles ?? []).map((attachment) => ({
    content_type: attachment.contentType,
    evidence_type: attachment.evidenceType,
    file_size: attachment.fileSize,
    id: attachment.id,
    item_id: attachment.itemId ?? null,
    ocr_data: attachment.ocrData,
    ocr_status: attachment.ocrStatus,
    original_filename: attachment.fileName,
    resolution_id: resolution.id,
    storage_bucket: attachment.storageBucket,
    storage_path: attachment.storagePath,
    uploaded_at: attachment.uploadedAt,
    uploaded_by_label: attachment.uploadedBy,
    updated_at: new Date().toISOString(),
  }));
}

export function hydrateExpenseResolutionChildren(
  resolutions: ManagedExpenseResolution[],
  itemRows: ExpenseResolutionItemRow[],
  allocationRows: ExpenseAccountAllocationRow[],
  evidenceRows: ExpenseEvidenceRow[] = [],
) {
  const itemRowsByResolution = groupRowsByResolution(itemRows);
  const allocationRowsByResolution = groupRowsByResolution(allocationRows);
  const evidenceRowsByResolution = groupRowsByResolution(evidenceRows);

  return resolutions.map((resolution) => {
    const matchingItems = (itemRowsByResolution.get(resolution.id) ?? [])
      .sort((first, second) => first.item_no - second.item_no);
    const batchItems = matchingItems.filter((row) => row.item_kind === "BATCH").map((row) => row.item_data as BatchExpenseItem);
    const singleItems = matchingItems.filter((row) => row.item_kind === "SINGLE").map((row) => row.item_data as SingleExpenseItem);
    const accountAllocations = (allocationRowsByResolution.get(resolution.id) ?? [])
      .map((row) => row.allocation_data);
    const evidenceFiles = (evidenceRowsByResolution.get(resolution.id) ?? [])
      .map((row) => ({
        contentType: row.content_type,
        evidenceType: row.evidence_type,
        fileName: row.original_filename,
        fileSize: row.file_size,
        id: row.id,
        itemId: row.item_id ?? undefined,
        ocrData: row.ocr_data,
        ocrStatus: row.ocr_status,
        storageBucket: row.storage_bucket,
        storagePath: row.storage_path,
        uploadedAt: row.uploaded_at,
        uploadedBy: row.uploaded_by_label,
      } satisfies ExpenseEvidenceAttachment));

    return {
      ...resolution,
      accountAllocations: accountAllocations.length ? accountAllocations : resolution.accountAllocations,
      expenseItems: batchItems.length ? batchItems : resolution.expenseItems,
      evidenceAttached: evidenceFiles.length > 0 || resolution.evidenceAttached,
      evidenceFiles: evidenceFiles.length ? evidenceFiles : resolution.evidenceFiles,
      evidenceMaterials: evidenceFiles.length ? evidenceFiles.map((file) => file.fileName) : resolution.evidenceMaterials,
      singleItems: singleItems.length ? singleItems : resolution.singleItems,
    };
  });
}

function groupRowsByResolution<Row extends { resolution_id: string }>(rows: Row[]) {
  const groupedRows = new Map<string, Row[]>();
  for (const row of rows) {
    const matchingRows = groupedRows.get(row.resolution_id);
    if (matchingRows) matchingRows.push(row);
    else groupedRows.set(row.resolution_id, [row]);
  }
  return groupedRows;
}

export async function listExpenseResolutionsFromSupabase(verifiedActor?: ReimbursementMember): Promise<ManagedExpenseResolution[] | null> {
  const actor = verifiedActor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .schema(expenseResolutionRepositorySchema)
    .from("expense_resolutions")
    .select(expenseResolutionSelect)
    .eq("organization_id", actor.organization_id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false });

  if (error) throw new Error(`Failed to list expense resolutions: ${error.message}`);
  const sourceRows = (data ?? []) as ExpenseResolutionRow[];
  if (!sourceRows.length) return [];
  return hydrateExpenseResolutionRows(supabase, actor, sourceRows);
}

export async function listExpenseApprovalInboxCandidatesFromSupabase(
  verifiedActor?: ReimbursementMember,
): Promise<ManagedExpenseResolution[] | null> {
  const actor = verifiedActor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) return null;

  const candidates: ManagedExpenseResolution[] = [];
  const size = 200;
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.schema("finance").from("expense_resolutions")
      .select("resolution_data,operating_account_2026,binding:expense_authorization_bindings!inner(author_user_id,steps,version)")
      .eq("organization_id", actor.organization_id).eq("binding.organization_id", actor.organization_id)
      .contains("binding.steps", JSON.stringify([{ approver_user_id: actor.user_id }]))
      .eq("approval_status", "승인대기").is("deleted_at", null)
      .order("updated_at", { ascending: false }).order("id").range(from, from + size - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) candidates.push({ ...row.resolution_data, authorization: row.binding,
      operatingAccount: row.operating_account_2026 ?? undefined });
    if (!data || data.length < size) return candidates;
  }
}

export async function loadExpenseInboxPage(actor: ReimbursementMember, query: InboxQuery) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출결의 저장소 연결이 필요해.");
  const documents = () => supabase.schema("finance").from("expense_resolutions");
  async function loadIndex() {
    const index: InboxIndexRow[] = [];
    const size = 500;
    for (let from = 0; ; from += size) {
      const { data, error } = await documents()
        .select(`id,paymentStatus:payment_status,resolutionNo:resolution_no,
          ${query.q ? expenseSubjectColumns : "subject,approvalStatus:approval_status,actualExpenseDate:resolution_data->>actualExpenseDate"},
          author:author_label,currentApprover:current_approver_label,
          representativeVendorName:resolution_data->>representativeVendorName,
          createdAt:resolution_data->>createdAt`)
        .eq("organization_id", actor.organization_id).is("deleted_at", null)
        .order("updated_at", { ascending: false }).order("id").range(from, from + size - 1);
      if (error) throw new Error(error.message);
      for (const row of (data ?? []) as unknown as (InboxIndexRow & ExpenseSubjectFields)[]) {
        index.push(query.q ? { ...row, subject: [row.subject, getResolutionSubject(row)].join(" ") } : row);
      }
      if (!data || data.length < size) return index;
    }
  }
  const [index, candidates] = await Promise.all([loadIndex(), listExpenseApprovalInboxCandidatesFromSupabase(actor)]);
  if (!candidates) throw new Error("지출결의 저장소 연결이 필요해.");
  const pagination = inboxPage(index, candidates.filter(row => canApproveExpense(row, actor)), query);
  const ids = pagination.detailId ? [...pagination.ids, pagination.detailId] : pagination.ids;
  if (!ids.length) return { rows: [], pagination };
  // Pending candidates already contain their snapshots. Re-read bindings during
  // hydration, and only retrieve missing snapshots for other tabs or deep links.
  const snapshots = new Map(candidates.map(row => [row.id, row]));
  const missing = ids.filter(id => !snapshots.has(id));
  if (missing.length) {
    const { data, error } = await documents().select("resolution_data,operating_account_2026")
      .eq("organization_id", actor.organization_id).is("deleted_at", null).in("id", missing);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) snapshots.set(row.resolution_data.id, {
      ...row.resolution_data, operatingAccount: row.operating_account_2026 ?? undefined,
    });
  }
  const pageRows = ids.flatMap(id => {
    const resolution = snapshots.get(id);
    return resolution ? [{ resolution_data: resolution, operating_account_2026: resolution.operatingAccount }] : [];
  });
  const rows = pageRows.length ? await hydrateExpenseResolutionRows(supabase, actor, pageRows) : [];
  return { rows, pagination };
}

export async function listExpenseResolutionPageFromSupabase(
  request: ExpenseResolutionListRequest & { includeId?: string; allActionable?: boolean | "selection" },
  verifiedActor?: ReimbursementMember,
): Promise<{ items: ExpenseResolutionListItem[]; detail?: ManagedExpenseResolution; pagination: ExpenseResolutionListPage } | null> {
  const actor = verifiedActor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) return null;

  const offset = (request.page - 1) * request.pageSize;
  const mine = request.scope === "mine";
  const processed = request.scope === "processed";
  const actionable = request.scope === "actionable";
  const canPay = hasAccountingPermission(actor, "PAY");
  const managesAccounting = hasAccountingPermission(actor, "ADMIN");
  const submittedOnly = mine && request.submittedOnly === true;
  const documentColumns = expenseResolutionListFields.map((field) => `${field}:resolution_data->${field}`).join(",");
  const listSelection = `${documentColumns},operating_account_2026,binding:expense_authorization_bindings${mine ? "!inner" : ""}(author_user_id,steps,version)`;
  const projectSort = request.sort.startsWith("project_");
  const derivedProject = request.project === "" || (request.project !== undefined && standardProject(request.project) === request.project);
  // A custom project is already identical on every matching row. Aliases must be grouped before tie-breaking.
  const fixedProject = projectSort && request.project !== undefined && !derivedProject;
  const nameSort = isExpenseNameSort(request.sort) && !fixedProject ? request.sort : undefined;
  const searchPattern = getExpenseResolutionSearchPattern(request.query);
  // Keep normal searches in Postgres. Only derived names can match a term missing from all stored fields.
  const tokens = searchPattern.toLowerCase().split("%");
  function matches(value: string | undefined, parts = tokens) {
    if (!value) return false;
    const text = value.normalize("NFKC").toLowerCase();
    let start = 0;
    for (const part of parts) {
      const found = text.indexOf(part, start);
      if (found < 0) return false;
      start = found + part.length;
    }
    return true;
  }
  const templateTokens = tokens.map(token => token.replace(/\d/g, "0"));
  const projectSearch = Boolean(searchPattern) && projectNameOptions("0000").some(name => standardProject(name) && matches(name, templateTokens));
  const useIndex = Boolean(nameSort) || derivedProject || projectSearch;
  function inProject(row: ExpenseNameRow & Partial<Pick<ExpenseResolutionListItem, "author" | "currentApprover">>) {
    if (derivedProject && expenseProject(row) !== request.project) return false;
    return !projectSearch || [expenseProject(row), row.projectName, row.resolutionNo, row.subject, row.author,
      row.currentApprover, row.vendorName, row.representativeVendorName, JSON.stringify(row.accountAllocations)]
      .some(value => matches(value));
  }
  const sortFields = nameSort?.startsWith("subject_")
    ? ["id", "resolutionNo", "subject", "approvalStatus", "actualExpenseDate", "resolutionType", "expenseKind",
      "isPostApproval", "accountAllocations", "reason", "projectName", "operationExpenseDetail", "vendorName", "representativeVendorName"]
    : ["id", "resolutionNo", "vendorName", "representativeVendorName"];
  const indexFields = [...new Set([
    ...sortFields,
    ...((nameSort && projectSort) || derivedProject || projectSearch
      ? ["projectName", "actualExpenseDate", "plannedPaymentDate", "createdAt", "expenseType", "subject", "reason"] : []),
    ...(projectSearch ? ["author", "currentApprover", "accountAllocations"] : []),
  ])];
  const workFields = useIndex ? [...new Set([...actionableListFields, ...indexFields])] : actionableListFields;
  const indexColumns = indexFields.map(field => `${field}:resolution_data->${field}`).join(",");
  const indexSelection = `${indexColumns},binding:expense_authorization_bindings${mine ? "!inner" : ""}()`;
  const selection = (list: string) => submittedOnly
    ? `${list},submission:expense_workflow_audit_logs()`
    : processed
      ? `${list},my_decisions:expense_workflow_audit_logs!inner(created_at,outcome:after_data->>approvalStatus,step:before_data->>currentApprover)`
      : actionable
        ? `${workFields.map(field => `${field}:resolution_data->${field}`).join(",")},binding:expense_authorization_bindings(author_user_id,steps,version),budgetCheckStatus:resolution_data->budgetSnapshot->>budgetCheckStatus,own:expense_authorization_bindings(),assigned:expense_authorization_bindings()`
        : list;
  const filteredQuery = (columns: string) => {
    let query = supabase
      .schema(expenseResolutionRepositorySchema)
      .from("expense_resolutions")
      .select(columns, actionable || useIndex ? undefined : { count: "exact" })
      .eq("binding.organization_id", actor.organization_id)
      .eq("organization_id", actor.organization_id)
      .is("deleted_at", null);
    if (mine) {
      query = query.eq("binding.author_user_id", actor.user_id);
    }
    if (submittedOnly) {
      // Older documents may have a saved request before UUID-based approval audits existed.
      // For a draft, require an audit of an actual transition; its history alone can contain a failed request.
      const legacyRequestHistory = JSON.stringify(JSON.stringify({ history: [{ actionType: "REQUESTED_APPROVAL" }] }));
      query = query.eq("submission.actor_id", actor.user_id)
        .eq("submission.action", "AUTH:APPROVAL")
        .in("submission.before_data->>approvalStatus", ["작성중", "반려"])
        .eq("submission.after_data->>approvalStatus", "승인대기")
        .or(`submission.not.is.null,and(approval_status.in.(승인대기,승인완료,반려),resolution_data.cs.${legacyRequestHistory})`);
    }
    if (processed) {
      // Both intermediate and final approvals start in 승인대기. This also excludes requests and cancellations.
      query = query.eq("my_decisions.actor_id", actor.user_id)
        .eq("my_decisions.action", "AUTH:APPROVAL")
        .eq("my_decisions.before_data->>approvalStatus", "승인대기")
        .in("my_decisions.after_data->>approvalStatus", ["승인대기", "승인완료", "반려"])
        .order("created_at", { ascending: false, referencedTable: "my_decisions" })
        .order("id", { ascending: false, referencedTable: "my_decisions" })
        .limit(1, { referencedTable: "my_decisions" });
    }
    if (request.project === "") {
      query = query.or('project_name.is.null,project_name.eq.""');
    } else if (request.project !== undefined && !derivedProject) {
      query = query.eq("project_name", request.project);
    }
    if (searchPattern && !projectSearch) {
      const pattern = `%${searchPattern}%`;
      query = query.or([
        `resolution_no.ilike.${pattern}`,
        `subject.ilike.${pattern}`,
        `resolution_data->>accountAllocations.ilike.${pattern}`,
        `project_name.ilike.${pattern}`,
        `author_label.ilike.${pattern}`,
        `current_approver_label.ilike.${pattern}`,
        `resolution_data->>vendorName.ilike.${pattern}`,
        `resolution_data->>representativeVendorName.ilike.${pattern}`,
      ].join(","));
    }
    if (request.month) {
      query = query
        .gte("actual_expense_date", `${request.month}-01`)
        .lt("actual_expense_date", `${nextFinanceMonth(request.month)}-01`);
    }
    if (request.attention === "evidence") {
      query = query.or("resolution_data->>evidenceAttached.is.null,resolution_data->>evidenceAttached.eq.false");
    }
    const missingBudgetReason = 'or(resolution_data->>budgetOverReason.is.null,resolution_data->>budgetOverReason.eq."")';
    const budgetConditions = [
      `and(resolution_data->budgetSnapshot->>budgetCheckStatus.eq."예산항목 선택 필요",${missingBudgetReason})`,
      `and(resolution_data->budgetSnapshot->>budgetCheckStatus.eq.예산초과,${missingBudgetReason})`,
      `and(expense_kind.eq.BANK_POST_APPROVAL,approval_status.in.(작성중,반려),budget_id.is.null,${missingBudgetReason})`,
    ].join(",");
    if (request.attention === "budget") query = query.or(budgetConditions);
    if (request.attention === "accounting") {
      query = query.eq("approval_status", "승인완료").eq("payment_status", "지급완료").or("voucher_status.is.null,voucher_status.neq.전표확정");
    }
    if (actionable) {
      // Binding checks narrow the result in SQL. The existing policy handles current steps
      // and historical approval exceptions before pagination.
      query = query.eq("own.organization_id", actor.organization_id)
        .eq("own.author_user_id", actor.user_id)
        .eq("assigned.organization_id", actor.organization_id)
        .contains("assigned.steps", JSON.stringify([{ approver_user_id: actor.user_id }]))
        .or([
          "and(approval_status.in.(작성중,반려),own.not.is.null)",
          "and(approval_status.eq.승인대기,assigned.not.is.null)",
          ...(canPay ? ["and(approval_status.eq.승인완료,payment_status.in.(지급대기,부분지급))"] : []),
          ...(managesAccounting ? [
            "approval_status.eq.반려",
            `and(approval_status.eq.작성중,or(${budgetConditions}))`,
          ] : []),
        ].join(","));
    }
    return query;
  };
  const query = filteredQuery(selection(useIndex ? indexSelection : listSelection));
  const ascending = request.sort.endsWith("_asc");
  const orderedQuery = request.sort.startsWith("project_")
    ? query.order("project_name", { ascending, nullsFirst: false }).order("resolution_no").order("id")
    : request.sort.startsWith("expense_date_")
      ? query
        .order("actual_expense_date", { ascending, nullsFirst: false })
        .order("resolution_no", { ascending })
        .order("id", { ascending })
      : query
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false });
  async function readRange<Row>(from: number, size: number) {
    const { data, error, count } = await orderedQuery.range(from, from + size - 1)
      .overrideTypes<Row[], { merge: false }>();
    if (error) throw new Error(`Failed to list expense resolutions: ${error.message}`);
    const rows = data ?? [];
    return {
      count: count ?? rows.length,
      rows,
    };
  }
  let items: ExpenseResolutionListItem[];
  let total: number;
  let myDecisions: ExpenseResolutionListPage["myDecisions"];
  // A linked detail can load its children while the list loads.
  // The page already provides guidance when the detail is missing or inaccessible.
  const detailRequest = request.includeId
    ? getExpenseResolutionDetailFromSupabase(request.includeId, actor).catch(() => undefined)
    : undefined;
  if (actionable) {
    const pageLabels = new Map<string, string>();
    const workflowIds = new Map<string, string>();
    const candidates: (ExpenseNameRow & { workLabel: string })[] = [];
    total = 0;
    const batchSize = 150;
    for (let from = 0; ; from += batchSize) {
      const batch = await readRange<ExpenseResolutionWorkRow & ExpenseNameRow>(from, batchSize);
      const rows = batch.rows.filter(inProject);
      const [workflows, approvalHistories] = await Promise.all([
        getActionableResolutionWorkflows(supabase, actor, rows),
        getLegacyWorkApprovalHistories(supabase, actor, rows),
      ]);
      for (const row of rows) {
        const resolution = {
          ...row,
          approvalLine: row.approvalLine ?? [],
          history: approvalHistories.get(row.id) ?? [],
          authorization: row.binding,
          workflowTransactionId: workflows.get(row.id),
        };
        const workLabel = expenseResolutionWorkLabel(resolution, actor, row.budgetCheckStatus);
        if (!workLabel) continue;
        if (resolution.workflowTransactionId) workflowIds.set(row.id, resolution.workflowTransactionId);
        if (nameSort) candidates.push({ ...row, workLabel });
        else if (request.allActionable || (total >= offset && pageLabels.size < request.pageSize)) pageLabels.set(row.id, workLabel);
        total++;
      }
      if (batch.rows.length < batchSize) break;
    }
    if (nameSort) {
      const sorted = sortExpenseNames(candidates, nameSort);
      const page = request.allActionable ? sorted : sorted.slice(offset, offset + request.pageSize);
      for (const row of page) pageLabels.set(row.id, row.workLabel);
    }
    // Keep the PostgREST ID filter bounded even for an all-pages submission preview.
    const ids = [...pageLabels.keys()];
    const byId = new Map<string, ExpenseResolutionListRow & DraftReviewFields>();
    const reviewSelection = draftReviewFields.map(field => `${field}:resolution_data->${field}`).join(",");
    for (let start = 0; start < ids.length; start += 50) {
      const { data, error } = await supabase.schema(expenseResolutionRepositorySchema).from("expense_resolutions")
        .select(request.allActionable === true ? `${listSelection},updated_at,${reviewSelection}` : listSelection)
        .eq("organization_id", actor.organization_id).eq("binding.organization_id", actor.organization_id)
        .is("deleted_at", null).in("id", ids.slice(start, start + 50)).overrideTypes<(ExpenseResolutionListRow & DraftReviewFields)[], { merge: false }>();
      if (error) throw new Error(`Failed to read expense resolution work page: ${error.message}`);
      for (const row of data ?? []) byId.set(row.id, row);
    }
    items = [...pageLabels].flatMap(([id, workLabel]) => {
      const row = byId.get(id);
      return row ? [{ ...toExpenseResolutionListItem(row, row.operating_account_2026, row.binding), workLabel,
        workflowTransactionId: workflowIds.get(id),
        ...(request.allActionable === true ? {
          workUpdatedAt: row.updated_at,
          workFields: Object.fromEntries(draftReviewFields.map(field => [field, row[field] ?? undefined])) as DraftReviewFields,
        } : {}) }] : [];
    });
  } else {
    let rows: ExpenseResolutionListRow[];
    if (useIndex) {
      // Derive titles and projects before pagination, then load just the matching page.
      const index: ExpenseNameRow[] = [];
      const size = 500;
      for (let from = 0; ; from += size) {
        const batch = await readRange<ExpenseNameRow>(from, size);
        index.push(...batch.rows.filter(inProject));
        if (batch.rows.length < size) break;
      }
      total = index.length;
      const ids = (nameSort ? sortExpenseNames(index, nameSort) : index).slice(offset, offset + request.pageSize).map(row => row.id);
      rows = [];
      if (ids.length) {
        const { data, error } = await filteredQuery(selection(listSelection)).in("id", ids)
          .overrideTypes<ExpenseResolutionListRow[], { merge: false }>();
        if (error) throw new Error(`Failed to read sorted expense resolutions: ${error.message}`);
        const byId = new Map(data.map(row => [row.id, row]));
        rows = ids.flatMap(id => byId.get(id) ?? []);
      }
    } else {
      const page = await readRange<ExpenseResolutionListRow>(offset, request.pageSize);
      rows = page.rows;
      total = page.count;
    }
    items = rows.map(row => toExpenseResolutionListItem(row, row.operating_account_2026, row.binding));
    if (processed) {
      myDecisions = {};
      for (const row of rows) {
        const decision = row.my_decisions?.[0];
        if (!decision) continue;
        const label = decision.outcome === "반려" ? "반려" : decision.outcome === "승인완료" ? "최종 승인"
          : decision.step?.endsWith(" 회계검토") ? "회계검토 승인" : "승인";
        myDecisions[row.id] = { label, actedAt: decision.created_at };
      }
    }
  }
  // Only the accounting view needs the live check. A failed check must not block browsing.
  let accountingLabels: Record<string, string> | undefined;
  if (managesAccounting && !request.scope) {
    const ids = items.filter(row => row.approvalStatus === "승인완료" && row.paymentStatus === "지급완료"
      && row.voucherStatus !== "전표확정" && row.voucherStatus !== "전표취소").map(row => row.id);
    if (ids.length) {
      const { data, error } = await supabase.schema("finance").rpc("expense_voucher_queue", {
        p_org: actor.organization_id, p_actor: actor.user_id, p_ids: ids,
      });
      if (!error && Array.isArray(data)) {
        accountingLabels = Object.fromEntries(data.filter(row => ids.includes(row.id)).map(row => [
          row.id, row.voucherStatus === "전표확정" ? "전표확정"
            : row.reason === "증빙 미첨부" ? "증빙 확인 필요" : voucherReviewCategory(row.reason),
        ]));
      }
    }
  }
  let detailOutsidePageId: string | undefined;
  const detail = await detailRequest;
  if (detail) {
    const existingIndex = items.findIndex((item) => item.id === request.includeId);
    if (existingIndex >= 0) items[existingIndex] = { ...detail, workLabel: items[existingIndex].workLabel };
    else {
      detailOutsidePageId = detail.id;
      items = [detail, ...items];
    }
  }
  return {
    items,
    detail,
    pagination: {
      page: request.page,
      pageSize: request.pageSize,
      month: request.month,
      query: request.query,
      ...(request.project !== undefined ? { project: request.project } : {}),
      sort: request.sort,
      ...(request.scope ? { scope: request.scope } : {}),
      ...(submittedOnly ? { submittedOnly } : {}),
      ...(request.attention ? { attention: request.attention } : {}),
      ...(detailOutsidePageId ? { detailOutsidePageId } : {}),
      ...(accountingLabels ? { accountingLabels } : {}),
      ...(myDecisions ? { myDecisions } : {}),
      total,
      totalPages: Math.max(1, Math.ceil(total / request.pageSize)),
    },
  };
}

function toExpenseResolutionListItem(
  row: ExpenseResolutionListItem,
  operatingAccount: string | null | undefined,
  authorization: ExpenseAuthorization | null | undefined,
): ExpenseResolutionListItem {
  const fields = Object.fromEntries(expenseResolutionListFields.map(field => [field, row[field] ?? undefined]));
  return {
    ...fields,
    expenseItems: row.expenseItems ?? [],
    operatingAccount: operatingAccount ?? undefined,
    authorization: authorization ?? null,
  } as ExpenseResolutionListItem;
}

async function getNextExpenseResolutionNo(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  organizationId: string,
) {
  const year = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
  const prefix = `지결-${year}-`;
  const { data, error } = await supabase
    .schema(expenseResolutionRepositorySchema)
    .from("expense_resolutions")
    .select("resolution_no")
    .eq("organization_id", organizationId)
    .like("resolution_no", `${prefix}%`)
    .order("resolution_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Failed to determine the next expense resolution number: ${error.message}`);
  const latestSequence = Number(data?.resolution_no?.slice(prefix.length));
  return `${prefix}${String(Number.isSafeInteger(latestSequence) ? latestSequence + 1 : 1).padStart(4, "0")}`;
}

export async function getNextExpenseResolutionNoFromSupabase(verifiedActor?: ReimbursementMember) {
  const actor = verifiedActor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  return getNextExpenseResolutionNo(supabase, actor.organization_id);
}

async function hydrateExpenseResolutionRows(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  actor: ReimbursementMember,
  sourceRows: ExpenseResolutionRow[],
) {
  const resolutionIds = sourceRows.map((row) => row.resolution_data.id);
  const [
    { data: bindingRows, error: bindingError },
    { data: itemData, error: itemError },
    { data: allocationData, error: allocationError },
    { data: evidenceData, error: evidenceError },
    { data: workflowData, error: workflowError },
  ] = await Promise.all([
    supabase.schema("finance").from("expense_authorization_bindings")
      .select("resolution_id,author_user_id,steps,version")
      .eq("organization_id", actor.organization_id)
      .in("resolution_id", resolutionIds),
    supabase
      .schema(expenseResolutionRepositorySchema)
      .from("expense_resolution_items")
      .select("resolution_id,item_kind,item_no,item_data")
      .in("resolution_id", resolutionIds)
      .order("item_no", { ascending: true }),
    supabase
      .schema(expenseResolutionRepositorySchema)
      .from("expense_account_allocations")
      .select("resolution_id,allocation_data")
      .in("resolution_id", resolutionIds)
      .order("created_at", { ascending: true }),
    supabase
      .schema(expenseResolutionRepositorySchema)
      .from("expense_resolution_evidence")
      .select("id,resolution_id,item_id,evidence_type,storage_bucket,storage_path,original_filename,content_type,file_size,ocr_status,ocr_data,uploaded_by_label,uploaded_at")
      .in("resolution_id", resolutionIds)
      .order("uploaded_at", { ascending: true }),
    supabase
      .schema("finance")
      .from("workflow_transactions")
      .select("id,source_id")
      .eq("organization_id", actor.organization_id)
      .eq("source_kind", "RESOLUTION")
      .in("source_id", resolutionIds),
  ]);
  if (bindingError && !isMissingExpenseBinding(bindingError)) throw new Error("지출결의 계정 연결을 확인하지 못했습니다.");
  if (itemError) throw new Error(`Failed to list expense resolution items: ${itemError.message}`);
  if (allocationError) throw new Error(`Failed to list expense account allocations: ${allocationError.message}`);
  if (evidenceError) throw new Error(`Failed to list expense evidence: ${evidenceError.message}`);
  if (workflowError) throw new Error(`Failed to list integrated expense links: ${workflowError.message}`);
  const bindingMap = new Map(((bindingRows ?? []) as (ExpenseAuthorization & { resolution_id: string })[]).map(binding => [binding.resolution_id, binding]));
  const workflowMap = new Map(((workflowData ?? []) as { id: string; source_id: string }[]).map(item => [item.source_id, item.id]));
  const resolutions = sourceRows.map(row => ({
    ...row.resolution_data,
    operatingAccount: row.operating_account_2026 ?? undefined,
    authorization: bindingMap.get(row.resolution_data.id) ?? null,
    workflowTransactionId: workflowMap.get(row.resolution_data.id),
  }));
  return hydrateExpenseResolutionChildren(
    resolutions,
    (itemData ?? []) as ExpenseResolutionItemRow[],
    (allocationData ?? []) as ExpenseAccountAllocationRow[],
    (evidenceData ?? []) as ExpenseEvidenceRow[],
  );
}

async function getActionableResolutionWorkflows(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  actor: ReimbursementMember,
  sourceRows: ExpenseResolutionWorkRow[],
) {
  const ids = sourceRows.filter(row => canProcessPayment(row) || isPendingExpenseVoucher(row)).map(row => row.id);
  const { data: workflowData, error: workflowError } = ids.length
    ? await supabase.schema("finance").from("workflow_transactions")
      .select("id,source_id")
      .eq("organization_id", actor.organization_id)
      .eq("source_kind", "RESOLUTION")
      .in("source_id", ids)
    : { data: [], error: null };
  if (workflowError) throw new Error(`Failed to list integrated expense links: ${workflowError.message}`);
  return new Map(((workflowData ?? []) as { id: string; source_id: string }[]).map(item => [item.source_id, item.id]));
}

async function getLegacyWorkApprovalHistories(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  actor: ReimbursementMember,
  workRows: ExpenseResolutionWorkRow[],
) {
  const ids = workRows.filter(row => row.approvalStatus === "승인대기" && !row.approvalPolicy && row.approvalRoute === "SECRETARY_CHAIR")
    .map(row => row.id);
  if (!ids.length) return new Map<string, ManagedExpenseResolution["history"]>();
  const { data, error } = await supabase.schema(expenseResolutionRepositorySchema).from("expense_resolutions")
    .select("id,history:resolution_data->history").eq("organization_id", actor.organization_id).is("deleted_at", null).in("id", ids)
    .overrideTypes<{ id: string; history: ManagedExpenseResolution["history"] | null }[], { merge: false }>();
  if (error) throw new Error(`Failed to read legacy expense approval history: ${error.message}`);
  return new Map((data ?? []).map(row => [row.id, row.history ?? []]));
}

export async function getExpenseResolutionDetailFromSupabase(id: string, verifiedActor?: ReimbursementMember) {
  const actor = verifiedActor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.schema(expenseResolutionRepositorySchema).from("expense_resolutions")
    .select("resolution_data,operating_account_2026")
    .eq("id", id)
    .eq("organization_id", actor.organization_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) throw new Error("조회 권한이 있는 지출결의서를 찾을 수 없습니다.");
  const [resolution] = await hydrateExpenseResolutionRows(supabase, actor, [data as ExpenseResolutionRow]);
  return resolution;
}

export async function getExpenseResolutionSnapshotFromSupabase(id: string, verifiedActor?: ReimbursementMember) {
  const { resolution, binding } = await requireExpenseRecord(id, false, verifiedActor);
  return { ...resolution, authorization: binding };
}

// AFTER triggers can change the voucher after the command builds its return value.
// Fetch the committed documents together so navigating to the next one shows the real outcome.
async function refreshApprovedRows(rows: ManagedExpenseResolution[], actor: ReimbursementMember) {
  const ids = rows.filter(row => row.approvalStatus === "승인완료").map(row => row.id);
  if (!ids.length) return rows;
  try {
    const { data, error } = await getSupabaseServerClient()!.schema("finance").from("expense_resolutions")
      .select("id,resolution_data").eq("organization_id", actor.organization_id).is("deleted_at", null).in("id", ids);
    if (error) throw error;
    const latest = new Map(data.map(row => [row.id, row.resolution_data as ManagedExpenseResolution]));
    return rows.map(row => latest.get(row.id) ?? row);
  } catch (error) {
    console.warn("[expense-approval] 전표 상태 재조회 실패", error);
    return rows;
  }
}

export async function commitExpenseCommand(
  command: string,
  id: string,
  expected: ManagedExpenseResolution | null,
  payload: Record<string, unknown>,
  key: string,
  options?: { actor: ReimbursementMember; includeAuthorization: false },
) {
  const actor = options?.actor ?? await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출 저장소가 설정되지 않았습니다.");
  const { data, error } = await supabase.schema("finance").rpc("legacy_expense_command", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_command: command, p_id: id,
    p_expected: expected ? stripExpenseAuthorization(expected) : null, p_payload: payload, p_key: key,
  });
  if (error) throw new Error(error.message);
  if (options?.includeAuthorization === false || command === "BIND" || command.startsWith("FACT_")) return data;
  const [saved] = command === "APPROVAL" ? await refreshApprovedRows([data], actor) : [data];
  return { ...saved, authorization: await expenseBinding(id, actor) } as ManagedExpenseResolution;
}

export async function commitExpenseApprovalBatch(
  items: Array<{ id: string; expected: ManagedExpenseResolution; payload: Record<string, unknown> }>,
  key: string,
) {
  const actor = await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출 저장소가 설정되지 않았습니다.");
  const { data, error } = await supabase.schema("finance").rpc("legacy_expense_approval_batch", {
    p_org: actor.organization_id,
    p_actor: actor.user_id,
    p_items: items.map((item) => ({
      id: item.id,
      expected: stripExpenseAuthorization(item.expected),
      payload: item.payload,
    })),
    p_key: key,
  });
  if (error) throw new Error(error.message);
  const results = (data as { results?: ManagedExpenseResolution[] } | null)?.results;
  if (!Array.isArray(results) || results.length !== items.length) {
    throw new Error("일괄 결재 처리 결과를 확인하지 못했습니다.");
  }
  const [latest, bindings] = await Promise.all([
    refreshApprovedRows(results, actor),
    supabase.schema("finance").from("expense_authorization_bindings")
      .select("resolution_id,author_user_id,steps,version").eq("organization_id", actor.organization_id)
      .in("resolution_id", results.map(row => row.id)),
  ]);
  const byId = new Map((bindings.data ?? []).map(binding => [binding.resolution_id, binding]));
  return latest.map(row => ({ ...row, authorization: byId.get(row.id) ?? null } as ManagedExpenseResolution));
}

export async function commitExpenseSaveBatch(
  items: Array<{ resolution: ManagedExpenseResolution; reviewContract: ExpenseBankDraftReviewContract }>,
  month: string,
  key: string,
) {
  validateExpenseSaveBatchInput(items, month);
  const actor = await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출 저장소가 설정되지 않았습니다.");
  if (!/^\d{4}-\d{2}-01$/.test(month)) throw new Error("월별 초안 기준은 월의 첫날이어야 합니다.");
  const payloadItems = items.map(({ resolution, reviewContract }) => {
    const draft = stripExpenseAuthorization(resolution);
    return {
      expected: null,
      id: draft.id,
      payload: mapExpenseResolutionSavePayload(draft, actor.organization_id),
      review_contract: reviewContract,
    };
  });
  const { data, error } = await supabase.schema("finance").rpc("legacy_expense_save_batch", {
    p_actor: actor.user_id,
    p_items: payloadItems,
    p_key: key,
    p_month: month,
    p_org: actor.organization_id,
  });
  if (error) throw new Error(error.message);
  const results = (data as { results?: ManagedExpenseResolution[] } | null)?.results;
  if (!Array.isArray(results) || results.length !== items.length) throw new Error("월별 초안 저장 결과를 확인하지 못했습니다.");
  return results;
}

export function validateExpenseSaveBatchInput(
  items: Array<{ resolution: ManagedExpenseResolution; reviewContract: ExpenseBankDraftReviewContract }>,
  month: string,
  today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }),
) {
  if (!items.length || items.length > 200) throw new Error("월별 초안은 1건 이상 200건 이하만 저장할 수 있습니다.");
  if (!/^\d{4}-\d{2}-01$/.test(month)) throw new Error("월별 초안 기준은 월의 첫날이어야 합니다.");
  for (const { resolution } of items) {
    if (resolution.approvalStatus !== "작성중" || resolution.paymentStatus !== "지급전" || resolution.expenseKind !== "BANK_POST_APPROVAL" || !resolution.isPostApproval) {
      throw new Error(`${resolution.resolutionNo}: 작성중·지급전·통장 선출금 사후결의 초안만 월별 저장할 수 있습니다.`);
    }
    if (resolution.createdAt.slice(0, 10) !== today || (resolution.draftedAt && resolution.draftedAt.slice(0, 10) !== today)) {
      throw new Error(`${resolution.resolutionNo}: 작성일은 실제 저장일을 사용해야 합니다.`);
    }
    if (resolution.approvedAt || resolution.disbursedAt || resolution.voucherNo || resolution.voucherGenerated) {
      throw new Error(`${resolution.resolutionNo}: 승인·지급·전표 결과가 없는 초안만 저장할 수 있습니다.`);
    }
    if (!resolution.bankTransactions?.length) throw new Error(`${resolution.resolutionNo}: 원천 통장거래가 필요합니다.`);
    const sourceDates = resolution.bankTransactions.map((transaction) => transaction.transactionDate).toSorted();
    if (sourceDates.some((date) => `${date.slice(0, 7)}-01` !== month)) throw new Error(`${resolution.resolutionNo}: 한 회계월의 통장거래만 함께 저장할 수 있습니다.`);
    if (resolution.actualExpenseDate !== sourceDates.at(-1)) throw new Error(`${resolution.resolutionNo}: 실제 지출일은 묶음의 마지막 원천 거래일이어야 합니다.`);
    if (resolution.budgetMonth !== month) throw new Error(`${resolution.resolutionNo}: 예산 귀속월이 월별 저장 기준과 다릅니다.`);
  }
}

export function stripExpenseAuthorization(resolution: ManagedExpenseResolution) {
  const result = { ...resolution };
  delete result.authorization;
  delete result.operatingAccount;
  return result;
}

export function mapExpenseDisbursementUpdate(
  resolution: ManagedExpenseResolution,
  expected: { paymentStatus: ManagedExpenseResolution["paymentStatus"] },
) {
  const snapshot = stripExpenseAuthorization(resolution);
  if (resolution.paymentStatus === expected.paymentStatus) {
    return {
      resolution_data: snapshot,
      updated_at: new Date().toISOString(),
      voucher_no: resolution.voucherNo ?? null,
      voucher_status: resolution.voucherStatus ?? null,
    };
  }
  return mapExpenseResolutionToUpsert(snapshot);
}

export async function updateExpenseDisbursementInSupabase(
  resolution: ManagedExpenseResolution,
  expected: { paymentStatus: ManagedExpenseResolution["paymentStatus"]; voucherStatus?: ManagedExpenseResolution["voucherStatus"] },
) {
  const { actor } = await requireExpenseRecord(resolution.id);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  let query = supabase
    .schema(expenseResolutionRepositorySchema)
    .from("expense_resolutions")
    .update(mapExpenseDisbursementUpdate(resolution, expected))
    .eq("id", resolution.id)
    .eq("organization_id", actor.organization_id)
    .eq("payment_status", expected.paymentStatus);
  query = expected.voucherStatus ? query.eq("voucher_status", expected.voucherStatus) : query.is("voucher_status", null);
  const { data, error } = await query.select(expenseResolutionSelect).maybeSingle();
  if (error) throw new Error(`Failed to transition expense disbursement: ${error.message}`);
  if (!data) throw new Error("다른 사용자가 먼저 지급 또는 전표 상태를 변경했습니다. 목록을 새로고침해주세요.");
  const row = (data as ExpenseResolutionRow).resolution_data;
  if (row.paymentStatus === "지급완료" && expected.paymentStatus !== "지급완료") {
    return (await refreshApprovedRows([row], actor))[0];
  }
  return row;
}

export async function upsertExpenseResolutionInSupabase(resolution: ManagedExpenseResolution, expected: ManagedExpenseResolution | null, key: string) {
  const actor = await requireExpenseActor();
  const version = resolution.authorization?.version ?? 0;
  resolution = stripExpenseAuthorization(resolution);
  return commitExpenseCommand("SAVE", resolution.id, expected, {
    ...mapExpenseResolutionSavePayload(resolution, actor.organization_id),
    expected_binding_version: version,
  }, key);
}

export function mapExpenseResolutionSavePayload(resolution: ManagedExpenseResolution, organizationId: string) {
  const itemRows = mapExpenseResolutionItemsToRows(resolution);
  const allocationRows = mapExpenseAccountAllocationsToRows(resolution);
  const evidenceRows = mapExpenseEvidenceToRows(resolution);
  const detailRows = (resolution.pettyCashTransactions ?? []).map((item, index) => {
    const source = resolution.expenseItems.find((expenseItem) => expenseItem.id === item.id) ?? resolution.expenseItems[index];
    return { account_title: item.accountTitle, actual_spender_label: item.spender, amount: item.amount, business_purpose: item.businessPurpose, deleted_at: null, evidence_kind: item.evidenceKind ?? mapDetailEvidenceKind(source?.evidenceType), evidence_status: item.evidenceStatus ?? (source?.evidenceFileName ? "GENERAL" : "NONE"), fact_confirmation_id: item.factConfirmationId ?? null, id: item.id, item_name: item.item, line_no: index + 1, memo: source?.memo || null, payment_method: source?.paymentMethod ?? resolution.advancePaymentMethod ?? resolution.paymentMethod ?? "기타", resolution_id: resolution.id, transaction_date: item.transactionDate, updated_at: new Date().toISOString(), vendor_name: item.vendor };
  });
  return {
    allocations: allocationRows,
    details: detailRows,
    evidence: evidenceRows,
    items: itemRows,
    row: mapExpenseResolutionToUpsert(resolution, organizationId),
  };
}

function mapDetailEvidenceKind(value?: string) {
  if (!value) return "NONE";
  if (value.includes("세금계산서")) return "E_TAX_INVOICE";
  if (value.includes("계산서")) return "INVOICE";
  if (value.includes("카드")) return "CARD_RECEIPT";
  if (value.includes("현금영수증")) return "CASH_RECEIPT";
  if (value.includes("이체")) return "BANK_TRANSFER";
  return "OTHER_ALTERNATIVE";
}
