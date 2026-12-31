import { cache } from "react";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { loadExpenseReviewTitles } from "./expense-subject-index";
import { inferTransactionKind, readSuppliedBankTransactionId } from "./bank-transaction-import";
import type { ParsedBankTransactionRow } from "./bank-transaction-import";

export const bankTransactionRepositorySchema = "finance";

export type SupabaseBankTransactionInsert = {
  balance_amount: number | null;
  bank_account_id: string;
  bank_transaction_uid: string;
  branch_name: string | null;
  classification_status: "UNREVIEWED" | "RECOMMENDED";
  counterparty: string | null;
  deposit_amount: number;
  description: string;
  match_status: ParsedBankTransactionRow["matchStatus"];
  raw_payload: Record<string, string>;
  recommendation_reason: string | null;
  recommended_account_subject_id: string | null;
  recommended_account_subject_name: string | null;
  transacted_at: string;
  transaction_kind: ParsedBankTransactionRow["transactionKind"];
  uploaded_account_title: string | null;
  uploaded_major_category: string | null;
  withdrawal_amount: number;
  organization_id?: string;
};

export type SupabaseBankTransactionRow = Omit<SupabaseBankTransactionInsert, "classification_status"> & {
  classification_status: BankTransactionClassificationStatus;
  confirmed_account_subject_id?: string | null;
  confirmed?: { name: string } | null;
  id: string;
};

export type BankTransactionClassificationStatus = "UNREVIEWED" | "RECOMMENDED" | "CONFIRMED" | "DEFERRED" | "EXCLUDED";
export type BankTransactionSourceReconciliationStatus = "SOURCE_REVIEW_REQUIRED";
export type BankTransactionWorkflowStage = "결의서 작성 대기" | "결의서 작성중" | "승인대기" | "승인완료" | "전표확인" | "전표완료";
export type BankTransactionAccountingResult = "전표 생성 완료" | "계좌대체" | "취소·환불 연결" | "확인 필요";
export type FinancialActivityOrigin = "ALL" | "BANK_TRANSACTION" | "EXTERNAL_RECOGNITION";
export type FinancialActivityCashImpact = "BANK_CASH" | "NON_CASH_RECOGNITION" | "TRUST_HELD";
export type ExternalRecognitionKind = "FIXED_CERTIFICATE" | "GENERAL";

export type BankTransactionReviewRow = {
  bankAccountId: string;
  classificationStatus: BankTransactionClassificationStatus;
  confirmedAccountSubjectId?: string | null;
  confirmedAccountSubjectName?: string | null;
  counterparty: string;
  description: string;
  id: string;
  recommendedAccountSubjectId: string | null;
  recommendedAccountSubjectName: string | null;
  recommendationReason: string | null;
  transactedAt: string;
  transactionKind: "입금" | "출금" | null;
  amount: number;
};

export type BankTransactionListFilters = {
  bankAccountId?: string;
  classificationStatus?: BankTransactionClassificationStatus;
  dateFrom?: string;
  dateTo?: string;
  externalRecognitionKind?: ExternalRecognitionKind;
  originType?: Exclude<FinancialActivityOrigin, "ALL">;
  query?: string;
  reviewRequired?: boolean;
  sourceReconciliationStatus?: BankTransactionSourceReconciliationStatus;
  transactionKind?: "입금" | "출금";
};

export type BankTransactionStatusCounts = Record<BankTransactionClassificationStatus | "ALL", number>;

export type LedgerBankZeroAmountSourceRow = {
  description: string;
  issueDetail: string;
  sourceTransactionId: string;
  transactionDate: string;
  transactionKind: string;
  transactionTime: string | null;
};

export type LedgerBankSourceSummary = {
  erpTransactionCount: number;
  googleSheetSourceCount: number;
  ledgerSourceCount: number;
  ledgerOriginalCount: number;
  otherSourceCount: number;
  zeroAmountSourceCount: number;
  zeroAmountSources: LedgerBankZeroAmountSourceRow[];
};

export type BankTransactionSourceCounts = Pick<
  LedgerBankSourceSummary,
  "erpTransactionCount" | "googleSheetSourceCount" | "ledgerSourceCount" | "otherSourceCount"
>;

export type BankTransactionListRow = BankTransactionReviewRow & {
  expenseReviewSubject?: string;
  operatingAccount?: { id: string; name: string } | null;
  welfareDetail?: string | null;
  accountingResult?: BankTransactionAccountingResult;
  accountingTreatment?: "confirmed_loss" | "trust_receipt" | "pending_review" | null;
  accountReviewRequired?: boolean;
  actualFundAmount?: number;
  balanceAmount: number | null;
  branchName: string;
  cashImpact?: FinancialActivityCashImpact;
  classificationNote?: string;
  detailOverrides?: BankTransactionDetailOverride[];
  linkageStatus?: string | null;
  lossAmount?: number;
  memo?: string;
  originalDescription?: string;
  originalMemo?: string;
  originType?: "BANK_TRANSACTION" | "EXTERNAL_RECOGNITION";
  recognitionStatus?: "ACTIVE" | "CANCELLED" | null;
  sourceKind?: string | null;
  sourceRecordId?: string;
  sourceRootRecordId?: string | null;
  sourceReconciliationIssue?: BankTransactionSourceReconciliationIssue;
  sheetOverrides?: BankTransactionSheetOverride[];
  sourceBranchName?: string;
  sourceMemo?: string;
  sourceUploadedAccountTitle?: string;
  sourceUploadedCategory?: string;
  transactionDetail?: string;
  uploadedAccountTitle?: string;
  uploadedCategory?: string;
  voucherId?: string | null;
  voucherNo?: string | null;
  workflowStage?: BankTransactionWorkflowStage;
};

export type FinancialActivitySummary = {
  bankDepositTotal: number;
  bankTransactionCount: number;
  bankWithdrawalTotal: number;
  confirmedLossTotal: number;
  externalRecognitionCount: number;
  externalRecognitionTotal: number;
  trustHeldTotal: number;
};

export type FilteredFinancialActivitySummary = {
  bankDepositTotal: number;
  bankWithdrawalTotal: number;
  externalRecognitionCount: number;
  externalRecognitionTotal: number;
  resultCount: number;
};

export type ExternalRecognitionGroupSummary = {
  activeCount: number;
  rowCount: number;
  total: number;
};

export type ExternalRecognitionBreakdown = {
  all: ExternalRecognitionGroupSummary;
  fixed: ExternalRecognitionGroupSummary;
  general: ExternalRecognitionGroupSummary;
};

export type BankTransactionSourceReconciliationIssue = {
  bankAccountId: string;
  bankTransactionId: string;
  comparedAt: string;
  depositImpact: number;
  downstreamLinkLabels: string[];
  reason: string;
  sourceDocumentId: string;
  sourceSheet: string;
  sourceSystem: string;
  sourceTransactionId: string;
  transactedAt: string;
  withdrawalImpact: number;
};

export type BankTransactionSourceReconciliationSummary = {
  depositImpact: number;
  issueCount: number;
  issues: BankTransactionSourceReconciliationIssue[];
  latestComparedAt: string | null;
  withdrawalImpact: number;
};

export type BankTransactionSheetOverride = {
  fieldName: "ACCOUNT_CATEGORY" | "DESCRIPTION" | "MEMO";
  importedAt: string;
  originalValue: string;
  sourceDocumentId: string;
  sourceRow: number;
  sourceSheet: string;
  sourceValue: string;
};

