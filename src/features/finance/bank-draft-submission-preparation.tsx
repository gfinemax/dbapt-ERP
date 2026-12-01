"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { createBankDraftBudgetAdjustmentAction, prepareBankDraftSubmissionsAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";
import { requestPreparedBankDraftApprovalsAction } from "@/app/finance/expense-resolutions/actions";
import { bankDraftPreparationSelection, bankDraftSubmissionChunkSize, type BankDraftBudget, type BankDraftBudgetShortage, type BankDraftPreparationSelection, type BankDraftSubmissionOutcome } from "./bank-draft-submission";
import { expenseResolutionHref } from "./expense-entry";

const states = {
  PREPARE: "상신 가능 · 자동 준비",
  READY: "상신 가능",
  BUDGET_REVIEW: "공식 예산·귀속월 확인 필요",
  CLASSIFICATION_REVIEW: "공식 예산 후보 여러 개",
  ALLOCATION_REVIEW: "계정 배분 확인 필요",
  BUDGET_SHORTAGE: "예산 조정 필요",
  BUDGET_EXCLUDED: "이번 반영에서 제외",
  MONTH_REVIEW: "귀속월 마감 확인 필요",
  EVIDENCE_REVIEW: "증빙 정책 확인 필요",
  GOVERNANCE_REVIEW: "승인된 기안 연결 확인 필요",
  BANK_REVIEW: "통장 출금 원본 확인 필요",
  ACCOUNT_REVIEW: "기존 결재자 계정 확인 필요",
  RECORD_REVIEW: "기존 결재·지급 이력 확인 필요",
} as const;

export type BankDraftPreparationRow = {
  id: string;
  number: string;
  date: string;
  subject: string | null;
  state: keyof typeof states;
  version: number;
  updatedAt: string;
  budget?: BankDraftBudget | null;
  reviewDetail?: {
    amount: number;
    accountTitle: string;
    detailName: string;
    vendor?: string | null;
    reason?: string | null;
    bankDescription?: string | null;
    canExclude: boolean;
    evidenceCount: number;
  } | null;
};

export type BankDraftPreparation = { date: string; rows: BankDraftPreparationRow[]; prepared: number; shortages?: BankDraftBudgetShortage[] };

type SubmissionProgress = {
  total: number;
  outcomes: (BankDraftSubmissionOutcome & { number: string })[];
};

function money(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}

const reflectedState = { USED: "집행", RESERVED: "예약", PENDING: "반영 대기" };

