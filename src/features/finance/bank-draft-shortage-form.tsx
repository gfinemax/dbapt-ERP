import Link from "next/link";
import { expenseResolutionHref } from "./expense-entry";
import type { BankDraftBudgetShortage, BankDraftPreparationRow } from "./bank-draft-submission";

export type AdjustmentInput = { budgetId: string; month: string; sourceId: string; amount: number; reason: string; authority: string };

function money(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}

const reflectedState = { USED: "집행", RESERVED: "예약", PENDING: "반영 대기" };

export function BudgetReviewDraft({ row, busy, onToggle }: {
  row: BankDraftPreparationRow;
  busy: boolean;
  onToggle: (id: string, exclude: boolean) => void;
}) {
  const info = row.reviewDetail;
  if (!info) return null;
  const isExcluded = row.state === "BUDGET_EXCLUDED";
  return <li className="rounded-md border border-slate-200 bg-white p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p><Link className="font-semibold text-blue-800 underline" href={expenseResolutionHref({ resolutionId: row.id })} target="_blank" rel="noopener noreferrer">{row.number} {row.subject}</Link> · {row.date} · <strong>{money(info.amount)}</strong></p>
      {info.canExclude ? <button type="button" className="rounded-md border border-slate-300 px-2 py-1 font-semibold disabled:opacity-50"
        disabled={busy} aria-label={`${row.number} ${isExcluded ? "다시 포함" : "반영 제외"}`} onClick={() => onToggle(row.id, !isExcluded)}>
        {isExcluded ? "다시 포함" : "반영 제외"}
      </button> : null}
    </div>
    <p className="mt-1">출금 적요 {info.bankDescription || "미기재"}{info.vendor && info.vendor !== info.bankDescription ? ` · 거래처 ${info.vendor}` : ""}</p>
    {info.reason ? <p className="mt-1">{info.reason}</p> : null}
    <p className="mt-1">저장 계정 {info.accountTitle} · 예산 후보 {row.budget?.name} / {info.detailName} · 증빙 {info.evidenceCount}건</p>
    {info.evidenceCount === 0 ? <p className="text-amber-900">실제 지출 용도를 확인해줘.</p> : null}
    {isExcluded && row.budget && typeof row.budget.remaining === "number" ? <p className="mt-1 text-slate-700">제외 후 연간 예상 잔액 {money(row.budget.remaining)}</p> : null}
  </li>;
}

export function BudgetShortageForm({ shortage, rows = [], busy, onToggle, onCreate }: {
  shortage: BankDraftBudgetShortage;
  rows?: BankDraftPreparationRow[];
  busy: boolean;
  onToggle?: (id: string, exclude: boolean) => void;
  onCreate?: (input: AdjustmentInput) => void;
}) {
  const { budgetId, budgetName, month, amount, sources, adjustmentStatus, adjustmentNumber } = shortage;
  const active = adjustmentStatus === "DRAFT" || adjustmentStatus === "SUBMITTED";
  return <li className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm">
    <p className="font-semibold">{budgetName} · {month.slice(0, 7)} · 부족 {money(amount)}</p>
    <p className="mt-1">연간 한도 {money(shortage.annualLimit ?? 0)} · 반영액 {money(shortage.annualLoad ?? 0)} · 연결 예정 {money(shortage.additional)}</p>
    <p>연간 부족 {money(shortage.annualShortage)}</p>
    {onToggle && rows.some(row => row.reviewDetail?.canExclude) ? <div className="mt-3">
      <p className="font-semibold">반영 예정 결의서</p>
      <ul className="mt-1 grid gap-2">{rows.filter(row => row.reviewDetail?.canExclude).map(row => <BudgetReviewDraft key={row.id} row={row} busy={busy} onToggle={onToggle} />)}</ul>
    </div> : null}
    {shortage.reflected?.length ? <details className="mt-2">
      <summary className="cursor-pointer font-semibold">이미 반영된 내역 {shortage.reflected.length}건</summary>
      <ul className="mt-1 space-y-1">{shortage.reflected.map((entry, index) => <li key={`${entry.id}:${index}`}>
        {entry.resolutionId ? <Link className="underline" href={expenseResolutionHref({ resolutionId: entry.resolutionId })} target="_blank" rel="noopener noreferrer">{entry.number} {entry.title}</Link> : entry.title}
        {" · "}{money(entry.amount)}{" · "}{reflectedState[entry.state]}
      </li>)}</ul>
    </details> : null}
    {active ? <p className="mt-2">
      {adjustmentStatus === "SUBMITTED" ? "예산 조정 승인대기" : "예산변경 작성중"} · <Link className="font-semibold underline" href="/basic-info/approval#budget-adjustments" target="_blank" rel="noopener noreferrer">{adjustmentNumber} 열기</Link>
    </p> : <>
      {adjustmentStatus === "REJECTED" ? <p className="mt-2">이전 조정안 {adjustmentNumber}이 반려됐어. 승인 근거를 다시 확인해줘.</p> : null}
      {!onCreate ? <p className="mt-2">예산변경 초안 저장은 관리자 권한이 필요합니다.</p> : sources.length === 0 ? <p className="mt-2">월·연 가용액이 충분한 차감 예산이 없어. 예산변경에서 확인해줘.</p> :
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold">예산변경 초안 만들기</summary>
          <form className="mt-2 grid gap-2" onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            onCreate({ budgetId, month, amount, sourceId: String(form.get("source")), reason: String(form.get("reason")), authority: String(form.get("authority")) });
          }}>
            <label className="grid gap-1">차감 예산
              <select name="source" className="rounded-md border bg-white p-2" defaultValue="" required disabled={busy}>
                <option value="" disabled>승인 근거를 확인한 항목 선택</option>
                {sources.map(source => <option key={source.id} value={source.id}>{source.name} · {source.type === "RESERVE_USE" ? "예비비 사용" : "타 예산 전용"} · 연간 가용액 {money(source.annualAvailable)}</option>)}
              </select>
            </label>
            <label className="grid gap-1">조정 사유<input className="rounded-md border bg-white p-2" name="reason" defaultValue={`${month.slice(0, 7)} ${budgetName} 부족분 보강`} required disabled={busy} maxLength={500} /></label>
            <label className="grid gap-1">승인 근거<input className="rounded-md border bg-white p-2" name="authority" placeholder="전용 또는 예비비 사용을 허용한 규약·의결·결재문서" required disabled={busy} maxLength={500} /></label>
            <button className="justify-self-start rounded-md border bg-white px-3 py-2 font-semibold" type="submit" disabled={busy}>예산변경 초안 저장</button>
          </form>
        </details>}
    </>}
  </li>;
}