export type BankTransactionDetailField = "BRANCH_NAME" | "MEMO" | "TRANSACTION_DETAIL" | "UPLOADED_ACCOUNT_TITLE" | "UPLOADED_CATEGORY";

export type BankTransactionDetailOverride = {
  actorLabel: string;
  createdAt: string;
  fieldName: BankTransactionDetailField;
  previousValue: string;
  reason: string;
  value: string;
};

export type BankTransactionDetailOverrideInput = {
  reason: string;
  transactionDetail: string;
  transactionId: string;
};

export type BankTransactionDetailOverrideResult = {
  changed_count: number;
  transaction_id: string;
  values: { TRANSACTION_DETAIL: string };
};

export type BankTransactionListPage = {
  page: number;
  pageSize: number;
  rows: BankTransactionListRow[];
  totalCount: number;
  totalPages: number;
};

export type BankTransactionReviewPage = {
  page: number;
  pageSize: number;
  rows: BankTransactionReviewRow[];
  totalCount: number;
  totalPages: number;
};

export type BankTransactionSubjectAssignment = {
  accountSubjectId: string;
  note?: string;
  transactionId: string;
};

export type BankTransactionReviewAction = "NOTE" | "CONFIRM" | "DEFER" | "EXCLUDE";
export type BankTransactionRuleScope = "SINGLE" | "MATCHING" | "MATCHING_AND_FUTURE";

export type BankTransactionReviewInput = {
  accountSubjectId?: string | null;
  action: BankTransactionReviewAction;
  adminNote?: string;
  ruleScope?: BankTransactionRuleScope;
  transactionId: string;
};

export type BankTransactionReviewResult = {
  account_subject_id: string | null;
  classification_note: string | null;
  classification_status: BankTransactionClassificationStatus;
  applied_count?: number;
  direction?: "DEPOSIT" | "WITHDRAWAL";
  match_text?: string;
  rule_id?: string | null;
  transaction_id: string;
};

export type BankTransactionRulePreview = {
  activeRuleAccountSubjectId: string | null;
  activeRuleAccountSubjectName: string | null;
  activeRuleId: string | null;
  direction: "DEPOSIT" | "WITHDRAWAL";
  matchText: string;
  pendingAmount: number;
  pendingCount: number;
};

const bankTransactionSelect =
  "id, bank_account_id, bank_transaction_uid, transacted_at, transaction_kind, description, deposit_amount, withdrawal_amount, balance_amount, counterparty, branch_name, uploaded_major_category, uploaded_account_title, recommended_account_subject_id, recommended_account_subject_name, match_status, raw_payload, classification_status, recommendation_reason";

export function mapBankTransactionToInsert(row: ParsedBankTransactionRow): SupabaseBankTransactionInsert {
  return {
    balance_amount: row.balanceAmount,
    bank_account_id: row.bankAccountId,
    bank_transaction_uid: buildBankTransactionUid(row),
    branch_name: row.branchName || null,
    classification_status: row.recommendedAccountSubjectName ? "RECOMMENDED" : "UNREVIEWED",
    counterparty: row.counterparty || null,
    deposit_amount: row.depositAmount,
    description: row.description,
    match_status: row.matchStatus,
    raw_payload: row.raw,
    recommendation_reason: row.matchStatus === "업로드분류"
      ? "업로드 파일의 계정과목명과 내부 계정과목이 일치함"
      : row.matchStatus === "자동추천" ? "거래 적요 키워드로 추천함" : null,
    recommended_account_subject_id: row.recommendedAccountSubjectId,
    recommended_account_subject_name: row.recommendedAccountSubjectName,
    transacted_at: row.transactedAt,
    transaction_kind: row.transactionKind === null ? null : inferTransactionKind(row.transactionKind, row.depositAmount, row.withdrawalAmount),
    uploaded_account_title: row.uploadedAccountTitle || null,
    uploaded_major_category: row.uploadedMajorCategory || null,
    withdrawal_amount: row.withdrawalAmount,
  };
}

export function buildBankTransactionUid(row: ParsedBankTransactionRow) {
  const supplied = readSuppliedBankTransactionId(row.raw);
  if (supplied) return `BANK:${row.bankAccountId}:${supplied}`;
  const amount = row.withdrawalAmount || row.depositAmount;
  return `FALLBACK:${row.bankAccountId}:${row.transactedAt}:${amount}:${row.description.trim().replace(/\s+/g, " ").toLocaleLowerCase("ko-KR")}`;
}

export async function createBankTransactionsInSupabase(rows: ParsedBankTransactionRow[], organizationId: string) {
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  const { data, error } = await supabase
    .schema(bankTransactionRepositorySchema)
    .from("bank_transactions")
    .upsert(rows.map((row) => ({ ...mapBankTransactionToInsert(row), organization_id: organizationId })), {
      ignoreDuplicates: true,
      onConflict: "bank_transaction_uid",
    })
    .select(bankTransactionSelect);

  if (error) {
    throw new Error(`Failed to create bank transactions: ${error.message}`);
  }

  const transactions = data as SupabaseBankTransactionRow[];
  // RETURNING precedes the AFTER INSERT administrator rule. Read back actual saved classifications.
  for (let i = 0; i < transactions.length; i += 100) {
    const slice = transactions.slice(i, i + 100);
    const { data: saved } = await supabase.schema(bankTransactionRepositorySchema).from("bank_transactions")
      .select("id,classification_status,confirmed_account_subject_id,recommended_account_subject_name,recommendation_reason,confirmed:account_subjects!confirmed_account_subject_id(name)")
      .eq("organization_id", organizationId).in("id", slice.map(row => row.id));
    const byId = new Map(saved?.map(row => [row.id, row]));
    for (const row of slice) Object.assign(row, byId.get(row.id));
  }
  return { duplicateCount: rows.length - transactions.length, transactions };
}

export const bankTransactionPageSize = 50;

const bankTransactionClassificationStatuses: BankTransactionClassificationStatus[] = [
  "UNREVIEWED",
  "RECOMMENDED",
  "CONFIRMED",
  "DEFERRED",
  "EXCLUDED",
];

const ledgerBankSourceSystem = "dbapt-ledger";
const currentLedgerSourceStatuses = ["PENDING_MAPPING", "IMPORTED", "INVALID", "CONFLICT"];
const ledgerSourceReadBatchSize = 1_000;