function BudgetReviewDraft({ row, busy, onToggle }: {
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
    {isExcluded && row.budget && typeof row.budget.remaining === "number" ? <p className="mt-1 text-slate-700">제외 후 월 예상 잔액 {money(row.budget.remaining)}</p> : null}
  </li>;
}

function BudgetShortageForm({ shortage, rows, busy, onToggle, onCreate }: {
  shortage: BankDraftBudgetShortage;
  rows: BankDraftPreparationRow[];
  busy: boolean;
  onToggle: (id: string, exclude: boolean) => void;
  onCreate: (input: { budgetId: string; month: string; sourceId: string; amount: number; reason: string; authority: string }) => void;
}) {
  const { budgetId, budgetName, month, amount, sources, adjustmentStatus, adjustmentNumber } = shortage;
  const active = adjustmentStatus === "DRAFT" || adjustmentStatus === "SUBMITTED";
  return <li className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm">
    <p className="font-semibold">{budgetName} · {month.slice(0, 7)} · 부족 {money(amount)}</p>
    <p className="mt-1">대상 {shortage.draftCount}건 · 월 한도 {money(shortage.monthlyLimit)} · 반영액 {money(shortage.monthlyLoad)} · 연결 예정 {money(shortage.additional)}</p>
    <p>월 부족 {money(shortage.monthlyShortage)} · 연간 부족 {money(shortage.annualShortage)}
      {shortage.monthlyShortage > 0 && shortage.annualShortage === 0 ? " · 월 한도만 부족" : ""}</p>
    {rows.some(row => row.reviewDetail?.canExclude) ? <div className="mt-3">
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
      {sources.length === 0 ? <p className="mt-2">월·연 가용액이 충분한 차감 예산이 없어. 예산변경에서 확인해줘.</p> :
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
                {sources.map(source => <option key={source.id} value={source.id}>{source.name} · {source.type === "RESERVE_USE" ? "예비비 사용" : "타 예산 전용"} · 월 {money(source.monthlyAvailable)} / 연 {money(source.annualAvailable)}</option>)}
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

type ReviewRange = { from: string; through: string };

function getPreparation(range: ReviewRange, excludedDraftIds: string[], expected?: BankDraftPreparationSelection[]) {
  if (excludedDraftIds.length) return prepareBankDraftSubmissionsAction(range, expected, undefined, excludedDraftIds);
  return expected ? prepareBankDraftSubmissionsAction(range, expected) : prepareBankDraftSubmissionsAction(range);
}

export function BankDraftSubmissionPreparation({ initialRange, initialResult }: { initialRange: { from: string; through: string }; initialResult?: BankDraftPreparation }) {
  const [range, setRange] = useState(initialRange);
  const [result, setResult] = useState(initialResult);
  const [submission, setSubmission] = useState<SubmissionProgress>();
  const [submitting, setSubmitting] = useState(false);
  const [budgetOnly, setBudgetOnly] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [budgetExcluded, setBudgetExcluded] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const running = useRef(false);
  const eligible = result?.rows.filter(row => row.state === "PREPARE") ?? [];
  const ready = result?.rows.filter(row => row.state === "READY") ?? [];
  const approvalTargets = result?.rows.filter(row => row.state === "PREPARE" || row.state === "READY") ?? [];
  const selected = approvalTargets.filter(row => !excluded.includes(row.id));
  const budgetReview = result?.rows.filter(needsBudgetReview) ?? [];
  const excludedRows = result?.rows.filter(row => row.state === "BUDGET_EXCLUDED") ?? [];
  const remaining = (result?.rows.length ?? 0) - approvalTargets.length - excludedRows.length;
  const showingBudgetOnly = budgetOnly && budgetReview.length > 0;
  const visibleRows = showingBudgetOnly ? budgetReview : result?.rows ?? [];
  const unsubmitted = submission?.outcomes.filter(outcome => !outcome.submitted) ?? [];
  const shortages = result?.shortages ?? [];
  const followingAdjustment = shortages.some(item => item.adjustmentStatus === "DRAFT" || item.adjustmentStatus === "SUBMITTED");

  useEffect(() => {
    if (!followingAdjustment) return;
    let current = true;
    function refresh() {
      if (running.current || document.visibilityState !== "visible") return;
      running.current = true;
      start(async () => {
        try {
          const refreshed = await getPreparation(range, budgetExcluded);
          if (current) setResult(refreshed);
        } catch {
          // Keep the last confirmed preview. The explicit refresh can report the error.
        } finally {
          running.current = false;
        }
      });
    }
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => {
      current = false;
      window.removeEventListener("focus", refresh);
      window.clearInterval(interval);
    };
  }, [followingAdjustment, range, budgetExcluded]);

  function changeRange(name: "from" | "through", value: string) {
    setRange(current => ({ ...current, [name]: value }));
    setResult(undefined);
    setSubmission(undefined);
    setBudgetOnly(false);
    setError("");
    setNotice("");
    setExcluded([]);
    setBudgetExcluded([]);
  }

  function toggleBudgetDraft(id: string, exclude: boolean) {
    if (running.current) return;
    const next = exclude ? [...budgetExcluded, id] : budgetExcluded.filter(item => item !== id);
    running.current = true;
    setError("");
    setNotice("");
    start(async () => {
      try {
        const refreshed = await getPreparation(range, next);
        setBudgetExcluded(next);
        setResult(refreshed);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "예산 반영 예정액을 다시 확인하지 못했어.");
      } finally {
        running.current = false;
      }
    });
  }

  function createAdjustment(input: Parameters<typeof createBankDraftBudgetAdjustmentAction>[1]) {
    if (running.current) return;
    running.current = true;
    setError("");
    setNotice("");
    start(async () => {
      try {
        const created = budgetExcluded.length
          ? await createBankDraftBudgetAdjustmentAction(range, input, budgetExcluded)
          : await createBankDraftBudgetAdjustmentAction(range, input);
        setNotice(`${created.adjustmentNo} 초안을 저장했어. 결재 설정에서 승인 요청할 수 있어.`);
        setResult(await getPreparation(range, budgetExcluded));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "예산변경 초안을 확인하지 못했어.");
      } finally {
        running.current = false;
      }
    });
  }

  function run(command: "preview" | "prepare" | "submit") {
    if (running.current || (command !== "preview" && !result)) return;
    const selection = command === "prepare" ? selected.filter(row => row.state === "PREPARE") : selected;
    if (command !== "preview" && selection.length === 0) return;
    const expected = result ? selection.filter(row => row.state === "PREPARE").map(row => bankDraftPreparationSelection(row, result.date)) : [];
    running.current = true;
    setError("");
    if (command === "submit") {
      setSubmitting(true);
      setSubmission({ total: selection.length, outcomes: [] });
    }
    start(async () => {
      try {
        if (command === "submit" && result) {
          const prepared = expected.length > 0 ? await getPreparation(range, budgetExcluded, expected) : result;
          const readyById = new Map(prepared.rows.filter(row => row.state === "READY").map(row => [row.id, row]));
          const requests = selection.map(row => {
            if (row.state === "READY") return bankDraftPreparationSelection(row, result.date);
            const updated = readyById.get(row.id);
            if (!updated) throw new Error("결재선 준비 결과를 다시 확인해줘.");
            return bankDraftPreparationSelection(updated, prepared.date);
          });
          const numbers = new Map(selection.map(row => [row.id, row.number]));
          let outcomes: SubmissionProgress["outcomes"] = [];
          for (let offset = 0; offset < requests.length; offset += bankDraftSubmissionChunkSize) {
            const chunk = requests.slice(offset, offset + bankDraftSubmissionChunkSize);
            const batch = budgetExcluded.length
              ? await requestPreparedBankDraftApprovalsAction(range, chunk, budgetExcluded)
              : await requestPreparedBankDraftApprovalsAction(range, chunk);
            outcomes = [...outcomes, ...batch.map(outcome => ({ ...outcome, number: numbers.get(outcome.id) ?? outcome.id }))];
            setSubmission({ total: requests.length, outcomes });
          }
        }
        setResult(await getPreparation(range, budgetExcluded, command === "prepare" ? expected : undefined));
      } catch (cause) {
        setResult(undefined);
        setError(command === "submit"
          ? "일괄 승인요청 결과를 모두 확인하지 못했어. 준비 대상을 다시 조회해서 남은 문서를 확인해줘."
          : cause instanceof Error ? cause.message : "상신 준비 대상을 다시 조회해줘.");
      } finally {
        if (command === "submit") setSubmitting(false);
        running.current = false;
      }
    });
  }

  return <section aria-labelledby="bank-draft-preparation-title" className="mb-6 rounded-2xl border bg-white p-5">
    <h2 id="bank-draft-preparation-title" className="text-lg font-bold">통장 선출금 초안 상신 준비</h2>
    <p className="mt-2 text-sm">공식 예산과 결재선을 준비하고, 예산이 부족하면 같은 항목·귀속월의 조정안을 만들 수 있어.</p>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); run("preview"); }}>
      <label className="grid gap-1 text-sm">실제 지출일 시작<input className="rounded-lg border p-2" type="date" required value={range.from} disabled={pending} onChange={event => changeRange("from", event.target.value)} /></label>
      <label className="grid gap-1 text-sm">실제 지출일 종료<input className="rounded-lg border p-2" type="date" required value={range.through} disabled={pending} onChange={event => changeRange("through", event.target.value)} /></label>
      <button className="rounded-lg border px-4 py-2 font-semibold" disabled={pending} type="submit">준비 대상 확인</button>
    </form>
    {result ? <div className="mt-4 space-y-3">
      <p role="status" className="text-sm">상신 기준일 {result.date} · 전체 {result.rows.length}건 · 정리 가능 {eligible.length}건 · 준비 완료 {ready.length}건 · 확인 필요 {remaining}건{excludedRows.length ? ` · 반영 제외 ${excludedRows.length}건` : ""}{result.prepared > 0 ? ` · 이번에 ${result.prepared}건 정리` : ""}</p>
      <div className="flex flex-wrap gap-2">
        {approvalTargets.length > 0 ? <button className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white" disabled={pending || submitting || selected.length === 0} onClick={() => run("submit")} type="button">{submitting ? "일괄 승인요청 처리 중…" : `${selected.length}건 일괄 승인요청`}</button> : null}
        {eligible.length > 0 ? <button className="rounded-lg border px-4 py-2 font-semibold" disabled={pending || !selected.some(row => row.state === "PREPARE")} onClick={() => run("prepare")} type="button">선택 건 일괄 준비</button> : null}
      </div>
    </div> : null}
    {submission ? <div role="status" className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-slate-900">
      <p className="font-semibold">{submitting ? "일괄 승인요청 처리 중" : "일괄 승인요청 결과"} · {submission.outcomes.length}/{submission.total}건 확인</p>
      <p>상신 완료 {submission.outcomes.length - unsubmitted.length}건 · 미처리 {unsubmitted.length}건</p>
      {submitting ? <p>처리가 끝날 때까지 이 화면을 열어둬.</p> : null}
    </div> : null}
    {unsubmitted.length > 0 ? <details className="mt-3 rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">미처리 문서 {unsubmitted.length}건</summary>
      <ul className="mt-2 space-y-1 text-sm">
        {unsubmitted.map(outcome => <li key={outcome.id}><Link className="font-semibold underline" href={`/finance/expense-resolutions?resolutionId=${encodeURIComponent(outcome.id)}`}>{outcome.number}</Link> · {outcome.message}</li>)}
      </ul>
    </details> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
    {notice ? <p role="status" className="mt-3 text-sm text-blue-900">{notice}</p> : null}
    {shortages.length > 0 ? <section className="mt-4" aria-labelledby="bank-draft-budget-shortages">
      <h3 id="bank-draft-budget-shortages" className="font-bold">예산 조정 필요</h3>
      <ul className="mt-2 grid gap-2">{shortages.map(shortage => <BudgetShortageForm key={`${shortage.budgetId}:${shortage.month}`} shortage={shortage}
        rows={result?.rows.filter(row => row.state === "BUDGET_SHORTAGE" && row.budget?.id === shortage.budgetId && row.budget.month === shortage.month) ?? []}
        busy={pending} onToggle={toggleBudgetDraft} onCreate={createAdjustment} />)}</ul>
    </section> : null}
    {excludedRows.length > 0 ? <section className="mt-4" aria-labelledby="bank-draft-budget-excluded">
      <h3 id="bank-draft-budget-excluded" className="font-bold">이번 반영에서 제외한 결의서</h3>
      <p className="mt-1 text-sm">현재 화면의 조회와 상신 대상에 적용돼. 실제 계정과목을 바꾸려면 결의서를 열어 확인해줘.</p>
      <ul className="mt-2 grid gap-2 text-sm">{excludedRows.map(row => <BudgetReviewDraft key={row.id} row={row} busy={pending} onToggle={toggleBudgetDraft} />)}</ul>
    </section> : null}
    {ready.length > 0 && !pending ? <Link href="/finance/expense-resolutions?scope=mine" className="mt-3 block text-sm font-semibold text-blue-700">내 작성문서 열기</Link> : null}
    {result && result.rows.length > 0 ? <details className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer font-semibold">문서별 준비 상태</summary>
      {budgetReview.length > 0 ? <fieldset className="mt-3 flex flex-wrap gap-2">
        <legend className="sr-only">준비 상태 필터</legend>
        <button aria-pressed={!showingBudgetOnly} className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-slate-100" onClick={() => setBudgetOnly(false)} type="button">전체 {result.rows.length}건</button>
        <button aria-pressed={showingBudgetOnly} className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-slate-100" onClick={() => setBudgetOnly(true)} type="button">공식 예산 확인 필요 {budgetReview.length}건</button>
        {showingBudgetOnly ? <p className="self-center text-sm">공식 예산과 귀속월을 저장한 뒤 이 화면에서 준비 대상을 다시 확인해줘.</p> : null}
      </fieldset> : null}
      <table className="mt-3 w-full text-left text-sm"><thead><tr><th>문서</th><th>실제 지출일</th><th>준비 상태</th><th>공식 예산</th></tr></thead><tbody>
        {visibleRows.map(row => <tr className="border-t" key={row.id}>
          <td className="p-2">
            {row.state === "PREPARE" || row.state === "READY" ? <input type="checkbox" className="mr-2" aria-label={`${row.number} 상신 대상 선택`} disabled={pending} checked={!excluded.includes(row.id)} onChange={event => setExcluded(previous => event.target.checked ? previous.filter(id => id !== row.id) : [...previous, row.id])} /> : null}
            <Link className="underline" href={expenseResolutionHref({ resolutionId: row.id })}>{row.number} {row.subject}</Link>
          </td>
          <td>{row.date}</td><td>{states[row.state]}</td>
          <td>{row.budget ? <>{row.budget.name} · {row.budget.month.slice(0, 7)}<br />예상 잔액 {money(row.budget.remaining)}</> : needsBudgetReview(row) ? <Link aria-label={`${row.number} 공식 예산 수정 (새 탭)`} className="font-semibold text-blue-700 underline" href={expenseResolutionHref({ resolutionId: row.id, mode: "edit" })} prefetch={false} rel="noopener noreferrer" target="_blank">예산 수정</Link> : null}</td>
        </tr>)}
      </tbody></table>
    </details> : null}
  </section>;
}

function needsBudgetReview(row: BankDraftPreparationRow) {
  return row.state === "BUDGET_REVIEW" || row.state === "CLASSIFICATION_REVIEW" || row.state === "ALLOCATION_REVIEW";
}
