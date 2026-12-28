import { TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { isPostageMerchant } from "./postal-expense";

import { ErpShell } from "@/components/erp-shell";
import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";
import type { RegisteredBankAccount } from "@/features/basic-info/business-partner-data";
import {
  FinanceDataTable,
  FinancePageHeader,
  FinancePagination,
  FinanceStatusTabs,
  FinanceToolbar,
} from "./finance-list-layout";
import { BankTransactionPanel } from "./bank-transaction-panel";
import { BankTransactionDetailDrawer } from "./bank-transaction-detail-drawer";
import { BankTransactionExportDialog } from "./bank-transaction-export-dialog";
import type {
  BankTransactionClassificationStatus,
  BankTransactionDetailOverrideInput,
  BankTransactionDetailOverrideResult,
  BankTransactionListFilters,
  BankTransactionListPage as BankTransactionPageData,
  BankTransactionReviewInput,
  BankTransactionReviewResult,
  BankTransactionRulePreview,
  BankTransactionStatusCounts,
  BankTransactionSourceReconciliationSummary,
  ExternalRecognitionBreakdown,
  FinancialActivitySummary,
  FilteredFinancialActivitySummary,
  LedgerBankSourceSummary,
} from "./bank-transaction-repository";
import { formatKrw } from "./finance-data";

type Props = {
  accessError?: string;
  accountSubjects?: RegisteredAccountSubject[];
  activitySummary?: FinancialActivitySummary;
  bankAccounts: RegisteredBankAccount[];
  canExport?: boolean;
  filters: BankTransactionListFilters;
  filteredSummary?: FilteredFinancialActivitySummary;
  externalRecognitionBreakdown?: ExternalRecognitionBreakdown;
  ledgerSourceSummary?: LedgerBankSourceSummary;
  logoutAction?: () => Promise<void>;
  pageData: BankTransactionPageData;
  rulePreview?: BankTransactionRulePreview;
  selectedTransactionId?: string;
  saveDetailOverridesAction?: (input: BankTransactionDetailOverrideInput) => Promise<BankTransactionDetailOverrideResult>;
  saveReviewAction?: (input: BankTransactionReviewInput) => Promise<BankTransactionReviewResult>;
  sourceReconciliationSummary?: BankTransactionSourceReconciliationSummary;
  statusCounts?: BankTransactionStatusCounts;
  userLabel?: string;
};

const classificationLabels = {
  CONFIRMED: "확정",
  DEFERRED: "검토 보류",
  EXCLUDED: "제외",
  RECOMMENDED: "추천 있음",
  UNREVIEWED: "미확인",
} as const;

const classificationClasses = {
  CONFIRMED: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  DEFERRED: "bg-[var(--color-butter-soft)] text-amber-900",
  EXCLUDED: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  RECOMMENDED: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  UNREVIEWED: "bg-[var(--color-sunset-soft)] text-orange-900",
} as const;

const accountingResultClasses = {
  "계좌대체": "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  "전표 생성 완료": "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  "취소·환불 연결": "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  "확인 필요": "bg-[var(--color-butter-soft)] text-amber-900",
} as const;

const statusTabLabels: Array<{ label: string; value?: BankTransactionClassificationStatus }> = [
  { label: "전체" },
  { label: "미확인", value: "UNREVIEWED" },
  { label: "추천", value: "RECOMMENDED" },
  { label: "확정", value: "CONFIRMED" },
  { label: "보류", value: "DEFERRED" },
  { label: "제외", value: "EXCLUDED" },
];

const emptyStatusCounts: BankTransactionStatusCounts = {
  ALL: 0,
  CONFIRMED: 0,
  DEFERRED: 0,
  EXCLUDED: 0,
  RECOMMENDED: 0,
  UNREVIEWED: 0,
};

export function BankTransactionListPage({
  accessError,
  accountSubjects = [],
  activitySummary,
  bankAccounts,
  canExport = false,
  externalRecognitionBreakdown,
  filters,
  filteredSummary,
  ledgerSourceSummary,
  logoutAction,
  pageData,
  rulePreview,
  selectedTransactionId,
  saveDetailOverridesAction,
  saveReviewAction,
  sourceReconciliationSummary,
  statusCounts = emptyStatusCounts,
  userLabel = "로그인 필요",
}: Props) {
  const accounts = new Map(bankAccounts.map((account) => [account.id, account]));
  const accountSubjectsById = new Map(accountSubjects.map((subject) => [subject.id, subject]));
  const selectedTransaction = pageData.rows.find((row) => row.id === selectedTransactionId && row.originType !== "EXTERNAL_RECOGNITION");
  const currentListHref = bankTransactionPageHref(pageData.page, filters);
  const selectedAccount = filters.bankAccountId ? accounts.get(filters.bankAccountId) : undefined;
  const filterChips = buildFilterChips(filters, selectedAccount);

  return (
    <ErpShell activeDetailLabel="전체 거래내역" activeLabel="회계·자금" activeWorkspaceLabel="거래·대사" logoutAction={logoutAction} userLabel={userLabel}>
      <div className="@container mx-auto flex max-w-[1480px] flex-col gap-2 @lg:gap-2.5">
        <FinancePageHeader breadcrumb="회계·자금 · 거래·대사" title="전체 거래내역">
          {activitySummary ? (
            <BankTransactionPanel label="전체 기간 요약" variant="summary">
              <section aria-label="통합 거래 요약" className="rounded-xl border bg-white">
                <p className="px-3 py-2 text-xs font-semibold text-[var(--color-stone)]">모든 계좌 · 검색 조건 적용 전</p>
                <div className="grid gap-px overflow-hidden rounded-b-xl border-t bg-[var(--color-soft-border)] @sm:grid-cols-2 @2xl:grid-cols-3 @min-[72rem]:grid-cols-6">
                  <SummaryCard label="실제 통장 거래" value={`${activitySummary.bankTransactionCount.toLocaleString("ko-KR")}건`} note="은행 원본" />
                  <SummaryCard label="통장 입금" value={formatKrw(activitySummary.bankDepositTotal)} note="조합계좌 현금" />
                  <SummaryCard label="통장 출금" value={formatKrw(activitySummary.bankWithdrawalTotal)} note="조합계좌 현금" />
                  <SummaryCard label="외부납입 인정" value={formatKrw(activitySummary.externalRecognitionTotal)} note={`${activitySummary.externalRecognitionCount.toLocaleString("ko-KR")}건 · 통장 입금 아님`} />
                  <SummaryCard label="확정결손" value={formatKrw(activitySummary.confirmedLossTotal)} note="비현금 인정" />
                  <SummaryCard label="신탁사 보관" value={formatKrw(activitySummary.trustHeldTotal)} note="조합계좌 외 보관" />
                </div>
              </section>
            </BankTransactionPanel>
          ) : null}
          <Link
            aria-label="은행 거래 업로드"
            className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-lg bg-[var(--color-pressed-charcoal)] px-2 text-sm font-semibold text-white hover:bg-[var(--color-deep-cobalt)] @lg:gap-2 @lg:px-3"
            href="/finance/bank-transactions/upload"
          >
            <Upload aria-hidden="true" className="size-4" />
            <span className="@max-[21rem]:hidden"><span className="hidden @lg:inline">은행 거래 </span>업로드</span>
          </Link>
        </FinancePageHeader>
        {accessError ? <p className="rounded-lg bg-[var(--color-butter-soft)] px-3 py-2 text-sm font-semibold" role="alert">{accessError}</p> : null}

        <ActivityViewTabs filters={filters} />
        {filters.originType === "EXTERNAL_RECOGNITION" ? (
          <ExternalRecognitionKindTabs breakdown={externalRecognitionBreakdown} filters={filters} />
        ) : null}

        {sourceReconciliationSummary?.issueCount ? (
          <section aria-label="원본 대조 알림" className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                원본 확인 필요 {sourceReconciliationSummary.issueCount.toLocaleString("ko-KR")}건
              </p>
              <p className="break-keep text-xs font-semibold tabular-nums">
                집계 영향 · 입금 {formatKrw(sourceReconciliationSummary.depositImpact)} · 출금 {formatKrw(sourceReconciliationSummary.withdrawalImpact)}
              </p>
            </div>
            <p className="col-span-2 break-keep text-xs text-amber-900 @lg:col-span-1 @lg:col-start-1">최신 Google 시트에 연결되지 않은 거래입니다. 계정과목 미확인과는 별개입니다.</p>
            <Link
              className={`col-start-2 row-start-1 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold @lg:row-end-3 ${filters.sourceReconciliationStatus ? "bg-[var(--color-midnight-ink)] text-white" : "border border-amber-300 bg-white hover:bg-amber-100"}`}
              href={bankTransactionPageHref(1, { ...filters, reviewRequired: false, sourceReconciliationStatus: filters.sourceReconciliationStatus ? undefined : "SOURCE_REVIEW_REQUIRED" })}
            >
              {filters.sourceReconciliationStatus ? "원본 필터 해제" : `${sourceReconciliationSummary.issueCount.toLocaleString("ko-KR")}건 바로 보기`}
            </Link>
          </section>
        ) : null}

        <section className="rounded-xl border border-[var(--color-soft-border)] bg-white">
          <FinanceStatusTabs
            items={statusTabLabels.map((item) => ({
              active: filters.classificationStatus === item.value,
              count: statusCounts[item.value ?? "ALL"],
              href: bankTransactionPageHref(1, { ...filters, classificationStatus: item.value }),
              label: item.label,
            }))}
            label="분류 상태 빠른 필터"
          />

          <FinanceToolbar>
            <BankTransactionPanel label="거래 검색 · 조회 조건">
              <form
                aria-label="거래내역 조회"
                className="grid grid-cols-[7rem_minmax(0,1fr)] items-end gap-2 @min-[35rem]:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)] @min-[60rem]:grid-cols-[minmax(0,1.2fr)_7.5rem_minmax(0,1fr)_19rem_auto] [&_input]:w-full [&_label]:min-w-0 [&_select]:min-w-0 [&_select]:w-full"
                key={bankTransactionPageHref(1, filters)}
                method="get"
              >
                {filters.classificationStatus ? <input name="status" type="hidden" value={filters.classificationStatus} /> : null}
                {filters.sourceReconciliationStatus ? <input name="sourceReview" type="hidden" value="required" /> : null}
                {filters.originType ? <input name="origin" type="hidden" value={filters.originType} /> : null}
                {filters.externalRecognitionKind ? <input name="externalKind" type="hidden" value={externalRecognitionKindParam(filters.externalRecognitionKind)} /> : null}
                {filters.reviewRequired ? <input name="view" type="hidden" value="review" /> : null}
                <label className="col-span-full grid gap-1 text-xs font-semibold text-[var(--color-stone)] @min-[35rem]:col-span-1">
                  거래 검색
                  <input
                    className="h-10 min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-2 text-sm text-[var(--color-midnight-ink)]"
                    defaultValue={filters.query ?? ""}
                    name="q"
                    placeholder="적요·거래처·조합원 검색"
                    type="search"
                  />
                </label>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-stone)]">
                  입출금 구분
                  <select className="h-10 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm text-[var(--color-midnight-ink)]" defaultValue={filters.transactionKind ?? ""} name="kind">
                    <option value="">전체 입출금</option>
                    <option value="입금">입금</option>
                    <option value="출금">출금</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-stone)]">
                  은행통장
                  <select className="h-10 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm text-[var(--color-midnight-ink)] disabled:bg-[var(--color-cloud-veil)] disabled:text-[var(--color-fog)]" defaultValue={filters.bankAccountId ?? ""} disabled={filters.originType === "EXTERNAL_RECOGNITION"} name="accountId">
                    {filters.originType === "EXTERNAL_RECOGNITION" ? <option value="">외부납입 인정에는 적용 안 됨</option> : <option value="">전체 계좌</option>}
                    {bankAccounts.map((account) => <option key={account.id} value={account.id}>{bankAccountOptionLabel(account)}</option>)}
                  </select>
                </label>
                <fieldset className="col-span-full grid min-w-0 grid-cols-2 items-end gap-2 @min-[35rem]:col-span-2 @min-[60rem]:col-span-1">
                  <legend className="sr-only">거래 기간</legend>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-stone)]">
                    시작일
                    <input className="h-10 min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-2 text-sm text-[var(--color-midnight-ink)]" defaultValue={filters.dateFrom ?? ""} name="from" type="date" />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-stone)]">
                    종료일
                    <input className="h-10 min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-2 text-sm text-[var(--color-midnight-ink)]" defaultValue={filters.dateTo ?? ""} name="to" type="date" />
                  </label>
                </fieldset>
                <div className="col-span-full flex gap-2 whitespace-nowrap text-sm font-semibold @min-[35rem]:col-span-1">
                  <button className="h-10 flex-1 cursor-pointer rounded-lg bg-[var(--color-pressed-charcoal)] px-4 text-white hover:bg-[var(--color-deep-cobalt)]" type="submit">조회</button>
                  <Link className="flex h-10 flex-1 items-center justify-center rounded-lg border bg-white px-3 text-[var(--color-stone)] hover:bg-[var(--color-cloud-veil)]" href="/finance/bank-transactions">초기화</Link>
                </div>
              </form>
            </BankTransactionPanel>

            {filterChips.length ? (
              <div aria-label="적용된 필터" className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-[var(--color-stone)]">적용됨</span>
                {filterChips.map((chip) => (
                  <Link
                    aria-label={`${chip.label} 필터 제거`}
                    className="max-w-full rounded-full bg-[var(--color-cloud-veil)] px-2.5 py-1 text-xs font-semibold text-[var(--color-stone)] [overflow-wrap:anywhere] hover:text-[var(--color-midnight-ink)]"
                    href={bankTransactionPageHref(1, { ...filters, [chip.key]: undefined })}
                    key={chip.key}
                  >
                    {chip.label} ×
                  </Link>
                ))}
              </div>
            ) : null}
          </FinanceToolbar>

          {ledgerSourceSummary ? (
            <section aria-label="ERP 거래 원본 구성" className="border-b bg-[var(--color-morning-tint)]/25 px-3">
              <details className="open:pb-2">
                <summary className="cursor-pointer py-2.5 text-sm font-semibold">
                  선택 계좌 원본 구성 · 전체 {ledgerSourceSummary.erpTransactionCount.toLocaleString("ko-KR")}건
                </summary>
                <div className="grid gap-2 @sm:grid-cols-2 @min-[54rem]:grid-cols-5">
                  <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-stone)]">전체 ERP 거래</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums text-[var(--color-deep-cobalt)]">{ledgerSourceSummary.erpTransactionCount.toLocaleString("ko-KR")}건</p>
                  </div>
                  <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-stone)]">Ledger 원본 연계</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">{ledgerSourceSummary.ledgerSourceCount.toLocaleString("ko-KR")}건</p>
                    <p className="text-xs text-[var(--color-stone)]">Ledger 원본 {ledgerSourceSummary.ledgerOriginalCount.toLocaleString("ko-KR")}건</p>
                  </div>
                  <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-stone)]">Google 시트 신규</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">{ledgerSourceSummary.googleSheetSourceCount.toLocaleString("ko-KR")}건</p>
                    <p className="text-xs text-[var(--color-stone)]">ERP에 새로 등록</p>
                  </div>
                  <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-stone)]">기타 원본</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">{ledgerSourceSummary.otherSourceCount.toLocaleString("ko-KR")}건</p>
                  </div>
                  <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-stone)]">금액 없는 Ledger 원본</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--color-mustard)]">{ledgerSourceSummary.zeroAmountSourceCount.toLocaleString("ko-KR")}건</p>
                    <p className="text-xs text-[var(--color-stone)]">회계 집계 제외</p>
                  </div>
                </div>
                {ledgerSourceSummary.zeroAmountSources.length ? (
                  <details className="mt-2 rounded-lg border border-[var(--color-soft-border)] bg-white">
                    <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-[var(--color-midnight-ink)]">
                      금액 없는 Ledger 원본 {ledgerSourceSummary.zeroAmountSourceCount.toLocaleString("ko-KR")}건 보기
                    </summary>
                    <div className="max-h-72 overflow-auto border-t border-[var(--color-soft-border)]">
                      <table className="w-full min-w-[720px] text-sm">
                        <thead className="sticky top-0 bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]">
                          <tr>
                            <th className="px-3 py-2 text-center">Ledger 원본 ID</th>
                            <th className="px-3 py-2 text-center">거래일시</th>
                            <th className="px-3 py-2 text-center">원본 종류·적요</th>
                            <th className="px-3 py-2 text-center">처리</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-soft-border)]">
                          {ledgerSourceSummary.zeroAmountSources.map((row) => (
                            <tr key={row.sourceTransactionId}>
                              <td className="px-3 py-2 text-center font-semibold tabular-nums">{row.sourceTransactionId}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-center">{sourceTransactionDateTime(row.transactionDate, row.transactionTime)}</td>
                              <td className="px-3 py-2 text-center"><strong>{row.transactionKind}</strong><span className="mx-1 text-[var(--color-fog)]">·</span>{row.description}</td>
                              <td className="px-3 py-2 text-center"><span className="rounded-full bg-[var(--color-butter-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--color-mustard)]" title={row.issueDetail}>회계 집계 제외</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                ) : null}
              </details>
            </section>
          ) : null}

          <div className="border-b border-[var(--color-soft-border)] bg-white px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="mr-auto text-sm font-semibold">
                조회 결과 <strong className="text-[var(--color-deep-cobalt)]">{pageData.totalCount.toLocaleString("ko-KR")}건</strong>
              </p>
              {canExport ? <BankTransactionExportDialog filters={filters} totalCount={pageData.totalCount} /> : null}
              <FinancePagination
                compact
                hrefForPage={(targetPage) => bankTransactionPageHref(targetPage, filters)}
                page={pageData.page}
                pageSize={pageData.pageSize}
                totalCount={pageData.totalCount}
                totalPages={pageData.totalPages}
              />
            </div>
            {filteredSummary ? (
              <BankTransactionPanel label="조회 결과 금액 합계">
                <FilteredSummaryCards summary={filteredSummary} />
              </BankTransactionPanel>
            ) : null}
          </div>

          <FinanceDataTable label="거래내역 조회 결과">
            <colgroup className="@max-[60rem]:hidden">
              <col className="w-[11%]" />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
              <col />
              <col className="w-40" />
              <col className="w-[15%]" />
              <col className="w-40" />
            </colgroup>
            <thead className="sticky top-0 z-[3] bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)] shadow-[0_1px_0_var(--color-soft-border)] @max-[60rem]:sr-only">
              <tr>
                <th scope="col" className="px-2 py-2.5 text-center">거래일시</th>
                <th scope="col" className="px-2 py-2.5">계좌</th>
                <th scope="col" className="px-2 py-2.5">적요·거래처</th>
                <th scope="col" className="px-2 py-2.5">거래내역</th>
                <th scope="col" className="px-2 py-2.5 text-right">금액</th>
                <th scope="col" className="px-2 py-2.5">계정과목</th>
                <th scope="col" className="px-2 py-2.5 text-center">상태</th>
              </tr>
            </thead>
            <tbody className="divide-y [overflow-wrap:anywhere] @max-[60rem]:block @min-[60rem]:[&_td]:px-2 @min-[60rem]:[&_td]:py-2">
              {!pageData.rows.length ? (
                <tr className="@max-[60rem]:block"><td className="text-center text-[var(--color-stone)] @max-[60rem]:block" colSpan={7}><p className="py-10">조건에 맞는 거래내역이 없습니다.</p></td></tr>
              ) : pageData.rows.map((transaction) => {
                const isExternalRecognition = transaction.originType === "EXTERNAL_RECOGNITION";
                const account = accounts.get(transaction.bankAccountId);
                const accountSubjectName = transaction.operatingAccount?.name ?? transaction.confirmedAccountSubjectName ?? transaction.recommendedAccountSubjectName;
                const accountSubjectId = transaction.operatingAccount?.id ?? transaction.confirmedAccountSubjectId ?? transaction.recommendedAccountSubjectId;
                const accountSubject = accountSubjectId ? accountSubjectsById.get(accountSubjectId) : undefined;
                const label = transaction.welfareDetail && /^복리후생비(\(식대\))?$/.test(accountSubjectName ?? "")
                  ? `복리후생비(${transaction.welfareDetail})` : accountSubjectName;
                const accountSubjectLabel = isExternalRecognition
                  ? transaction.confirmedAccountSubjectName ?? externalAccountingLabel(transaction.accountingTreatment)
                  : accountSubjectName && accountSubject?.businessCategory
                  ? `${accountSubject.businessCategory} · ${label}`
                  : label ?? "-";
                const detailHref = `${currentListHref}${currentListHref.includes("?") ? "&" : "?"}transactionId=${encodeURIComponent(transaction.id)}`;
                const transactionDetail = transaction.transactionDetail?.trim() || transaction.memo?.trim() || transaction.description?.trim() || "-";
                return (
                  <tr className="hover:bg-[var(--color-sky-wash)]/60 @max-[60rem]:grid @max-[60rem]:grid-cols-[minmax(0,1fr)_auto] @max-[60rem]:gap-x-2 @max-[60rem]:gap-y-1.5 @max-[60rem]:p-3" key={transaction.id}>
                    <td className="break-keep tabular-nums text-[var(--color-stone)] @max-[60rem]:text-xs @min-[60rem]:text-center">{formatDate(transaction.transactedAt)}</td>
                    <td className="font-semibold @max-[60rem]:max-w-40 @max-[60rem]:text-right @max-[60rem]:text-xs" title={account ? `${account.accountName} · ${account.accountNo}` : undefined}>
                      {isExternalRecognition ? (
                        <><span className="block">{externalRecognitionKindLabel(transaction.sourceKind)}</span><span className="mt-0.5 block text-xs font-normal text-[var(--color-stone)]">{cashImpactLabel(transaction.cashImpact)}</span></>
                      ) : account ? compactAccountName(account) : "계좌 정보 없음"}
                    </td>
                    <td>
                      {isExternalRecognition ? (
                        <Link className="font-bold text-[var(--color-green-ink)] underline decoration-dotted underline-offset-4" href="/finance/collections">{transaction.description || "외부납입 인정"}</Link>
                      ) : (
                        <Link className="font-bold text-[var(--color-deep-cobalt)] underline decoration-dotted underline-offset-4" href={detailHref}>{transaction.description || "적요 없음"}</Link>
                      )}
                      {transaction.counterparty ? <p className="mt-0.5 text-xs text-[var(--color-stone)]">{transaction.counterparty}</p> : null}
                    </td>
                    <td className="col-span-full text-xs @max-[60rem]:flex @max-[60rem]:flex-wrap @max-[60rem]:items-center @max-[60rem]:gap-x-2">
                      {transaction.expenseReviewSubject && <p className="font-semibold text-amber-800">{transaction.expenseReviewSubject}</p>}
                      <p className="text-sm leading-5 text-[var(--color-midnight-ink)] @min-[60rem]:line-clamp-2" title={transactionDetail}>{transactionDetail}</p>
                      {!isExternalRecognition ? <Link
                        aria-label={`${transaction.description || "적요 없음"} 거래내역 수정`}
                        className="inline-flex min-h-6 items-center font-semibold text-[var(--color-deep-cobalt)] underline decoration-dotted underline-offset-2 @max-[60rem]:ml-auto"
                        href={detailHref}
                      >
                        거래내역 수정
                      </Link> : null}
                    </td>
                    <td className="col-start-2 row-start-2 text-right">
                      <p className={`whitespace-nowrap font-bold tabular-nums ${transaction.transactionKind === "입금" ? "text-[var(--color-deep-cobalt)]" : "text-[var(--color-midnight-ink)]"}`}>
                        {isExternalRecognition ? formatKrw(transaction.amount) : signedAmount(transaction.amount, transaction.transactionKind)}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--color-stone)]">{isExternalRecognition ? cashImpactLabel(transaction.cashImpact) : transaction.transactionKind ?? "구분 미확인"}</p>
                    </td>
                    <td className="col-span-full break-keep font-semibold @max-[60rem]:text-xs">
                      <span className="mr-2 font-normal text-[var(--color-stone)] @min-[60rem]:hidden">계정과목</span>
                      {accountSubjectLabel}
                      {accountSubjectName === "도서인쇄비" && transaction.transactionKind === "출금"
                        && isPostageMerchant(transaction.originalDescription ?? transaction.description)
                        && <span className="block text-xs font-normal">우편발송비</span>}
                      {isExternalRecognition ? <span className={`mt-0.5 block text-xs font-normal ${transaction.confirmedAccountSubjectName ? "text-[var(--color-green-ink)]" : "text-[var(--color-stone)]"}`}>{transaction.confirmedAccountSubjectName ? transaction.sourceKind === "dongil_fixed_certificate" ? "ERP 확정 · 정액필증 명단 대조" : "ERP 확정" : "Ledger 원장 분류"}</span> : transaction.operatingAccount ? (
                        <span className="mt-0.5 block text-xs font-normal text-[var(--color-stone)]">2026 운영비 · 원본 {transaction.confirmedAccountSubjectName}</span>
                      ) : transaction.confirmedAccountSubjectName ? <span className="mt-0.5 block text-xs font-normal text-[var(--color-green-ink)]">ERP 확정</span> : transaction.recommendedAccountSubjectName ? <span className="mt-0.5 block text-xs font-normal text-[var(--color-stone)]">추천</span> : null}
                    </td>
                    <td className="col-span-full">
                      <div className="flex flex-wrap items-center gap-1 text-xs font-semibold text-[var(--color-stone)] @min-[60rem]:justify-center">
                        {!isExternalRecognition && transaction.accountingResult ? <span className={`whitespace-nowrap rounded-full px-2 py-0.5 ${accountingResultClasses[transaction.accountingResult]}`}>{transaction.accountingResult}</span> : null}
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 ${classificationClasses[transaction.classificationStatus]}`}>{isExternalRecognition ? externalStatusLabel(transaction.recognitionStatus, transaction.accountingTreatment) : classificationLabels[transaction.classificationStatus]}</span>
                        {!isExternalRecognition && transaction.workflowStage ? <span className="whitespace-nowrap">{transaction.workflowStage}</span> : null}
                        {isExternalRecognition ? <span className="break-keep">{externalRecognitionKindLabel(transaction.sourceKind)} 원본</span> : null}
                        {transaction.sourceReconciliationIssue ? <span className="whitespace-nowrap font-bold text-amber-900">원본 확인 필요</span> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </FinanceDataTable>

          <div className="border-t border-[var(--color-soft-border)] bg-white px-3 py-2">
            <FinancePagination
              hrefForPage={(targetPage) => bankTransactionPageHref(targetPage, filters)}
              page={pageData.page}
              pageSize={pageData.pageSize}
              totalCount={pageData.totalCount}
              totalPages={pageData.totalPages}
            />
          </div>
        </section>
      </div>

      {selectedTransaction ? (
        <BankTransactionDetailDrawer
          accountSubjects={accountSubjects}
          accountName={accounts.get(selectedTransaction.bankAccountId)?.accountName ?? "계좌 정보 없음"}
          closeHref={currentListHref}
          key={selectedTransaction.id}
          rulePreview={rulePreview}
          saveDetailOverridesAction={saveDetailOverridesAction}
          saveReviewAction={saveReviewAction}
          transaction={selectedTransaction}
        />
      ) : null}
    </ErpShell>
  );
}

type FilterChip = {
  key: "bankAccountId" | "classificationStatus" | "dateFrom" | "dateTo" | "externalRecognitionKind" | "query" | "sourceReconciliationStatus" | "transactionKind";
  label: string;
};

function buildFilterChips(filters: BankTransactionListFilters, selectedAccount?: RegisteredBankAccount): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.query) chips.push({ key: "query", label: `검색: ${filters.query}` });
  if (filters.transactionKind) chips.push({ key: "transactionKind", label: filters.transactionKind });
  if (filters.bankAccountId) chips.push({ key: "bankAccountId", label: selectedAccount ? bankAccountOptionLabel(selectedAccount) : "선택 계좌" });
  if (filters.dateFrom) chips.push({ key: "dateFrom", label: `시작: ${filters.dateFrom}` });
  if (filters.dateTo) chips.push({ key: "dateTo", label: `종료: ${filters.dateTo}` });
  if (filters.classificationStatus) chips.push({ key: "classificationStatus", label: classificationLabels[filters.classificationStatus] });
  if (filters.externalRecognitionKind) chips.push({ key: "externalRecognitionKind", label: filters.externalRecognitionKind === "FIXED_CERTIFICATE" ? "동일건설 정액 필증 3천만원" : "일반 외부납입" });
  if (filters.sourceReconciliationStatus) chips.push({ key: "sourceReconciliationStatus", label: "원본 확인 필요" });
  return chips;
}

export function bankTransactionPageHref(page: number, filters: BankTransactionListFilters) {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (filters.query) params.set("q", filters.query);
  if (filters.transactionKind) params.set("kind", filters.transactionKind);
  if (filters.bankAccountId) params.set("accountId", filters.bankAccountId);
  if (filters.dateFrom) params.set("from", filters.dateFrom);
  if (filters.dateTo) params.set("to", filters.dateTo);
  if (filters.originType) params.set("origin", filters.originType);
  if (filters.externalRecognitionKind) params.set("externalKind", externalRecognitionKindParam(filters.externalRecognitionKind));
  if (filters.classificationStatus) params.set("status", filters.classificationStatus);
  if (filters.reviewRequired) params.set("view", "review");
  if (filters.sourceReconciliationStatus) params.set("sourceReview", "required");
  const query = params.toString();
  return `/finance/bank-transactions${query ? `?${query}` : ""}`;
}

function ActivityViewTabs({ filters }: { filters: BankTransactionListFilters }) {
  const activeView = filters.reviewRequired
    ? "review"
    : filters.originType === "BANK_TRANSACTION"
      ? "bank"
      : filters.originType === "EXTERNAL_RECOGNITION"
        ? "external"
        : "all";
  const items = [
    { description: "은행 + 외부납입", label: "전체 거래내역", shortLabel: "전체", value: "all" },
    { description: "실제 통장 입출금", label: "은행 거래내역", shortLabel: "은행", value: "bank" },
    { description: "비현금·신탁 인정", label: "외부납입 인정", shortLabel: "외부납입", value: "external" },
    { description: "미확인·보류·원본", label: "검토 필요", shortLabel: "검토 필요", value: "review" },
  ] as const;

  return (
    <nav aria-label="거래내역 구분" className="grid grid-cols-4 gap-1 rounded-xl border bg-white p-1">
      {items.map((item) => {
        const active = activeView === item.value;
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={`flex min-h-10 items-center justify-center gap-2 rounded-lg transition-colors ${active ? "bg-[var(--color-pressed-charcoal)] text-white" : "text-[var(--color-stone)] hover:bg-[var(--color-sky-wash)]"}`}
            href={activityViewHref(item.value, filters)}
            key={item.value}
          >
            <span className="text-xs font-bold @lg:text-sm">
              <span className="@max-lg:sr-only">{item.label}</span>
              <span aria-hidden="true" className="@lg:hidden">{item.shortLabel}</span>
            </span>
            <span className="text-xs @max-[54rem]:sr-only">{item.description}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ExternalRecognitionKindTabs({
  breakdown,
  filters,
}: {
  breakdown?: ExternalRecognitionBreakdown;
  filters: BankTransactionListFilters;
}) {
  const items = [
    { key: "all", kind: undefined, label: "전체 외부납입", summary: breakdown?.all },
    { key: "fixed", kind: "FIXED_CERTIFICATE" as const, label: "동일건설 정액 필증 3천만원", summary: breakdown?.fixed },
    { key: "general", kind: "GENERAL" as const, label: "일반 외부납입", summary: breakdown?.general },
  ];
  return (
    <nav aria-label="외부납입 원본 구분" className="grid gap-2 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-morning-tint)]/35 p-2 @2xl:grid-cols-3">
      {items.map((item) => {
        const active = filters.externalRecognitionKind === item.kind;
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={`rounded-lg border px-3 py-2.5 text-center transition ${active ? "border-[var(--color-deep-cobalt)] bg-white text-[var(--color-deep-cobalt)] shadow-sm" : "border-transparent bg-white/70 text-[var(--color-midnight-ink)] hover:border-[var(--color-soft-border)]"}`}
            href={bankTransactionPageHref(1, { ...filters, externalRecognitionKind: item.kind })}
            key={item.key}
          >
            <span className="block text-sm font-black">{item.label}</span>
            <span className="mt-0.5 block text-xs text-[var(--color-stone)]">
              {item.summary
                ? `${item.summary.rowCount.toLocaleString("ko-KR")}건 · ${formatKrw(item.summary.total)}`
                : "원본 종류 기준"}
            </span>
          </Link>
        );
      })}
      <p className="col-span-full px-1 text-xs text-[var(--color-stone)]">현재 유효한 외부납입 원본만 건수와 인정 합계에 반영해.</p>
    </nav>
  );
}

export function activityViewHref(view: "all" | "bank" | "external" | "review", filters: BankTransactionListFilters) {
  const shared: BankTransactionListFilters = {
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    query: filters.query,
    transactionKind: filters.transactionKind,
  };
  if (view === "bank") return bankTransactionPageHref(1, { ...shared, bankAccountId: filters.bankAccountId, originType: "BANK_TRANSACTION" });
  if (view === "external") return bankTransactionPageHref(1, { ...shared, originType: "EXTERNAL_RECOGNITION", transactionKind: undefined });
  if (view === "review") return bankTransactionPageHref(1, { ...shared, reviewRequired: true });
  return bankTransactionPageHref(1, shared);
}

function externalRecognitionKindParam(kind: NonNullable<BankTransactionListFilters["externalRecognitionKind"]>) {
  return kind === "FIXED_CERTIFICATE" ? "fixed" : "general";
}

function compactAccountName(account: RegisteredBankAccount) {
  const digits = account.accountNo.replace(/\D/g, "");
  return `${account.bankName} · ${digits.slice(-4) || account.accountNo}`;
}

function bankAccountOptionLabel(account: RegisteredBankAccount) {
  const digits = account.accountNo.replace(/\D/g, "");
  const prefix = digits.slice(0, 5);
  const accountLabel = `${account.bankName} · ${account.accountName}`;
  return prefix ? `${accountLabel} (${prefix})` : accountLabel;
}

function signedAmount(amount: number, kind: "입금" | "출금" | null) {
  const sign = kind === "입금" ? "+" : kind === "출금" ? "−" : "";
  return `${sign}${formatKrw(amount)}`;
}

function formatDate(value: string) {
  return value.slice(0, 16).replace("T", " ");
}

function sourceTransactionDateTime(date: string, time: string | null) {
  if (!date) return "일시 미확인";
  return time ? `${date} ${time}` : date;
}

function SummaryCard({ label, note, value }: { label: string; note: string; value: string }) {
  return (
    <div className="bg-white px-2 py-2 text-center">
      <p className="text-xs font-semibold text-[var(--color-stone)]">{label}</p>
      <p className="mt-1 whitespace-nowrap font-bold tabular-nums text-[var(--color-midnight-ink)]">{value}</p>
      <p className="mt-0.5 text-xs text-[var(--color-stone)]">{note}</p>
    </div>
  );
}

function FilteredSummaryCards({ summary }: { summary: FilteredFinancialActivitySummary }) {
  const netCashChange = summary.bankDepositTotal - summary.bankWithdrawalTotal;
  const transactionTotal = Math.abs(summary.bankDepositTotal)
    + Math.abs(summary.bankWithdrawalTotal)
    + Math.abs(summary.externalRecognitionTotal);
  return (
    <section aria-label="검색 결과 금액 합계" className="mt-2 grid gap-px overflow-hidden rounded-lg border bg-[var(--color-soft-border)] @min-[60rem]:grid-cols-[1.3fr_repeat(4,1fr)]">
      <SearchTotalCard
        emphasized
        label="조회 거래 총액"
        note="입금·출금·비현금 인정의 절대금액 합계"
        value={formatKrw(transactionTotal)}
      />
      <SearchTotalCard label="입금 합계" note="실제 조합계좌 입금" value={formatKrw(summary.bankDepositTotal)} />
      <SearchTotalCard label="출금 합계" note="실제 조합계좌 출금" value={formatKrw(summary.bankWithdrawalTotal)} />
      <SearchTotalCard
        label="외부납입 인정 합계"
        note={`${summary.externalRecognitionCount.toLocaleString("ko-KR")}건 · 통장 입금 아님`}
        value={formatKrw(summary.externalRecognitionTotal)}
      />
      <SearchTotalCard label="순현금 증감" note="입금 − 출금" value={formatSignedKrw(netCashChange)} />
    </section>
  );
}

function SearchTotalCard({ emphasized = false, label, note, value }: { emphasized?: boolean; label: string; note: string; value: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-2 px-2 py-1 @min-[60rem]:block @min-[60rem]:py-2 @min-[60rem]:text-center ${emphasized ? "bg-[var(--color-sprout)]" : "bg-[var(--color-cloud-veil)]"}`}>
      <p className="text-xs font-semibold text-[var(--color-stone)]">{label}</p>
      <p className="whitespace-nowrap text-sm font-bold tabular-nums text-[var(--color-midnight-ink)] @min-[70rem]:text-base">{value}</p>
      <p className="basis-full text-[11px] text-[var(--color-stone)]">{note}</p>
    </div>
  );
}

function formatSignedKrw(value: number) {
  if (value > 0) return `+${formatKrw(value)}`;
  if (value < 0) return `−${formatKrw(Math.abs(value))}`;
  return formatKrw(0);
}

function cashImpactLabel(value?: string) {
  if (value === "BANK_CASH") return "조합계좌 현금";
  if (value === "TRUST_HELD") return "신탁사 보관";
  return "비현금 인정";
}

function externalRecognitionKindLabel(sourceKind?: string | null) {
  return sourceKind === "dongil_fixed_certificate" ? "정액필증 3천만원" : "일반 외부납입";
}

function externalAccountingLabel(value?: string | null) {
  if (value === "confirmed_loss") return "외부납입 인정 · 확정결손";
  if (value === "trust_receipt") return "외부납입 인정 · 신탁사 보관 수납";
  return "외부납입 인정 · 회계 처리 검토";
}

function externalStatusLabel(status?: string | null, accountingTreatment?: string | null) {
  if (status === "CANCELLED") return "취소 원본 보존";
  if (accountingTreatment === "pending_review") return "회계 검토 보류";
  return "인정 반영";
}