function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function sourceString(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function sourceAmount(payload: Record<string, unknown>, key: string) {
  const value = Number(payload[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function mapZeroAmountLedgerSource(row: Record<string, unknown>): LedgerBankZeroAmountSourceRow | null {
  const payload = recordValue(row.payload);
  if (sourceAmount(payload, "deposit_amount") !== 0 || sourceAmount(payload, "withdrawal_amount") !== 0) return null;
  return {
    description: sourceString(payload, "description") || "적요 없음",
    issueDetail: typeof row.issue_detail === "string" && row.issue_detail.trim()
      ? row.issue_detail.trim()
      : "입출금액이 모두 0원이어서 회계 거래에서 제외됨",
    sourceTransactionId: String(row.source_transaction_id ?? ""),
    transactionDate: sourceString(payload, "transaction_date"),
    transactionKind: sourceString(payload, "transaction_kind") || "구분 없음",
    transactionTime: sourceString(payload, "transaction_time") || null,
  };
}

export async function loadBankTransactionSourceCounts(
  organizationId: string,
  bankAccountId: string,
): Promise<BankTransactionSourceCounts> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return emptyBankTransactionSourceCounts();
  const baseQuery = () => supabase
    .schema(bankTransactionRepositorySchema)
    .from("bank_transactions")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("bank_account_id", bankAccountId)
    .is("deleted_at", null);
  const [allResult, ledgerResult, googleSheetResult] = await Promise.all([
    baseQuery(),
    baseQuery().eq("source_system", ledgerBankSourceSystem),
    baseQuery().eq("source_system", "google-sheet"),
  ]);
  const queryError = allResult.error ?? ledgerResult.error ?? googleSheetResult.error;
  if (queryError) throw new Error(`현재 ERP 거래 원본 구성을 불러오지 못했어: ${queryError.message}`);

  const erpTransactionCount = allResult.count ?? 0;
  const ledgerSourceCount = ledgerResult.count ?? 0;
  const googleSheetSourceCount = googleSheetResult.count ?? 0;
  return {
    erpTransactionCount,
    googleSheetSourceCount,
    ledgerSourceCount,
    otherSourceCount: Math.max(erpTransactionCount - ledgerSourceCount - googleSheetSourceCount, 0),
  };
}

export async function loadLedgerBankSourceSummary(
  organizationId: string,
  bankAccountId: string,
): Promise<LedgerBankSourceSummary | undefined> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return undefined;
  const [{ data: mappings, error: mappingError }, sourceCounts] = await Promise.all([
    supabase.schema(bankTransactionRepositorySchema)
      .from("ledger_bank_account_mappings")
      .select("ledger_account_id")
      .eq("organization_id", organizationId)
      .eq("source_system", ledgerBankSourceSystem)
      .eq("bank_account_id", bankAccountId)
      .eq("mapping_status", "CONFIRMED"),
    loadBankTransactionSourceCounts(organizationId, bankAccountId),
  ]);
  if (mappingError) throw new Error(`Ledger 계좌 연결 정보를 불러오지 못했어: ${mappingError.message}`);
  const ledgerAccountIds = [...new Set((mappings ?? []).map((row) => String(row.ledger_account_id)).filter(Boolean))];
  if (!ledgerAccountIds.length) {
    return {
      ...sourceCounts,
      ledgerOriginalCount: 0,
      zeroAmountSourceCount: 0,
      zeroAmountSources: [],
    };
  }

  const currentCountResult = await supabase.schema(bankTransactionRepositorySchema).from("ledger_bank_transaction_sources")
    .select("source_transaction_id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("source_system", ledgerBankSourceSystem)
    .in("ledger_account_id", ledgerAccountIds)
    .in("import_status", currentLedgerSourceStatuses);
  if (currentCountResult.error) throw new Error(`Ledger 원본 건수를 불러오지 못했어: ${currentCountResult.error.message}`);

  const invalidRows: Record<string, unknown>[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase.schema(bankTransactionRepositorySchema).from("ledger_bank_transaction_sources")
      .select("source_transaction_id,payload,issue_detail")
      .eq("organization_id", organizationId)
      .eq("source_system", ledgerBankSourceSystem)
      .in("ledger_account_id", ledgerAccountIds)
      .eq("import_status", "INVALID")
      .order("source_version", { ascending: true })
      .range(offset, offset + ledgerSourceReadBatchSize - 1);
    if (error) throw new Error(`Ledger 제외 원본을 불러오지 못했어: ${error.message}`);
    const batch = (data ?? []) as Record<string, unknown>[];
    invalidRows.push(...batch);
    if (batch.length < ledgerSourceReadBatchSize) break;
    offset += ledgerSourceReadBatchSize;
  }

  const zeroAmountSources = invalidRows
    .map(mapZeroAmountLedgerSource)
    .filter((row): row is LedgerBankZeroAmountSourceRow => row !== null)
    .sort((left, right) => `${right.transactionDate}T${right.transactionTime ?? "00:00:00"}|${right.sourceTransactionId}`
      .localeCompare(`${left.transactionDate}T${left.transactionTime ?? "00:00:00"}|${left.sourceTransactionId}`));
  return {
    ...sourceCounts,
    ledgerOriginalCount: currentCountResult.count ?? 0,
    zeroAmountSourceCount: zeroAmountSources.length,
    zeroAmountSources,
  };
}

function emptyBankTransactionSourceCounts(): BankTransactionSourceCounts {
  return {
    erpTransactionCount: 0,
    googleSheetSourceCount: 0,
    ledgerSourceCount: 0,
    otherSourceCount: 0,
  };
}

function normalizedBankTransactionSearch(value?: string) {
  return value?.replace(/[%_*,()]/g, " ").replace(/\s+/g, " ").trim();
}

function firstNonBlank(...values: Array<string | null | undefined>) {
  return values.find((value) => Boolean(value?.trim()))?.trim() ?? "";
}

function reviewRequiredOrFilter(transactionIds?: string[]) {
  const sourceIds = (transactionIds ?? []).filter((value) => /^[A-Za-z0-9:_-]+$/.test(value));
  const clauses = ["classification_status.in.(UNREVIEWED,DEFERRED)"];
  if (sourceIds.length) {
    clauses.push(`and(origin_type.eq.BANK_TRANSACTION,source_record_id.in.(${sourceIds.join(",")}))`);
  }
  return clauses.join(",");
}

async function linkedRefundWithdrawalIds(organizationId: string, search: string) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema).from("collection_refunds")
    .select("bank_transaction_id")
    .eq("organization_id", organizationId)
    .eq("status", "PAID")
    .not("bank_transaction_id", "is", null)
    .ilike("member_name_snapshot", `%${search}%`)
    .limit(500);
  if (error) throw new Error(`조합원 환급 출금 연결을 불러오지 못했어: ${error.message}`);
  return [...new Set((data ?? []).map((row) => row.bank_transaction_id).filter(Boolean))] as string[];
}

export function transactionSearchOrFilter(
  search: string,
  includeTransactionDetail: boolean,
  linkedWithdrawalIds: string[] = [],
) {
  const clauses = [
    `description.ilike.%${search}%`,
    `counterparty.ilike.%${search}%`,
    `memo.ilike.%${search}%`,
    `uploaded_major_category.ilike.%${search}%`,
    `uploaded_account_title.ilike.%${search}%`,
    `branch_name.ilike.%${search}%`,
    `classification_note.ilike.%${search}%`,
    `source_record_id.ilike.%${search}%`,
  ];
  if (includeTransactionDetail) clauses.unshift(`transaction_detail.ilike.%${search}%`);
  if (linkedWithdrawalIds.length) {
    clauses.push(`and(origin_type.eq.BANK_TRANSACTION,source_record_id.in.(${linkedWithdrawalIds.join(",")}))`);
  }
  return clauses.join(",");
}

async function supportsBankTransactionDetailSearch(organizationId: string, search?: string) {
  if (!search) return false;
  const supabase = getSupabaseServerClient();
  if (!supabase) return false;
  const { error } = await supabase.schema(bankTransactionRepositorySchema)
    .rpc("search_bank_transaction_detail_ids", { p_org: organizationId, p_query: search })
    .limit(1);
  if (error) {
    if (["42883", "PGRST202"].includes(error.code ?? "")) return false;
    throw new Error(`ERP 거래내역 검색에 실패했어: ${error.message}`);
  }
  return true;
}

// React scopes this cache to the current server render. Both the list and
// status counts use identical organization-scoped search dependencies.
const bankSearchInputs = cache((organizationId: string, search?: string) => Promise.all([
  supportsBankTransactionDetailSearch(organizationId, search),
  search ? linkedRefundWithdrawalIds(organizationId, search) : Promise.resolve([]),
]));

export async function listBankTransactions(
  organizationId: string,
  requestedPage = 1,
  filters: BankTransactionListFilters = {},
  transactionIds?: string[],
  requestedPageSize = bankTransactionPageSize,
): Promise<BankTransactionListPage> {
  const supabase = getSupabaseServerClient();
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const pageSize = Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
    ? Math.min(requestedPageSize, 1_000)
    : bankTransactionPageSize;
  if (!supabase) return { page, pageSize, rows: [], totalCount: 0, totalPages: 1 };
  if (transactionIds && transactionIds.length === 0 && filters.sourceReconciliationStatus && !filters.reviewRequired) {
    return { page, pageSize, rows: [], totalCount: 0, totalPages: 1 };
  }
  const from = (page - 1) * pageSize;
  const search = normalizedBankTransactionSearch(filters.query);
  const [supportsDetailSearch, linkedWithdrawalIds] = await bankSearchInputs(organizationId, search);
  let request = supabase.schema(bankTransactionRepositorySchema).from("financial_activity_feed")
    .select("activity_id,origin_type,source_record_id,bank_account_id,transacted_at,transaction_kind,description,memo,deposit_amount,withdrawal_amount,activity_amount,balance_amount,counterparty,branch_name,uploaded_major_category,uploaded_account_title,recommended_account_subject_id,recommended_account_subject_name,confirmed_account_subject_id,operating_bank_account_2026,linked_welfare_detail,classification_status,classification_note,recommendation_reason,cash_impact,source_kind,accounting_treatment,recognition_status,actual_fund_amount,loss_amount,source_root_record_id,linkage_status", { count: "exact" })
    .eq("organization_id", organizationId);
  if (filters.bankAccountId) request = request.eq("bank_account_id", filters.bankAccountId);
  if (filters.originType) request = request.eq("origin_type", filters.originType);
  if (filters.externalRecognitionKind === "FIXED_CERTIFICATE") {
    request = request.eq("origin_type", "EXTERNAL_RECOGNITION").eq("source_kind", "dongil_fixed_certificate");
  }
  if (filters.externalRecognitionKind === "GENERAL") {
    request = request.eq("origin_type", "EXTERNAL_RECOGNITION").neq("source_kind", "dongil_fixed_certificate");
  }
  if (filters.classificationStatus) request = request.eq("classification_status", filters.classificationStatus);
  if (filters.transactionKind) request = request.eq("transaction_kind", filters.transactionKind);
  if (filters.reviewRequired) request = request.or(reviewRequiredOrFilter(transactionIds));
  else if (transactionIds) request = request.eq("origin_type", "BANK_TRANSACTION").in("source_record_id", transactionIds);
  if (filters.dateFrom) request = request.gte("transacted_at", `${filters.dateFrom}T00:00:00+09:00`);
  if (filters.dateTo) request = request.lte("transacted_at", `${filters.dateTo}T23:59:59.999+09:00`);
  if (search) request = request.or(transactionSearchOrFilter(search, supportsDetailSearch, linkedWithdrawalIds));
  const { count, data, error } = await request
    .order("transacted_at", { ascending: false })
    .order("activity_id", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(`은행거래 목록을 불러오지 못했어: ${error.message}`);
  const confirmedSubjectIds = [...new Set((data ?? []).map((row) => row.confirmed_account_subject_id).filter((value): value is string => Boolean(value)))];
  const confirmedSubjectNames = new Map<string, string>();
  if (confirmedSubjectIds.length) {
    const { data: subjectRows, error: subjectError } = await supabase.schema(bankTransactionRepositorySchema)
      .from("account_subjects")
      .select("id,name")
      .in("id", confirmedSubjectIds);
    if (subjectError) throw new Error(`확정 계정과목을 불러오지 못했어: ${subjectError.message}`);
    for (const subject of subjectRows ?? []) confirmedSubjectNames.set(subject.id, subject.name);
  }
  const bankSourceIds = (data ?? [])
    .filter((row) => row.origin_type === "BANK_TRANSACTION")
    .map((row) => row.source_record_id);
  const [sheetOverrideMap, detailOverrideMap, processingStatusMap] = await Promise.all([
    loadLatestBankTransactionSheetOverrides(organizationId, bankSourceIds),
    loadBankTransactionDetailOverrides(organizationId, bankSourceIds),
    loadBankTransactionProcessingStatuses(organizationId, bankSourceIds),
  ]);
  const rows = (data ?? []).map((row) => {
    const overrides = sheetOverrideMap.get(row.source_record_id) ?? [];
    const detailOverrides = detailOverrideMap.get(row.source_record_id) ?? [];
    const categoryOverride = overrides.find((override) => override.fieldName === "ACCOUNT_CATEGORY");
    const descriptionOverride = overrides.find((override) => override.fieldName === "DESCRIPTION");
    const memoOverride = overrides.find((override) => override.fieldName === "MEMO");
    const detailValue = (fieldName: BankTransactionDetailField) => detailOverrides.find((override) => override.fieldName === fieldName)?.value;
    const sourceMemo = memoOverride?.sourceValue ?? row.memo ?? "";
    const sourceUploadedCategory = categoryOverride?.sourceValue ?? row.uploaded_major_category ?? "";
    const processingStatus = processingStatusMap.get(row.source_record_id);
    const transaction: BankTransactionListRow = {
    accountingResult: processingStatus?.accountingResult,
    accountingTreatment: row.accounting_treatment,
    accountReviewRequired: processingStatus?.accountReviewRequired,
    actualFundAmount: Number(row.actual_fund_amount) || 0,
    amount: Number(row.activity_amount) || 0,
    balanceAmount: row.balance_amount === null ? null : Number(row.balance_amount),
    bankAccountId: row.bank_account_id ?? "",
    branchName: detailValue("BRANCH_NAME") ?? row.branch_name ?? "",
    cashImpact: row.cash_impact,
    classificationNote: row.classification_note ?? "",
    classificationStatus: row.classification_status,
    confirmedAccountSubjectId: row.confirmed_account_subject_id,
    operatingAccount: row.operating_bank_account_2026 ?? null,
    welfareDetail: row.linked_welfare_detail ?? null,
    confirmedAccountSubjectName: row.confirmed_account_subject_id ? confirmedSubjectNames.get(row.confirmed_account_subject_id) ?? null : null,
    counterparty: row.counterparty ?? "",
    description: descriptionOverride?.sourceValue ?? row.description,
    detailOverrides,
    id: row.activity_id,
    linkageStatus: row.linkage_status,
    lossAmount: Number(row.loss_amount) || 0,
    memo: detailValue("MEMO") ?? sourceMemo,
    originalDescription: row.description,
    originalMemo: row.memo ?? "",
    originType: row.origin_type,
    recognitionStatus: row.recognition_status,
    recommendedAccountSubjectId: row.recommended_account_subject_id,
    recommendedAccountSubjectName: row.recommended_account_subject_name,
    recommendationReason: row.recommendation_reason,
    sheetOverrides: overrides,
    sourceBranchName: row.branch_name ?? "",
    sourceKind: row.source_kind,
    sourceRecordId: row.source_record_id,
    sourceRootRecordId: row.source_root_record_id,
    sourceMemo,
    sourceUploadedAccountTitle: row.uploaded_account_title ?? "",
    sourceUploadedCategory,
    transactedAt: row.transacted_at,
    transactionDetail: firstNonBlank(
      detailValue("TRANSACTION_DETAIL"),
      detailValue("MEMO"),
      sourceMemo,
      detailValue("UPLOADED_ACCOUNT_TITLE"),
      row.uploaded_account_title,
      row.description,
    ),
    transactionKind: row.origin_type === "BANK_TRANSACTION" ? row.transaction_kind : null,
    uploadedAccountTitle: detailValue("UPLOADED_ACCOUNT_TITLE") ?? row.uploaded_account_title ?? "",
    uploadedCategory: detailValue("UPLOADED_CATEGORY") ?? sourceUploadedCategory,
    voucherId: processingStatus?.voucherId,
    voucherNo: processingStatus?.voucherNo,
    workflowStage: processingStatus?.workflowStage,
    };
    transaction.expenseReviewSubject = bankExpenseReviewSubject(transaction, processingStatus);
    return transaction;
  });
  const totalCount = count ?? rows.length;
  return {
    page,
    pageSize,
    rows,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
  };
}

export function bankExpenseReviewSubject(row: BankTransactionListRow, status?: { resolutionId?: string; reviewSubject?: string }) {
  if (row.transactionKind !== "출금" || row.originType === "EXTERNAL_RECOGNITION"
    || row.classificationStatus === "EXCLUDED" || row.voucherId
    || (row.accountingResult && row.accountingResult !== "확인 필요")
    || row.detailOverrides?.some(field => field.fieldName === "TRANSACTION_DETAIL" || field.fieldName === "MEMO")) return;
  const title = status?.reviewSubject?.trim();
  if (!status?.resolutionId || !title) return;
  // The generated subject is now just the merchant, often already shown in the row.
  if ([row.counterparty, row.description, row.transactionDetail, row.memo].some(value => value?.trim() === title)) return;
  return title;
}

async function loadBankTransactionProcessingStatuses(
  organizationId: string,
  transactionIds: string[],
) {
  const result = new Map<string, {
    accountingResult: BankTransactionAccountingResult;
    accountReviewRequired: boolean;
    resolutionId?: string;
    reviewSubject?: string;
    voucherId: string | null;
    voucherNo: string | null;
    workflowStage: BankTransactionWorkflowStage;
  }>();
  if (!transactionIds.length) return result;
  const supabase = getSupabaseServerClient();
  if (!supabase) return result;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .from("bank_transaction_processing_status")
    .select("bank_transaction_id,workflow_stage,accounting_result,resolution_id,voucher_id,voucher_no,account_review_required")
    .eq("organization_id", organizationId)
    .in("bank_transaction_id", transactionIds);
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code ?? "")) return result;
    throw new Error(`통장거래 처리상태를 불러오지 못했어: ${error.message}`);
  }
  const ids = (data ?? []).filter(row => row.resolution_id && !row.voucher_id).map(row => row.resolution_id);
  const prompts = await loadExpenseReviewTitles(supabase, organizationId, ids);
  for (const row of data ?? []) {
    result.set(row.bank_transaction_id, {
      resolutionId: row.resolution_id,
      reviewSubject: prompts.get(row.resolution_id),
      accountingResult: row.accounting_result as BankTransactionAccountingResult,
      accountReviewRequired: Boolean(row.account_review_required),
      voucherId: row.voucher_id,
      voucherNo: row.voucher_no,
      workflowStage: row.workflow_stage as BankTransactionWorkflowStage,
    });
  }
  return result;
}

