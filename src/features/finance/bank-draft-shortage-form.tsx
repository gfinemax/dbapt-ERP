import { useState } from "react";
import Link from "next/link";
import { expenseResolutionHref } from "./expense-entry";
import type { AdjustmentInput, BankDraftBudgetShortage, BankDraftPreparationRow } from "./bank-draft-submission";

export type { AdjustmentInput } from "./bank-draft-submission";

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

function IncidentalForm({ shortage, busy, onCreate }: {
  shortage: BankDraftBudgetShortage; busy: boolean; onCreate: (input: AdjustmentInput) => void;
}) {
  const [value, setValue] = useState("");
  const funding = shortage.incidental;
  if (funding === undefined) return null;
  if (!funding) return <p className="mt-2">사업비 부대비용 잔액을 확인할 수 없어 신청이 중지되었습니다.</p>;
  const { budgetId, month, amount, budgetName } = shortage;
  const { ceiling, pending, approved, external, documents } = funding;
  const remaining = ceiling - approved - pending - Number(value) - amount;
  const valid = value !== "" && Number.isSafeInteger(Number(value)) && Number(value) >= (external ?? 0) && remaining >= 0;
  return <details className="mt-3 rounded-md border border-blue-200 bg-white p-3 text-slate-900">
    <summary className="cursor-pointer font-bold text-blue-900">사업비 › 부대비용 사용 신청 · {money(amount)}</summary>
    <p className="mt-2">2026. 4. 18. 정기총회 · 부대비용 {money(ceiling)}</p>
    <p>ERP 승인 {money(approved)} · 작성·승인 대기 {money(pending)}</p>
    <details className="mt-2">
      <summary className="cursor-pointer underline">부족액 산정에 포함된 선출금 초안 {documents.length}건</summary>
      <ul className="max-h-40 overflow-auto">{documents.map(doc => <li key={doc.id}>
        <Link className="underline" href={expenseResolutionHref({ resolutionId: doc.id })} target="_blank" rel="noopener noreferrer">{doc.number}</Link> · {money(doc.amount)}
      </li>)}</ul>
    </details>
    <form className="mt-3 grid gap-2" onSubmit={event => {
      event.preventDefault();
      if (!valid || busy) return;
      const form = new FormData(event.currentTarget);
      onCreate({ budgetId, month, amount, sourceId: "INCIDENTAL", reason: String(form.get("reason")),
        authority: String(form.get("authority")), incidental: { external: Number(value), documents } });
    }}>
      <label className="grid gap-1">기존 배정·사용액 합계(원)
        <input className="min-w-0 rounded-md border p-2" type="number" min={external ?? 0} max={ceiling} step="1"
          placeholder="장부 확인 후 입력" value={value} onChange={e => setValue(e.target.value)} required disabled={busy} />
      </label>
      <p className="text-xs leading-5">부대비용에서 이미 배정한 조합운영비와 기타 사용액을 중복 없이 입력하세요. 위 ERP 승인·대기액과 미확정 예상액은 제외합니다.
        {external !== null && <> 기존 확인액은 {money(external)}입니다.</>}</p>
      {value !== "" && <p role="status" className={valid ? "font-bold text-blue-900" : "font-bold text-red-800"}>
        {valid ? `신청 후 예상 잔액 ${money(remaining)}` : remaining < 0 ? "부대비용 가용액이 부족합니다." : "기존 확인액 이상의 원 단위 금액을 입력하세요."}
      </p>}
      <label className="grid gap-1">사용 사유<input className="min-w-0 rounded-md border p-2" name="reason" defaultValue={`2026년 ${budgetName} 기지급분 연간 예산 부족`} required pattern=".*\S.*" maxLength={500} disabled={busy} /></label>
      <label className="grid gap-1">부대비용 사용 근거<input className="min-w-0 rounded-md border p-2" name="authority" placeholder="해당 지출에 사용을 허용한 의결·규약 조항" required pattern=".*\S.*" maxLength={500} disabled={busy} /></label>
      <p className="text-xs">초안 저장 시 부족분만 예약합니다. 승인 후 {budgetName} 한도에 반영되며 결의서는 별도로 상신합니다.</p>
      <button className="justify-self-start rounded-md bg-blue-900 px-3 py-2 font-semibold text-white disabled:opacity-50" type="submit" disabled={busy || !valid}>부대비용 사용 초안 저장</button>
    </form>
  </details>;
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
      {!onCreate ? <p className="mt-2">예산변경 초안 저장은 관리자 권한이 필요합니다.</p> : sources.length === 0 ? <p className="mt-2">전용 또는 예비비 사용이 가능한 운영비 항목이 없습니다.</p> :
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
      {onCreate && <IncidentalForm key={`${amount}:${shortage.incidental?.pending}:${shortage.incidental?.approved}`}
        shortage={shortage} busy={busy} onCreate={onCreate} />}
    </>}
  </li>;
}
