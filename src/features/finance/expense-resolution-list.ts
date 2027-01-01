import type { ManagedExpenseResolution } from "./expense-resolution-types";

export const expenseResolutionListFields = [
  "id", "resolutionNo", "subject", "actualExpenseDate", "createdAt", "projectName", "author",
  "vendorName", "representativeVendorName", "representativeAccountTitle", "operationExpenseDetail",
  "resolutionType", "expenseKind", "expenseType", "reason", "isPostApproval", "accountAllocations",
  "expenseItems", "totalPaymentAmount", "approvalStatus", "paymentStatus", "currentApprover",
  "evidenceStatus", "bankTransactionId", "advancePayer", "creationSource", "approvalSkipReason",
  "settlementDueDate", "settlementStatus", "expenseTiming", "paymentFlowType", "executionMethod",
  "actualPaidAmount", "paidAt", "voucherNo", "voucherStatus",
] as const satisfies readonly (keyof ManagedExpenseResolution)[];

// Only read for server-side submission previews. Never include these in normal list responses.
export const draftReviewFields = [
  "singleItems", "plannedPaymentDate", "resolutionMode", "inputMethod", "expenseBurdenType", "paymentAccountNo",
  "evidenceFiles", "evidenceAttached", "evidenceKind", "missingEvidenceReason", "postApprovalReason",
  "settlementManager", "originalResolutionId", "advancePaidAmount", "actualUsedAmount", "bankTransactions",
  "approvalLine", "budgetId", "expenseDetailId", "budgetItem", "budgetOverReason", "relatedContract", "relatedMeeting", "memo",
] as const satisfies readonly (keyof ManagedExpenseResolution)[];
export type DraftReviewFields = Pick<ManagedExpenseResolution, typeof draftReviewFields[number]>;

export type ExpenseResolutionListItem = Pick<ManagedExpenseResolution,
  typeof expenseResolutionListFields[number] | "operatingAccount" | "authorization" | "workflowTransactionId"
> & { workLabel?: string; workUpdatedAt?: string; workFields?: DraftReviewFields };

export function isExpenseResolutionDocument(resolution: ExpenseResolutionListItem | undefined): resolution is ManagedExpenseResolution {
  return Boolean(resolution && "budgetSnapshot" in resolution);
}

export function isPendingExpenseVoucher(row: Pick<ExpenseResolutionListItem, "approvalStatus" | "paymentStatus" | "voucherStatus" | "voucherNo" | "workflowTransactionId">) {
  return row.approvalStatus === "승인완료" && row.paymentStatus === "지급완료"
    && row.voucherStatus === "전표초안" && Boolean(row.voucherNo) && !row.workflowTransactionId;
}

export const expenseResolutionListPageSize = 25;
export const expenseResolutionAttentionOptions = [
  { value: "evidence", label: "증빙 미첨부" },
  { value: "budget", label: "예산 확인 필요" },
  { value: "accounting", label: "장부 반영 대기" },
] as const;
export type ExpenseResolutionAttention = typeof expenseResolutionAttentionOptions[number]["value"];
const financeMonthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export type ExpenseNameSort = `${"subject" | "vendor"}_${"asc" | "desc"}`;
export type ExpenseResolutionSort = "updated_desc" | "expense_date_asc" | "expense_date_desc" | "project_asc" | "project_desc" | ExpenseNameSort;
export const defaultExpenseResolutionSort: ExpenseResolutionSort = "updated_desc";
const expenseResolutionSorts = new Set<ExpenseResolutionSort>([
  defaultExpenseResolutionSort, "expense_date_asc", "expense_date_desc",
  "subject_asc", "subject_desc", "vendor_asc", "vendor_desc", "project_asc", "project_desc",
]);

export function normalizeFinanceMonth(value: string | undefined) {
  const normalized = value?.trim() ?? "";
  return financeMonthPattern.test(normalized) ? normalized : "";
}

export function formatFinanceMonth(value: string) {
  const normalized = normalizeFinanceMonth(value);
  if (!normalized) return "전체 기간";
  const [year, month] = normalized.split("-");
  return `${year}년 ${Number(month)}월`;
}

export function nextFinanceMonth(value: string) {
  const normalized = normalizeFinanceMonth(value);
  if (!normalized) return "";
  const [year, month] = normalized.split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

export type ExpenseResolutionListRequest = {
  month: string;
  /** Omitted means all projects. An empty value matches unassigned resolutions. */
  project?: string;
  page: number;
  pageSize: number;
  query: string;
  sort: ExpenseResolutionSort;
  scope?: "actionable" | "mine" | "processed";
  submittedOnly?: boolean;
  attention?: ExpenseResolutionAttention;
};

export type ExpenseResolutionListPage = ExpenseResolutionListRequest & {
  detailOutsidePageId?: string;
  accountingLabels?: Record<string, string>;
  myDecisions?: Record<string, { label: string; actedAt: string }>;
  total: number;
  totalPages: number;
};

function firstString(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

export function normalizeExpenseResolutionSort(value: string | undefined): ExpenseResolutionSort {
  return expenseResolutionSorts.has(value as ExpenseResolutionSort) ? value as ExpenseResolutionSort : defaultExpenseResolutionSort;
}

export function parseExpenseResolutionListRequest(params: Record<string, string | string[] | undefined>): ExpenseResolutionListRequest {
  const rawPage = Number(firstString(params.page));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 10_000) : 1;
  const query = (firstString(params.q) ?? "").trim().slice(0, 100);
  const month = normalizeFinanceMonth(firstString(params.month));
  const project = firstString(params.project)?.trim().slice(0, 100);
  const sort = normalizeExpenseResolutionSort(firstString(params.sort));
  const requestedScope = firstString(params.scope);
  const scope = requestedScope === "actionable" || requestedScope === "mine" || requestedScope === "processed" ? requestedScope : undefined;
  const submittedOnly = scope === "mine" && params.submitted === "1";
  const attention = expenseResolutionAttentionOptions.find(option => option.value === params.attention)?.value;
  return { month, page, pageSize: expenseResolutionListPageSize, query, sort, ...(project !== undefined ? { project } : {}),
    ...(scope ? { scope } : {}), ...(submittedOnly ? { submittedOnly } : {}), ...(attention ? { attention } : {}) };
}

export function getExpenseResolutionSearchPattern(query: string) {
  const tokens = query.normalize("NFKC").match(/[\p{L}\p{N}-]+/gu)?.slice(0, 8) ?? [];
  return tokens.join("%");
}

export function expenseResolutionListHref(page: number, query: string, month = "", sort: ExpenseResolutionSort = defaultExpenseResolutionSort, scope?: ExpenseResolutionListRequest["scope"], submittedOnly = false, attention?: ExpenseResolutionAttention, project?: string) {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (query.trim()) params.set("q", query.trim().slice(0, 100));
  if (normalizeFinanceMonth(month)) params.set("month", month);
  if (sort !== defaultExpenseResolutionSort) params.set("sort", sort);
  if (scope) params.set("scope", scope);
  if (scope === "mine" && submittedOnly) params.set("submitted", "1");
  if (attention) params.set("attention", attention);
  if (project !== undefined) params.set("project", project);
  const serialized = params.toString();
  return `/finance/expense-resolutions${serialized ? `?${serialized}` : ""}`;
}