async function loadBankTransactionDetailOverrides(
  organizationId: string,
  transactionIds: string[],
): Promise<Map<string, BankTransactionDetailOverride[]>> {
  const result = new Map<string, BankTransactionDetailOverride[]>();
  if (!transactionIds.length) return result;
  const supabase = getSupabaseServerClient();
  if (!supabase) return result;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .from("bank_transaction_detail_overrides")
    .select("id,bank_transaction_id,field_name,previous_value,value,reason,actor_label,created_at")
    .eq("organization_id", organizationId)
    .in("bank_transaction_id", transactionIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code ?? "")) return result;
    throw new Error(`ERP 거래내역 수정 이력을 불러오지 못했어: ${error.message}`);
  }
  for (const row of data ?? []) {
    const override: BankTransactionDetailOverride = {
      actorLabel: row.actor_label,
      createdAt: row.created_at,
      fieldName: row.field_name,
      previousValue: row.previous_value,
      reason: row.reason,
      value: row.value,
    };
    result.set(row.bank_transaction_id, [...(result.get(row.bank_transaction_id) ?? []), override]);
  }
  return result;
}

async function loadLatestBankTransactionSheetOverrides(
  organizationId: string,
  transactionIds: string[],
): Promise<Map<string, BankTransactionSheetOverride[]>> {
  const result = new Map<string, BankTransactionSheetOverride[]>();
  if (!transactionIds.length) return result;
  const supabase = getSupabaseServerClient();
  if (!supabase) return result;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .from("bank_transaction_sheet_field_overrides")
    .select("bank_transaction_id,field_name,source_value,original_value,source_document_id,source_sheet,source_row,imported_at")
    .eq("organization_id", organizationId)
    .eq("apply_status", "APPLIED")
    .in("bank_transaction_id", transactionIds)
    .order("imported_at", { ascending: false });
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code ?? "")) return result;
    throw new Error(`Google 시트 보정 이력을 불러오지 못했어: ${error.message}`);
  }
  const seen = new Set<string>();
  for (const row of data ?? []) {
    const unique = `${row.bank_transaction_id}:${row.field_name}`;
    if (seen.has(unique)) continue;
    seen.add(unique);
    const override: BankTransactionSheetOverride = {
      fieldName: row.field_name,
      importedAt: row.imported_at,
      originalValue: row.original_value ?? "",
      sourceDocumentId: row.source_document_id,
      sourceRow: Number(row.source_row),
      sourceSheet: row.source_sheet,
      sourceValue: row.source_value,
    };
    result.set(row.bank_transaction_id, [...(result.get(row.bank_transaction_id) ?? []), override]);
  }
  return result;
}

