"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { BankUploadResult } from "./bank-transaction-upload-input";
import { bankUploadCount, bankUploadTime } from "./bank-transaction-upload-review";
import { formatKrw } from "./finance-data";
import { quickExpenseEntryHref } from "./quick-expense-entry";

export function BankTransactionUploadReceipt({ result }: { result: BankUploadResult }) {
  const [accountId, setAccountId] = useState(result.accounts[0]?.id);
  const account = result.accounts.find((entry) => entry.id === accountId) ?? result.accounts[0];
  const [showDuplicates, setShowDuplicates] = useState(result.importedCount === 0);
  const saved = result.accounts.flatMap(entry => entry.rows.filter(row => row.transactionId && row.classification));
  const rows = account?.rows.filter((row) => showDuplicates === !row.transactionId) ?? [];

  return (
    <section aria-labelledby="bank-upload-result-title" className="min-w-0 scroll-mt-36 space-y-4" id="bank-upload-result" tabIndex={-1}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-sprout)] px-4 py-3.5 text-[var(--color-green-ink)]" role="status">
        <h2 className="flex items-center gap-2 text-xl font-bold sm:text-2xl" id="bank-upload-result-title" tabIndex={-1}><CheckCircle2 aria-hidden="true" className="size-5" />저장 결과</h2>
        <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm tabular-nums [&_strong]:text-base sm:[&_strong]:text-xl">
          <span>원본 <strong>{bankUploadCount(result.importedCount + result.duplicateCount)}건</strong></span>
          <span>신규 저장 <strong>{bankUploadCount(result.importedCount)}건</strong></span>
          <span>중복 제외 <strong>{bankUploadCount(result.duplicateCount)}건</strong></span>
          {saved.length > 0 && (["확정", "추천", "확인 필요"] as const).map(status =>
            <span key={status}>계정 {status} <strong>{bankUploadCount(saved.filter(row => row.classification === status).length)}건</strong></span>)}
        </p>
        <Link className="ml-auto rounded-lg border bg-white px-3 py-2 text-sm font-bold" href="/finance/exp?view=withdrawals">미결의 출금내역 보기</Link>
      </div>
      {account ? (
        <div className="grid min-w-0 overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] md:grid-cols-[minmax(185px,.78fr)_minmax(0,2.3fr)]">
          <div aria-label="저장 결과 계좌" className="min-w-0 border-b border-[var(--color-soft-border)] px-3 py-4 md:border-b-0 md:border-r" role="group">
            <h3 className="mb-2 px-1 text-base font-bold">계좌별 저장 결과</h3>
            {result.accounts.map((entry) => (
              <button aria-pressed={account.id === entry.id} className="w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[var(--color-cloud-veil)] aria-pressed:bg-[var(--color-morning-tint)]" key={entry.id} onClick={() => { setAccountId(entry.id); setShowDuplicates(entry.importedCount === 0); }} type="button">
                <span className="block break-words font-bold">{entry.label}</span>
                <span className="block text-xs leading-5 text-[var(--color-stone)]">신규 {bankUploadCount(entry.importedCount)}건 · 중복 {bankUploadCount(entry.duplicateCount)}건</span>
              </button>
            ))}
          </div>
          <div className="min-w-0">
            <div className="px-4 pb-2 pt-4">
              <h3 className="break-words text-lg font-bold">{account.label}</h3>
              <p aria-label="저장된 계좌 입출금 합계" className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-xl bg-[var(--color-cloud-veil)] px-3 py-2 text-sm tabular-nums [&_strong]:text-base sm:[&_strong]:text-xl">
                <span className="text-xs text-[var(--color-stone)]">저장된 거래 기준</span>
                <span>입금 <strong>{formatKrw(account.savedDeposit)}</strong></span>
                <span>출금 <strong>{formatKrw(account.savedWithdrawal)}</strong></span>
              </p>
            </div>
            <div aria-label="저장 결과 범위" className="flex gap-4 border-b border-[var(--color-soft-border)] px-4 pt-2 text-sm" role="group">
              <button aria-pressed={!showDuplicates} className="border-b-2 border-transparent px-1 pb-2 font-semibold aria-pressed:border-[var(--color-deep-cobalt)] aria-pressed:text-[var(--color-deep-cobalt)]" onClick={() => setShowDuplicates(false)} type="button">신규 저장 {bankUploadCount(account.importedCount)}</button>
              <button aria-pressed={showDuplicates} className="border-b-2 border-transparent px-1 pb-2 font-semibold aria-pressed:border-[var(--color-deep-cobalt)] aria-pressed:text-[var(--color-deep-cobalt)]" onClick={() => setShowDuplicates(true)} type="button">중복 제외 {bankUploadCount(account.duplicateCount)}</button>
            </div>
            {rows.length ? <div aria-label={showDuplicates ? "중복 제외 거래" : "신규 저장 거래"} className="max-h-[28rem] overflow-auto" role="region" tabIndex={0}>
              <table className="w-full min-w-[650px] border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]"><tr className="[&>th]:px-3 [&>th]:py-2.5"><th scope="col">원본 행</th><th scope="col">거래일시</th><th scope="col">적요</th><th className="text-right" scope="col">입금</th><th className="text-right" scope="col">출금</th><th scope="col">계정 자동분류</th><th scope="col">처리 결과</th></tr></thead>
                <tbody>{rows.map((row) => (
                  <tr className="[&>td]:border-b [&>td]:border-[var(--color-soft-border)] [&>td]:px-3 [&>td]:py-2.5" key={row.sourceLine}>
                    <td className="tabular-nums">{row.sourceLine}</td><td className="whitespace-nowrap tabular-nums">{bankUploadTime(row.transactedAt)}</td><td className="max-w-56 break-words whitespace-pre-line">{row.description || "–"}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{row.depositAmount ? formatKrw(row.depositAmount) : "–"}</td><td className="text-right whitespace-nowrap tabular-nums">{row.withdrawalAmount ? formatKrw(row.withdrawalAmount) : "–"}</td>
                    <td className="min-w-36"><strong>{row.classification ? [row.accountTitle, row.classification].filter(Boolean).join(" · ") : "–"}</strong>
                      {row.reason && <p className="mt-1 text-xs text-slate-600">{row.reason}</p>}</td>
                    <td className="whitespace-nowrap"><p className="font-semibold">{row.transactionId ? "저장됨" : "중복으로 제외"}</p>{row.transactionId && row.withdrawalAmount > 0 ? <p className="mt-1 flex flex-wrap gap-2 text-xs font-semibold text-[var(--color-deep-cobalt)]"><Link aria-label={`${row.sourceLine}행 출금거래 사후결의 초안 작성`} href={`/finance/exp?bankTransactionId=${encodeURIComponent(row.transactionId)}`}>사후결의 작성</Link><Link aria-label={`${row.sourceLine}행 출금거래 간편 등록`} href={quickExpenseEntryHref("BANK_TRANSFER", row.transactionId)}>간편 등록</Link></p> : null}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div> : <p className="px-4 py-6 text-center text-sm text-[var(--color-stone)]">{showDuplicates ? "중복으로 제외된 거래가 없습니다." : "새로 저장된 거래가 없습니다."}</p>}
            <div className="flex justify-end px-4 py-3"><Link className="rounded-full bg-[var(--color-pressed-charcoal)] px-4 py-2 text-sm font-semibold text-white" href={`/finance/bank-transactions?accountId=${encodeURIComponent(account.id)}`}>ERP 거래내역 보기</Link></div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
