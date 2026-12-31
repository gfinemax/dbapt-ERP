"use client";

import { AlertCircle, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatKrw } from "./finance-data";
import { formatBankUploadIssue, type BankTransactionUploadPreview, type BankRegistrationPreview } from "./bank-transaction-upload-input";

type Transaction = BankTransactionUploadPreview["rows"][number];
type ReviewRow = { line: number; transaction?: Transaction; issue?: string; issueLabel?: string };

export function bankUploadCount(value: number) {
  return value.toLocaleString("ko-KR");
}

export function bankUploadTime(value: string) {
  const localTime = new Date(value);
  if (Number.isNaN(localTime.getTime())) return "–";
  const parts = Object.fromEntries(bankUploadDateTime.formatToParts(localTime).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

const bankUploadDateTime = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23", timeZone: "Asia/Seoul",
});

export function BankTransactionUploadReview({
  preview, registration, checking, unavailable, accountMapping, canSave, isSaving, saveLabel, saveHint, saveMessage, saveError, onSave, onEditSource, onEditAccount,
}: {
  preview: BankTransactionUploadPreview | null;
  registration?: Map<number, BankRegistrationPreview["choice"]>;
  checking?: boolean;
  unavailable?: boolean;
  accountMapping?: ReactNode;
  canSave: boolean;
  isSaving: boolean;
  saveLabel: string;
  saveHint?: string;
  saveMessage: string | null;
  saveError: string | null;
  onSave: () => void;
  onEditSource: (line?: number) => void;
  onEditAccount: (key: string) => void;
}) {
  const [showIssues, setShowIssues] = useState(false);
  const [selectedLine, setSelectedLine] = useState<number>();
  const filterRef = useRef<HTMLButtonElement>(null);

  if (!preview) {
    return (
      <section aria-labelledby="bank-upload-preview-title" className="rounded-2xl border border-dashed border-[var(--color-soft-border)] bg-[var(--color-paper-white)] px-5 py-8 text-center">
        <FileSpreadsheet aria-hidden="true" className="mx-auto mb-2 size-5 text-[var(--color-stone)]" />
        <h2 id="bank-upload-preview-title" className="text-base font-bold">업로드 미리보기</h2>
        <p className="mt-1 text-sm text-[var(--color-stone)]">파일을 선택하거나 표를 붙여넣으면 거래내역과 검증 결과를 확인할 수 있습니다.</p>
      </section>
    );
  }

  const issuesByLine = new Map(preview.issues.flatMap((issue) =>
    issue.scope === "transaction" && issue.line !== undefined ? [[issue.line, issue]] : []));
  const accountsByKey = new Map(preview.sourceAccounts.map((account) => [account.key, account]));
  const rows: ReviewRow[] = preview.rows.map((transaction) => ({
    line: transaction.sourceLine, transaction,
    issue: accountsByKey.get(transaction.sourceAccountKey)?.error,
    issueLabel: "계좌 연결 필요",
  }));
  for (const [line, issue] of issuesByLine) rows.push({ line, issue: issue.message, issueLabel: issue.label });
  rows.sort((a, b) => a.line - b.line);

  const issueRows = rows.filter((row) => row.issue);
  const fileIssues = preview.issues.filter((issue) => !issue.scope);
  const isIssueView = showIssues && issueRows.length > 0;
  const selectedIssue = issueRows.find((row) => row.line === selectedLine) ?? issueRows[0];
  const selectedTransaction = selectedIssue?.transaction;
  const selectedSourceAccount = selectedTransaction && accountsByKey.get(selectedTransaction.sourceAccountKey);
  const validatedCount = preview.rows.filter((row) => row.bankAccountId).length;
  const linkedTotals = [...preview.accountTotals.entries()].filter(([key]) => key.startsWith("erp:")).map(([, totals]) => totals);
  const deposit = linkedTotals.reduce((sum, totals) => sum + totals.depositTotal, 0);
  const withdrawal = linkedTotals.reduce((sum, totals) => sum + totals.withdrawalTotal, 0);

  function showIssue(line?: number) {
    setSelectedLine(line);
    setShowIssues(true);
    filterRef.current?.focus();
    filterRef.current?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <section aria-labelledby="bank-upload-preview-title" className="min-w-0 scroll-mt-36 space-y-4" id="bank-upload-preview" tabIndex={-1}>
      <div aria-live="polite" className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <dl className="grid grid-cols-3 gap-1 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-1.5 sm:gap-2 sm:p-2.5">
          <ReviewMetric label="원본" value={rows.length || preview.sourceCount ? `${bankUploadCount(preview.sourceCount)}건` : "–"} />
          <ReviewMetric label="검증 완료" value={`${bankUploadCount(validatedCount)}건`} tone="good" />
          <ReviewMetric label={fileIssues.length && !issueRows.length ? "파일 확인" : "수정 필요"} value={issueRows.length ? `${bankUploadCount(issueRows.length)}건` : fileIssues.length ? `${fileIssues.length}개` : "0건"} tone={preview.issues.length ? "warning" : undefined} />
        </dl>
        <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] px-4 py-3">
          <dl className="grid grid-cols-2 divide-x divide-[var(--color-soft-border)] tabular-nums">
            <div className="min-w-0 pr-2"><dt className="text-xs font-semibold text-[var(--color-stone)]">입금</dt><dd className="mt-0.5 break-words text-base font-bold sm:text-xl">{validatedCount && Number.isSafeInteger(deposit) ? formatKrw(deposit) : "–"}</dd></div>
            <div className="min-w-0 pl-3"><dt className="text-xs font-semibold text-[var(--color-stone)]">출금</dt><dd className="mt-0.5 break-words text-base font-bold sm:text-xl">{validatedCount && Number.isSafeInteger(withdrawal) ? formatKrw(withdrawal) : "–"}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-[var(--color-stone)]">검증 완료 거래 기준{preview.comparedSourceTotal ? " · 원본 합계 일치" : ""}</p>
        </div>
      </div>

      {fileIssues.length ? (
        <div className="rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-sunset-soft)] px-4 py-3 text-sm" role="alert">
          <p className="flex items-center gap-2 font-bold"><AlertCircle aria-hidden="true" className="size-4" />원본 파일을 확인해 주세요</p>
          <ul className="mt-1 space-y-1.5">
            {fileIssues.map((issue, index) => (
              <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1" key={index}>
                {formatBankUploadIssue(issue)}
                <button className="font-semibold underline underline-offset-4" onClick={() => onEditSource(issue.line)} type="button">{issue.line ? `원본 ${issue.line}행으로 이동` : "원본 입력 열기"}</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="min-w-0 overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--color-soft-border)] px-4 pt-3">
          <h2 className="pb-3 text-base font-bold" id="bank-upload-preview-title" tabIndex={-1}>업로드 미리보기</h2>
          <div aria-label="거래 검토 범위" className="flex gap-4" role="group">
            <FilterButton active={!isIssueView} onClick={() => setShowIssues(false)}>전체 {bankUploadCount(preview.sourceCount)}</FilterButton>
            {issueRows.length ? <FilterButton active={isIssueView} filterRef={filterRef} onClick={() => setShowIssues(true)}>수정 필요 {bankUploadCount(issueRows.length)}</FilterButton> : null}
          </div>
        </div>
        {isIssueView && selectedIssue ? (
          <div className="grid min-w-0 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,1fr)]">
            <div aria-label="수정이 필요한 거래" className="max-h-80 min-w-0 divide-y divide-[var(--color-soft-border)] overflow-auto py-1.5" role="group">
              {issueRows.map((row) => (
                <button aria-pressed={row.line === selectedIssue.line} className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-3 border-l-4 border-transparent px-3.5 py-3 text-left text-sm hover:bg-[var(--color-cloud-veil)] aria-pressed:border-[var(--color-deep-cobalt)] aria-pressed:bg-[var(--color-sunset-soft)]" key={row.line} onClick={() => setSelectedLine(row.line)} type="button">
                  <span className="font-bold tabular-nums">{row.line}행</span>
                  <span className="min-w-0 break-words">{row.issue}</span>
                </button>
              ))}
            </div>
            <div aria-label={`원본 ${selectedIssue.line}행 상세`} className="min-w-0 border-t border-[var(--color-soft-border)] bg-white px-4 py-4 xl:border-l xl:border-t-0" role="region">
              <h3 className="text-lg font-bold">원본 {selectedIssue.line}행</h3>
              <p className="mt-2 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold">{selectedIssue.issue}</p>
              {selectedTransaction ? (
                <p className="mt-3 break-words text-sm leading-6 text-[var(--color-stone)]">{bankUploadTime(selectedTransaction.transactedAt)} · {selectedTransaction.description || "적요 없음"}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button className="h-9 rounded-full px-4" onClick={() => onEditSource(selectedIssue.line)} type="button" variant={selectedTransaction ? "outline" : "default"}>원본 {selectedIssue.line}행 수정</Button>
                {selectedTransaction && selectedSourceAccount?.eligibleAccountIds.length ? <Button className="h-9 rounded-full px-4" onClick={() => onEditAccount(selectedTransaction.sourceAccountKey)} type="button">계좌 연결 확인</Button> : null}
              </div>
            </div>
          </div>
        ) : rows.length ? (
          <>
            {checking && <p className="p-2 text-sm" role="status">거래처별 계정과목을 확인하고 있습니다…</p>}
            {unavailable && <p className="p-2 text-sm" role="status">자동분류 미리보기를 불러오지 못했습니다. 저장할 때 다시 확인합니다.</p>}
            <div aria-label="미리보기 거래 내역" className="hidden max-h-[34rem] overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-deep-cobalt)] md:block" role="region" tabIndex={0}>
              <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 z-10 bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)] shadow-[0_1px_0_var(--color-soft-border)]">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-3">
                    <th scope="col">원본 행</th><th scope="col">거래일시</th><th scope="col">계좌</th><th scope="col">적요</th>
                    <th className="text-right" scope="col">입금</th><th className="text-right" scope="col">출금</th><th className="text-right" scope="col">잔액</th>
                    <th scope="col">상태</th><th scope="col">항 / 목·추천 계정</th><th scope="col">거래점</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ line, issue, issueLabel, transaction }) => {
                    const match = registration?.get(line);
                    return (
                    <tr className={`[&>td]:border-b [&>td]:border-[var(--color-soft-border)] [&>td]:px-3 [&>td]:py-3 ${issue ? "bg-[var(--color-sunset-soft)]/55" : "hover:bg-[var(--color-sky-wash)]"}`} key={line}>
                      <td className="tabular-nums">{line}</td>
                      <td className="whitespace-nowrap tabular-nums">{transaction ? bankUploadTime(transaction.transactedAt) : "–"}</td>
                      <td className="min-w-36 font-semibold">{transaction?.bankAccountName ?? "–"}</td>
                      <td className="min-w-32 max-w-64 break-words whitespace-pre-line">{transaction?.description || "–"}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{transaction?.depositAmount ? formatKrw(transaction.depositAmount) : "–"}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{transaction?.withdrawalAmount ? formatKrw(transaction.withdrawalAmount) : "–"}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{transaction?.balanceAmount != null ? formatKrw(transaction.balanceAmount) : "–"}</td>
                      <td className="whitespace-nowrap">{issue ? (
                        <button aria-label={`${line}행 오류 보기`} className="rounded-full bg-[var(--color-sunset-soft)] px-2.5 py-1 text-xs font-bold underline-offset-2 hover:underline" onClick={() => showIssue(line)} type="button">{issueLabel ?? "수정 필요"}</button>
                      ) : <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-sprout)] px-2.5 py-1 text-xs font-bold text-[var(--color-green-ink)]"><CheckCircle2 aria-hidden="true" className="size-3.5" />검증 완료</span>}</td>
                      <td className="min-w-28 text-xs leading-5 text-[var(--color-stone)]">{transaction ? <>{transaction.uploadedMajorCategory ? <span className="block">{transaction.uploadedMajorCategory}</span> : null}<span>{match?.name || transaction.recommendedAccountSubjectName || transaction.uploadedAccountTitle || transaction.matchStatus}</span>
                        {match ? <span className="block text-blue-900">{match.confirmed ? "자동 확정 예정" : "추천"} · {match.reason}</span> :
                          transaction.recommendedAccountSubjectName ? <span className="block">{transaction.matchStatus}</span> : null}</> : "–"}</td>
                      <td className="text-xs text-[var(--color-stone)]">{transaction?.branchName || "–"}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
            <ul aria-label="미리보기 거래 내역" className="max-h-96 divide-y divide-[var(--color-soft-border)] overflow-auto md:hidden">
              {rows.map(({ line, issue, issueLabel, transaction }) => (
                <li className={`grid min-w-0 gap-1 px-4 py-2.5 text-sm ${issue ? "bg-[var(--color-sunset-soft)]/55" : ""}`} key={line}>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-[var(--color-stone)]">
                    <span className="tabular-nums">{line}행 {transaction ? `· ${bankUploadTime(transaction.transactedAt)}` : ""}</span>
                    {issue ? <button aria-label={`${line}행 원본 오류 보기`} className="font-semibold text-[var(--color-midnight-ink)] underline underline-offset-2" onClick={() => showIssue(line)} type="button">{issueLabel ?? "수정 필요"}</button> : null}
                  </div>
                  {transaction ? <>
                    <p className="break-words font-semibold">{transaction.description || "적요 없음"}</p>
                    {registration?.get(line) && <p className="text-xs text-blue-900">
                      {registration.get(line)?.name} · {registration.get(line)?.confirmed ? "자동 확정 예정" : "추천"} · {registration.get(line)?.reason}
                    </p>}
                    <p className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums"><span>입금 {transaction.depositAmount ? formatKrw(transaction.depositAmount) : "–"}</span><span>출금 {transaction.withdrawalAmount ? formatKrw(transaction.withdrawalAmount) : "–"}</span></p>
                    <p className="break-words text-xs text-[var(--color-stone)]">{transaction.bankAccountName}{transaction.balanceAmount !== null ? ` · 잔액 ${formatKrw(transaction.balanceAmount)}` : ""}</p>
                  </> : <p className="break-words">{issue}</p>}
                </li>
              ))}
            </ul>
          </>
        ) : <p className="px-4 py-6 text-center text-sm text-[var(--color-stone)]">표시할 거래가 없습니다.</p>}
        {accountMapping}
      </div>

      {linkedTotals.length ? (
        <details className="rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">계좌별 입출금 합계 <span className="font-normal text-[var(--color-stone)]">{linkedTotals.length}개 계좌</span></summary>
          <dl aria-label="계좌별 입출금 합계" className="mt-2 divide-y divide-[var(--color-soft-border)] text-sm">
            {linkedTotals.map((totals) => <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2" key={totals.label}><dt className="font-semibold">{totals.label}</dt><dd className="tabular-nums">입금 {totals.depositCount}건 {formatKrw(totals.depositTotal)} · 출금 {totals.withdrawalCount}건 {formatKrw(totals.withdrawalTotal)}</dd></div>)}
          </dl>
        </details>
      ) : null}

      <div className="sticky bottom-3 z-[5] flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {issueRows.length ? <><p className="hidden font-semibold sm:block">수정 필요 {bankUploadCount(issueRows.length)}건</p><Button className="h-9 rounded-full px-4" onClick={() => showIssue()} type="button" variant="outline">오류 {bankUploadCount(issueRows.length)}건 보기</Button></>
            : <p className="font-semibold">{fileIssues.length ? "원본 파일 확인 필요" : `검증 완료 ${bankUploadCount(validatedCount)}건`}</p>}
        </div>
        <Button className="h-10 rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white" disabled={!canSave} onClick={onSave} type="button">{isSaving ? "저장 중…" : saveLabel}</Button>
        {saveHint ? <p className="basis-full text-sm text-[var(--color-stone)]">{saveHint}</p> : null}
        {saveMessage ? <p className="basis-full text-sm font-semibold text-[var(--color-green-ink)]" role="status">{saveMessage}</p> : null}
        {saveError ? <p className="basis-full text-sm font-semibold text-[var(--color-tangerine)]" role="alert">{saveError}</p> : null}
      </div>
    </section>
  );
}

function ReviewMetric({ label, value, tone }: { label: string; value: string; tone?: "good" | "warning" }) {
  const className = tone === "good" ? "bg-[var(--color-sprout)] text-[var(--color-green-ink)]" : tone === "warning" ? "bg-[var(--color-sunset-soft)]" : "bg-[var(--color-cloud-veil)]";
  return <div className={`min-w-0 rounded-xl px-2 py-2.5 sm:px-3 ${className}`}><dt className="text-xs font-semibold">{label}</dt><dd className="mt-1 text-lg font-bold tabular-nums sm:text-2xl">{value}</dd></div>;
}

function FilterButton({ active, children, filterRef, onClick }: { active: boolean; children: ReactNode; filterRef?: React.Ref<HTMLButtonElement>; onClick: () => void }) {
  return <button aria-pressed={active} className="border-b-2 border-transparent px-1 pb-2.5 text-sm font-semibold text-[var(--color-stone)] aria-pressed:border-[var(--color-deep-cobalt)] aria-pressed:text-[var(--color-deep-cobalt)]" onClick={onClick} ref={filterRef} type="button">{children}</button>;
}