export async function countBankTransactionsByStatus(
  organizationId: string,
  filters: Omit<BankTransactionListFilters, "classificationStatus"> = {},
  transactionIds?: string[],
  unfilteredPage?: Promise<BankTransactionListPage>,
): Promise<BankTransactionStatusCounts> {
  const supabase = getSupabaseServerClient();
  const emptyCounts: BankTransactionStatusCounts = {
    ALL: 0,
    CONFIRMED: 0,
    DEFERRED: 0,
    EXCLUDED: 0,
    RECOMMENDED: 0,
    UNREVIEWED: 0,
  };
  if (!supabase) return emptyCounts;
  if (transactionIds && transactionIds.length === 0 && filters.sourceReconciliationStatus && !filters.reviewRequired) return emptyCounts;
  const search = normalizedBankTransactionSearch(filters.query);
  const [supportsDetailSearch, linkedWithdrawalIds] = await bankSearchInputs(organizationId, search);

  const entries = await Promise.all([undefined, ...bankTransactionClassificationStatuses].map(async (status) => {
    if (!status && unfilteredPage) return ["ALL", (await unfilteredPage).totalCount] as const;
    let request = supabase.schema(bankTransactionRepositorySchema).from("financial_activity_feed")
      .select("activity_id", { count: "exact", head: true })
      .eq("organization_id", organizationId);
    if (filters.bankAccountId) request = request.eq("bank_account_id", filters.bankAccountId);
    if (filters.originType) request = request.eq("origin_type", filters.originType);
    if (filters.externalRecognitionKind === "FIXED_CERTIFICATE") {
      request = request.eq("origin_type", "EXTERNAL_RECOGNITION").eq("source_kind", "dongil_fixed_certificate");
    }
    if (filters.externalRecognitionKind === "GENERAL") {
      request = request.eq("origin_type", "EXTERNAL_RECOGNITION").neq("source_kind", "dongil_fixed_certificate");
    }
    if (filters.transactionKind) request = request.eq("transaction_kind", filters.transactionKind);
    if (filters.reviewRequired) request = request.or(reviewRequiredOrFilter(transactionIds));
    else if (transactionIds) request = request.eq("origin_type", "BANK_TRANSACTION").in("source_record_id", transactionIds);
    if (filters.dateFrom) request = request.gte("transacted_at", `${filters.dateFrom}T00:00:00+09:00`);
    if (filters.dateTo) request = request.lte("transacted_at", `${filters.dateTo}T23:59:59.999+09:00`);
    if (search) request = request.or(transactionSearchOrFilter(search, supportsDetailSearch, linkedWithdrawalIds));
    if (status) request = request.eq("classification_status", status);
    const { count, error } = await request;
    if (error) throw new Error(`은행거래 상태별 건수를 불러오지 못했어: ${error.message}`);
    if (count == null) throw new Error("은행거래 상태별 건수가 누락되었습니다.");
    return [status ?? "ALL", count] as const;
  }));

  return { ...emptyCounts, ...Object.fromEntries(entries) };
}

