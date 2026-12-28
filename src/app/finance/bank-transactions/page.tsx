import { reimbursementLogout } from "@/app/finance/reimbursements/actions";
import { saveBankTransactionDetailOverridesAction, saveBankTransactionReviewAction } from "@/app/finance/bank-transactions/actions";
import { ErpShell } from "@/components/erp-shell";
import { accountChoices } from "@/features/basic-info/reference-cache";
import { listBankAccountsFromSupabase } from "@/features/basic-info/bank-account-repository";
import { BankTransactionListPage } from "@/features/finance/bank-transaction-list-page";
import {
  countBankTransactionsByStatus,
  loadExternalRecognitionBreakdown,
  loadFilteredFinancialActivitySummary,
  loadFinancialActivitySummary,
  loadLedgerBankSourceSummary,
  loadBankTransactionSourceReconciliationSummary,
  loadBankTransactionRulePreview,
  listBankTransactions,
  type BankTransactionClassificationStatus,
  type BankTransactionListFilters,
  type BankTransactionSourceReconciliationStatus,
  type BankTransactionStatusCounts,
  type FinancialActivityOrigin,
  type ExternalRecognitionKind,
} from "@/features/finance/bank-transaction-repository";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";

const classificationStatuses = new Set<BankTransactionClassificationStatus>([
  "UNREVIEWED",
  "RECOMMENDED",
  "CONFIRMED",
  "DEFERRED",
  "EXCLUDED",
]);
const activityOrigins = new Set<Exclude<FinancialActivityOrigin, "ALL">>(["BANK_TRANSACTION", "EXTERNAL_RECOGNITION"]);
const externalRecognitionKinds: Record<string, ExternalRecognitionKind> = {
  fixed: "FIXED_CERTIFICATE",
  general: "GENERAL",
};