export async function loadFinancialActivitySummary(organizationId: string): Promise<FinancialActivitySummary> {
  const emptySummary: FinancialActivitySummary = {
    bankDepositTotal: 0,
    bankTransactionCount: 0,
    bankWithdrawalTotal: 0,
    confirmedLossTotal: 0,
    externalRecognitionCount: 0,
    externalRecognitionTotal: 0,
    trustHeldTotal: 0,
  };
  const supabase = getSupabaseServerClient();
  if (!supabase) return emptySummary;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .rpc("financial_activity_summary", { p_org: organizationId });
  if (error) throw new Error(`통합 거래 요약을 불러오지 못했어: ${error.message}`);
  const value = recordValue(data);
  return {
    bankDepositTotal: Number(value.bank_deposit_total) || 0,
    bankTransactionCount: Number(value.bank_transaction_count) || 0,
    bankWithdrawalTotal: Number(value.bank_withdrawal_total) || 0,
    confirmedLossTotal: Number(value.confirmed_loss_total) || 0,
    externalRecognitionCount: Number(value.external_recognition_count) || 0,
    externalRecognitionTotal: Number(value.external_recognition_total) || 0,
    trustHeldTotal: Number(value.trust_held_total) || 0,
  };
}

export async function loadFilteredFinancialActivitySummary(
  organizationId: string,
  filters: BankTransactionListFilters,
  transactionIds?: string[],
): Promise<FilteredFinancialActivitySummary> {
  const emptySummary: FilteredFinancialActivitySummary = {
    bankDepositTotal: 0,
    bankWithdrawalTotal: 0,
    externalRecognitionCount: 0,
    externalRecognitionTotal: 0,
    resultCount: 0,
  };
  const supabase = getSupabaseServerClient();
  if (!supabase) return emptySummary;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .rpc("filtered_financial_activity_summary", {
      p_bank_account_id: filters.bankAccountId ?? null,
      p_classification_status: filters.classificationStatus ?? null,
      p_date_from: filters.dateFrom ?? null,
      p_date_to: filters.dateTo ?? null,
      p_external_recognition_kind: filters.externalRecognitionKind ?? null,
      p_org: organizationId,
      p_origin_type: filters.originType ?? null,
      p_query: filters.query ?? null,
      p_review_required: filters.reviewRequired ?? false,
      p_source_record_ids: transactionIds ?? null,
    });
  if (error) throw new Error(`검색 결과 합계를 불러오지 못했어: ${error.message}`);
  const value = recordValue(data);
  return {
    bankDepositTotal: Number(value.bank_deposit_total) || 0,
    bankWithdrawalTotal: Number(value.bank_withdrawal_total) || 0,
    externalRecognitionCount: Number(value.external_recognition_count) || 0,
    externalRecognitionTotal: Number(value.external_recognition_total) || 0,
    resultCount: Number(value.result_count) || 0,
  };
}

export async function loadExternalRecognitionBreakdown(
  organizationId: string,
  filters: Pick<BankTransactionListFilters, "classificationStatus" | "dateFrom" | "dateTo" | "query"> = {},
): Promise<ExternalRecognitionBreakdown> {
  const emptyGroup = (): ExternalRecognitionGroupSummary => ({ activeCount: 0, rowCount: 0, total: 0 });
  const emptyBreakdown: ExternalRecognitionBreakdown = {
    all: emptyGroup(),
    fixed: emptyGroup(),
    general: emptyGroup(),
  };
  const supabase = getSupabaseServerClient();
  if (!supabase) return emptyBreakdown;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .rpc("external_recognition_breakdown", {
      p_classification_status: filters.classificationStatus ?? null,
      p_date_from: filters.dateFrom ?? null,
      p_date_to: filters.dateTo ?? null,
      p_org: organizationId,
      p_query: filters.query ?? null,
    });
  if (error) throw new Error(`외부납입 구분 요약을 불러오지 못했어: ${error.message}`);
  const value = recordValue(data);
  const group = (prefix: "all" | "fixed" | "general"): ExternalRecognitionGroupSummary => ({
    activeCount: Number(value[`${prefix}_active_count`]) || 0,
    rowCount: Number(value[`${prefix}_row_count`]) || 0,
    total: Number(value[`${prefix}_total`]) || 0,
  });
  return { all: group("all"), fixed: group("fixed"), general: group("general") };
}

type ReconciliationBatchRow = {
  bank_account_id: string;
  id: string;
  imported_at: string;
  source_document_id: string;
  source_sheet: string;
};

type ReconciliationImportRow = {
  bank_transaction_id: string | null;
  batch_id: string;
  source_payload: Record<string, unknown> | null;
};

type ReconciliationTransactionRow = {
  bank_account_id: string;
  classification_status: BankTransactionClassificationStatus;
  deposit_amount: number | string | null;
  id: string;
  source_system: string | null;
  source_transaction_id: string | null;
  transacted_at: string;
  withdrawal_amount: number | string | null;
};

export function deriveBankTransactionSourceReconciliationIssues(input: {
  downstreamLinks?: Map<string, string[]>;
  importRows: ReconciliationImportRow[];
  latestBatches: ReconciliationBatchRow[];
  transactions: ReconciliationTransactionRow[];
}): BankTransactionSourceReconciliationIssue[] {
  const batchByAccount = new Map(input.latestBatches.map((batch) => [batch.bank_account_id, batch]));
  const matchedTransactionIds = new Set<string>();
  const coverageByBatch = new Map<string, { dateFrom: string; dateTo: string }>();
  for (const row of input.importRows) {
    if (row.bank_transaction_id) matchedTransactionIds.add(row.bank_transaction_id);
    const sourceDate = bankTransactionSheetSourceDate(row.source_payload);
    if (!sourceDate) continue;
    const current = coverageByBatch.get(row.batch_id);
    coverageByBatch.set(row.batch_id, {
      dateFrom: !current || sourceDate < current.dateFrom ? sourceDate : current.dateFrom,
      dateTo: !current || sourceDate > current.dateTo ? sourceDate : current.dateTo,
    });
  }

  return input.transactions.flatMap((transaction) => {
    const batch = batchByAccount.get(transaction.bank_account_id);
    if (!batch || matchedTransactionIds.has(transaction.id)) return [];
    const coverage = coverageByBatch.get(batch.id);
    const transactionDate = transaction.transacted_at.slice(0, 10);
    if (!coverage || transactionDate < coverage.dateFrom || transactionDate > coverage.dateTo) return [];
    if (["DEFERRED", "EXCLUDED"].includes(transaction.classification_status)) return [];
    return [{
      bankAccountId: transaction.bank_account_id,
      bankTransactionId: transaction.id,
      comparedAt: batch.imported_at,
      depositImpact: Number(transaction.deposit_amount) || 0,
      downstreamLinkLabels: input.downstreamLinks?.get(transaction.id) ?? [],
      reason: `최신 Google 시트(${batch.source_sheet}) 대조 기간 ${coverage.dateFrom}~${coverage.dateTo} 안의 ERP 거래지만, 업로드된 어느 원본 행에도 연결되지 않았어. 실제 은행 거래 여부와 시트 누락 여부를 확인해줘.`,
      sourceDocumentId: batch.source_document_id,
      sourceSheet: batch.source_sheet,
      sourceSystem: transaction.source_system ?? "ERP",
      sourceTransactionId: transaction.source_transaction_id ?? transaction.id,
      transactedAt: transaction.transacted_at,
      withdrawalImpact: Number(transaction.withdrawal_amount) || 0,
    }];
  }).sort((left, right) => right.transactedAt.localeCompare(left.transactedAt));
}

function bankTransactionSheetSourceDate(payload: Record<string, unknown> | null) {
  if (!payload) return null;
  for (const key of ["거래일자", "거래일", "날짜", "일자", "transaction_date"]) {
    const value = payload[key];
    if (typeof value !== "string") continue;
    const normalized = value.trim().replace(/[./]/g, "-");
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
  }
  return null;
}

export async function loadBankTransactionSourceReconciliationSummary(
  organizationId: string,
  bankAccountId?: string,
): Promise<BankTransactionSourceReconciliationSummary> {
  const empty = { depositImpact: 0, issueCount: 0, issues: [], latestComparedAt: null, withdrawalImpact: 0 };
  const supabase = getSupabaseServerClient();
  if (!supabase) return empty;

  let batchRequest = supabase.schema(bankTransactionRepositorySchema).from("bank_transaction_sheet_import_batches")
    .select("id,bank_account_id,source_document_id,source_sheet,imported_at")
    .eq("organization_id", organizationId)
    .order("imported_at", { ascending: false });
  if (bankAccountId) batchRequest = batchRequest.eq("bank_account_id", bankAccountId);
  const { data: batchData, error: batchError } = await batchRequest;
  if (batchError) {
    if (["42P01", "PGRST205"].includes(batchError.code ?? "")) return empty;
    throw new Error(`Google 시트 대조 배치를 불러오지 못했어: ${batchError.message}`);
  }
  const latestByAccount = new Map<string, ReconciliationBatchRow>();
  for (const row of (batchData ?? []) as ReconciliationBatchRow[]) {
    if (!latestByAccount.has(row.bank_account_id)) latestByAccount.set(row.bank_account_id, row);
  }
  const latestBatches = [...latestByAccount.values()];
  if (!latestBatches.length) return empty;

  const importRows = await readPagedReconciliationRows<ReconciliationImportRow>(async (from, to) => {
    const result = await supabase.schema(bankTransactionRepositorySchema).from("bank_transaction_sheet_import_rows")
      .select("batch_id,bank_transaction_id,source_payload")
      .in("batch_id", (batchData ?? []).map((batch) => batch.id))
      .range(from, to);
    return { data: result.data as ReconciliationImportRow[] | null, error: result.error };
  }, "Google 시트 연결 행");
  const transactions = await readPagedReconciliationRows<ReconciliationTransactionRow>(async (from, to) => {
    const result = await supabase.schema(bankTransactionRepositorySchema).from("bank_transactions")
      .select("id,bank_account_id,transacted_at,deposit_amount,withdrawal_amount,classification_status,source_system,source_transaction_id")
      .eq("organization_id", organizationId)
      .in("bank_account_id", latestBatches.map((batch) => batch.bank_account_id))
      .is("deleted_at", null)
      .range(from, to);
    return { data: result.data as ReconciliationTransactionRow[] | null, error: result.error };
  }, "ERP 은행거래");
  const provisional = deriveBankTransactionSourceReconciliationIssues({ importRows, latestBatches, transactions });
  const downstreamLinks = await loadBankTransactionDownstreamLinks(organizationId, provisional.map((issue) => issue.bankTransactionId));
  const issues = deriveBankTransactionSourceReconciliationIssues({ downstreamLinks, importRows, latestBatches, transactions });
  return {
    depositImpact: issues.reduce((sum, issue) => sum + issue.depositImpact, 0),
    issueCount: issues.length,
    issues,
    latestComparedAt: issues.reduce<string | null>((latest, issue) => !latest || issue.comparedAt > latest ? issue.comparedAt : latest, null),
    withdrawalImpact: issues.reduce((sum, issue) => sum + issue.withdrawalImpact, 0),
  };
}