export default async function FinanceBankTransactionsRoute({
  searchParams,
}: {
  searchParams: Promise<{ accountId?: string; externalKind?: string; from?: string; kind?: string; origin?: string; page?: string; q?: string; sourceReview?: string; status?: string; to?: string; transactionId?: string; view?: string }>;
}) {
  let actor;
  try {
    actor = await requireExpenseActor("READ");
  } catch (error) {
    return (
      <ErpShell activeDetailLabel="전체 거래내역" activeLabel="회계·자금" activeWorkspaceLabel="거래·대사">
        <ReimbursementLogin
          title="전체 거래내역"
          description="거래내역을 보려면 본인 계정으로 로그인해 주세요. 로그인하면 선택한 조회 조건으로 거래를 불러옵니다."
          error={error instanceof Error ? error.message : "은행 거래 조회 권한을 확인하지 못했습니다."}
        />
      </ErpShell>
    );
  }
  const query = await searchParams;
  const parsedPage = Number.parseInt(query.page ?? "1", 10);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const classificationStatus = classificationStatuses.has(query.status as BankTransactionClassificationStatus)
    ? query.status as BankTransactionClassificationStatus
    : undefined;
  const reviewRequired = query.view === "review";
  const originType = !reviewRequired && activityOrigins.has(query.origin as Exclude<FinancialActivityOrigin, "ALL">)
    ? query.origin as Exclude<FinancialActivityOrigin, "ALL">
    : undefined;
  const externalRecognitionKind = originType === "EXTERNAL_RECOGNITION" && query.externalKind
    ? externalRecognitionKinds[query.externalKind]
    : undefined;
  const filters: BankTransactionListFilters = {
    bankAccountId: query.accountId?.trim() || undefined,
    classificationStatus,
    dateFrom: validDate(query.from),
    dateTo: validDate(query.to),
    externalRecognitionKind,
    originType,
    query: query.q?.trim().slice(0, 100) || undefined,
    reviewRequired,
    sourceReconciliationStatus: !reviewRequired && query.sourceReview === "required"
      ? "SOURCE_REVIEW_REQUIRED" as BankTransactionSourceReconciliationStatus
      : undefined,
    transactionKind: query.kind === "입금" || query.kind === "출금" ? query.kind : undefined,
  };
  const emptyStatusCounts: BankTransactionStatusCounts = { ALL: 0, CONFIRMED: 0, DEFERRED: 0, EXCLUDED: 0, RECOMMENDED: 0, UNREVIEWED: 0 };
  const sourceReconciliationPromise = filters.originType !== "EXTERNAL_RECOGNITION"
    ? loadBankTransactionSourceReconciliationSummary(actor.organization_id, filters.bankAccountId).catch(() => undefined)
    : Promise.resolve(undefined);
  const sourceReviewTransactionIdsPromise = filters.sourceReconciliationStatus || filters.reviewRequired
    ? sourceReconciliationPromise.then((summary) => summary?.issues.map((issue) => issue.bankTransactionId) ?? [])
    : Promise.resolve(undefined);
  const [bankAccounts, accountSubjects, sourceReconciliationSummary, activitySummary, pageData, statusCounts, ledgerSourceSummary, rulePreview, filteredSummary, externalRecognitionBreakdown] = await Promise.all([
    listBankAccountsFromSupabase(actor.organization_id),
    accountChoices(actor.organization_id),
    sourceReconciliationPromise,
    loadFinancialActivitySummary(actor.organization_id).catch(() => undefined),
    sourceReviewTransactionIdsPromise.then((sourceReviewTransactionIds) => listBankTransactions(actor.organization_id, page, filters, sourceReviewTransactionIds)),
    sourceReviewTransactionIdsPromise.then((sourceReviewTransactionIds) => countBankTransactionsByStatus(actor.organization_id, {
      bankAccountId: filters.bankAccountId,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      externalRecognitionKind: filters.externalRecognitionKind,
      originType: filters.originType,
      query: filters.query,
      reviewRequired: filters.reviewRequired,
      sourceReconciliationStatus: filters.sourceReconciliationStatus,
      transactionKind: filters.transactionKind,
    }, sourceReviewTransactionIds).catch(() => emptyStatusCounts)),
    filters.bankAccountId
      ? loadLedgerBankSourceSummary(actor.organization_id, filters.bankAccountId).catch(() => undefined)
      : Promise.resolve(undefined),
    query.transactionId?.trim()
      ? loadBankTransactionRulePreview(actor.organization_id, actor.user_id, query.transactionId.trim()).catch(() => undefined)
      : Promise.resolve(undefined),
    filters.transactionKind
      ? Promise.resolve(undefined)
      : sourceReviewTransactionIdsPromise.then((sourceReviewTransactionIds) => loadFilteredFinancialActivitySummary(
        actor.organization_id,
        filters,
        sourceReviewTransactionIds,
      ).catch(() => undefined)),
    filters.originType === "EXTERNAL_RECOGNITION"
      ? loadExternalRecognitionBreakdown(actor.organization_id, filters).catch(() => undefined)
      : Promise.resolve(undefined),
  ]);
  const issuesByTransaction = new Map(sourceReconciliationSummary?.issues.map((issue) => [issue.bankTransactionId, issue]) ?? []);
  const pageDataWithReconciliation = {
    ...pageData,
    rows: pageData.rows.map((row) => ({ ...row, sourceReconciliationIssue: issuesByTransaction.get(row.id) })),
  };

  return (
    <BankTransactionListPage
      accountSubjects={accountSubjects ?? []}
      bankAccounts={bankAccounts ?? []}
      canExport={actor.permissions.includes("ADMIN")}
      filters={filters}
      activitySummary={activitySummary}
      externalRecognitionBreakdown={externalRecognitionBreakdown}
      filteredSummary={filteredSummary}
      logoutAction={reimbursementLogout}
      ledgerSourceSummary={ledgerSourceSummary}
      pageData={pageDataWithReconciliation}
      rulePreview={rulePreview}
      selectedTransactionId={query.transactionId?.trim()}
      saveDetailOverridesAction={actor.permissions.includes("ADMIN") ? saveBankTransactionDetailOverridesAction : undefined}
      saveReviewAction={actor.permissions.includes("ADMIN") ? saveBankTransactionReviewAction : undefined}
      sourceReconciliationSummary={sourceReconciliationSummary}
      statusCounts={statusCounts}
      userLabel={actor.display_name}
    />
  );
}

function validDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? undefined : value;
}