async function readPagedReconciliationRows<T>(
  loadPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
  label: string,
) {
  const rows: T[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await loadPage(from, from + pageSize - 1);
    if (error) throw new Error(`${label}을 불러오지 못했어: ${error.message}`);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function loadBankTransactionDownstreamLinks(organizationId: string, transactionIds: string[]) {
  const result = new Map<string, string[]>();
  if (!transactionIds.length) return result;
  const supabase = getSupabaseServerClient();
  if (!supabase) return result;
  const add = (transactionId: string, label: string) => {
    const labels = result.get(transactionId) ?? [];
    if (!labels.includes(label)) labels.push(label);
    result.set(transactionId, labels);
  };
  const definitions = [
    ["finance", "vouchers", "bank_transaction_id", "전표"],
    ["finance", "expense_resolutions", "bank_transaction_id", "지출결의"],
    ["finance", "quick_expense_records", "bank_transaction_id", "간편지출"],
    ["finance", "personal_reimbursements", "bank_transaction_id", "개인지출 정산"],
    ["approval", "small_expenses", "bank_transaction_id", "소액지출"],
    ["finance", "workflow_payments", "bank_transaction_id", "통합 지급"],
    ["finance", "collection_receipt_allocations", "bank_transaction_id", "분담금 수납"],
    ["finance", "collection_refunds", "bank_transaction_id", "환급"],
  ] as const;
  for (const [schema, table, column, label] of definitions) {
    const { data, error } = await supabase.schema(schema).from(table)
      .select(column)
      .eq("organization_id", organizationId)
      .in(column, transactionIds);
    if (error) throw new Error(`은행거래 후속 연결(${label})을 확인하지 못했어: ${error.message}`);
    for (const row of data ?? []) {
      const transactionId = String((row as Record<string, unknown>)[column] ?? "");
      if (transactionId) add(transactionId, label);
    }
  }
  const { data: groupedResolutionLinks, error: groupedResolutionLinkError } = await supabase
    .schema("finance")
    .from("expense_resolution_bank_transactions")
    .select("bank_transaction_id")
    .eq("organization_id", organizationId)
    .in("bank_transaction_id", transactionIds);
  if (groupedResolutionLinkError) throw new Error(`은행거래 후속 연결(일괄 지출결의)을 확인하지 못했어: ${groupedResolutionLinkError.message}`);
  for (const row of groupedResolutionLinks ?? []) {
    const transactionId = String(row.bank_transaction_id ?? "");
    if (transactionId) add(transactionId, "지출결의");
  }
  for (const column of ["withdrawal_id", "deposit_id"] as const) {
    const { data, error } = await supabase.schema("finance").from("workflow_transfers")
      .select(column)
      .eq("organization_id", organizationId)
      .in(column, transactionIds);
    if (error) throw new Error(`은행거래 후속 연결(계좌이체)을 확인하지 못했어: ${error.message}`);
    for (const row of data ?? []) {
      const transactionId = String((row as Record<string, unknown>)[column] ?? "");
      if (transactionId) add(transactionId, "계좌이체");
    }
  }
  return result;
}

export async function listBankTransactionsForSubjectReview(
  organizationId: string,
  requestedPage = 1,
): Promise<BankTransactionReviewPage> {
  const supabase = getSupabaseServerClient();
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  if (!supabase) return { page, pageSize: bankTransactionPageSize, rows: [], totalCount: 0, totalPages: 1 };
  const from = (page - 1) * bankTransactionPageSize;
  const { count, data, error } = await supabase.schema(bankTransactionRepositorySchema).from("bank_transactions")
    .select("id,bank_account_id,transacted_at,transaction_kind,description,deposit_amount,withdrawal_amount,counterparty,recommended_account_subject_id,recommended_account_subject_name,classification_status,recommendation_reason", { count: "exact" })
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .in("classification_status", ["UNREVIEWED", "RECOMMENDED", "DEFERRED"])
    .order("transacted_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + bankTransactionPageSize - 1);
  if (error) throw new Error(`은행거래 검토 목록을 불러오지 못했어: ${error.message}`);
  const rows = (data ?? []).map((row) => ({
    amount: Number(row.withdrawal_amount) || Number(row.deposit_amount) || 0,
    bankAccountId: row.bank_account_id,
    classificationStatus: row.classification_status,
    counterparty: row.counterparty ?? "",
    description: row.description,
    id: row.id,
    recommendedAccountSubjectId: row.recommended_account_subject_id,
    recommendedAccountSubjectName: row.recommended_account_subject_name,
    recommendationReason: row.recommendation_reason,
    transactedAt: row.transacted_at,
    transactionKind: row.transaction_kind,
  })) as BankTransactionReviewRow[];
  const totalCount = count ?? rows.length;
  return {
    page,
    pageSize: bankTransactionPageSize,
    rows,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / bankTransactionPageSize)),
  };
}

export async function confirmBankTransactionSubjects(
  organizationId: string,
  actorId: string,
  assignments: BankTransactionSubjectAssignment[],
) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema).rpc("confirm_bank_transaction_subjects", {
    p_actor: actorId,
    p_assignments: assignments.map((assignment) => ({
      account_subject_id: assignment.accountSubjectId,
      note: assignment.note ?? "",
      transaction_id: assignment.transactionId,
    })),
    p_org: organizationId,
  });
  if (error) throw new Error(`은행거래 계정과목 확정에 실패했어: ${error.message}`);
  return data as Array<{ account_subject_id: string; transaction_id: string }>;
}

export async function refreshApprovedBankExpenseVouchers(
  organizationId: string,
  actorId: string,
  transactionIds: string[],
) {
  if (!transactionIds.length) return { results: [] };
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema)
    .rpc("refresh_bank_expense_vouchers_for_transactions", {
      p_actor: actorId,
      p_org: organizationId,
      p_transaction_ids: transactionIds,
    });
  if (error) throw new Error(`확정 계정과목의 전표 반영에 실패했어: ${error.message}`);
  return data as { results: Array<{ completed_count: number; linked_count: number; resolution_id: string; status: string }> };
}

export async function saveBankTransactionReview(
  organizationId: string,
  actorId: string,
  input: BankTransactionReviewInput,
) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const isRuleConfirmation = input.action === "CONFIRM" && input.ruleScope && input.ruleScope !== "SINGLE";
  const rpcName = isRuleConfirmation ? "save_bank_transaction_review_rule" : "save_bank_transaction_review";
  const rpcInput = isRuleConfirmation ? {
    p_account_subject_id: input.accountSubjectId || null,
    p_actor: actorId,
    p_note: input.adminNote ?? "",
    p_org: organizationId,
    p_scope: input.ruleScope,
    p_transaction_id: input.transactionId,
  } : {
    p_account_subject_id: input.accountSubjectId || null,
    p_action: input.action,
    p_actor: actorId,
    p_note: input.adminNote ?? "",
    p_org: organizationId,
    p_transaction_id: input.transactionId,
  };
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema).rpc(rpcName, rpcInput);
  if (error) throw new Error(`은행거래 검토 저장에 실패했어: ${error.message}`);
  const result = (data as BankTransactionReviewResult[] | null)?.[0];
  if (!result) throw new Error("저장된 은행거래 검토 결과를 확인하지 못했어.");
  return result;
}

export async function saveBankTransactionDetailOverrides(
  organizationId: string,
  actorId: string,
  input: BankTransactionDetailOverrideInput,
): Promise<BankTransactionDetailOverrideResult> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema).rpc("save_bank_transaction_detail_overrides", {
    p_actor: actorId,
    p_fields: { TRANSACTION_DETAIL: input.transactionDetail },
    p_org: organizationId,
    p_reason: input.reason,
    p_transaction_id: input.transactionId,
  });
  if (error) throw new Error(`ERP 거래내역 저장에 실패했어: ${error.message}`);
  return data as BankTransactionDetailOverrideResult;
}

export async function loadBankTransactionRulePreview(
  organizationId: string,
  actorId: string,
  transactionId: string,
): Promise<BankTransactionRulePreview | undefined> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return undefined;
  const { data, error } = await supabase.schema(bankTransactionRepositorySchema).rpc("preview_bank_transaction_counterparty_rule", {
    p_actor: actorId,
    p_org: organizationId,
    p_transaction_id: transactionId,
  });
  if (error) throw new Error(`같은 거래 자동 분류 대상을 불러오지 못했어: ${error.message}`);
  const row = (data as Array<{
    active_rule_account_subject_id: string | null;
    active_rule_account_subject_name: string | null;
    active_rule_id: string | null;
    direction: "DEPOSIT" | "WITHDRAWAL";
    match_text: string;
    pending_amount: number | string;
    pending_count: number;
  }> | null)?.[0];
  if (!row) return undefined;
  return {
    activeRuleAccountSubjectId: row.active_rule_account_subject_id,
    activeRuleAccountSubjectName: row.active_rule_account_subject_name,
    activeRuleId: row.active_rule_id,
    direction: row.direction,
    matchText: row.match_text,
    pendingAmount: Number(row.pending_amount) || 0,
    pendingCount: Number(row.pending_count) || 0,
  };
}
