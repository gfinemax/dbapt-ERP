"use client";

import Link from "next/link";
import { BudgetReviewDraft, BudgetShortageForm } from "./bank-draft-shortage-form";
import { useEffect, useRef, useState, useTransition } from "react";
import { createBankDraftBudgetAdjustmentAction, prepareBankDraftSubmissionsAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";
import { submitBankDrafts } from "./submit-bank-drafts";
import { bankDraftPreparationSelection, bankDraftStates as states, type BankDraftPreparation, type BankDraftPreparationRow, type BankDraftPreparationSelection, type BankDraftSubmissionOutcome } from "./bank-draft-submission";
import { draftBudgetLabel } from "./bank-draft-submission";
import { expenseResolutionHref } from "./expense-entry";

export type { BankDraftPreparation, BankDraftPreparationRow } from "./bank-draft-submission";

type SubmissionProgress = {
  total: number;
  outcomes: (BankDraftSubmissionOutcome & { number: string })[];
};

function money(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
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
        if ("error" in created) return setError(created.error);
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
          const numbers = new Map(selection.map(row => [row.id, row.number]));
          let outcomes: SubmissionProgress["outcomes"] = [];
          await submitBankDrafts(range, result.date, selection, batch => {
            outcomes = [...outcomes, ...batch.map(outcome => ({ ...outcome, number: numbers.get(outcome.id) ?? outcome.id }))];
            setSubmission({ total: selection.length, outcomes });
          }, budgetExcluded);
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
    <p className="mt-2 text-sm">공식 예산에 이미 반영된 선출금 건은 예산이 부족해도 상신할 수 있습니다. 최종결재 전에 예산을 조정해 주세요.</p>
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
        rows={result?.rows.filter(row => (row.state === "BUDGET_SHORTAGE" || row.shortageSubmissionState) && row.budget?.id === shortage.budgetId) ?? []}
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
          <td>{row.date}</td><td>{states[row.state]}{row.shortageSubmissionState && " · 최종결재 전 예산 조정"}</td>
          <td>{row.budget?.projectFund ? draftBudgetLabel(row.budget) : row.budget ? <>{row.budget.name} · {row.budget.month.slice(0, 7)}<br />연간 예상 잔액 {money(row.budget.remaining)}</> : needsBudgetReview(row) ? <Link aria-label={`${row.number} 공식 예산 수정 (새 탭)`} className="font-semibold text-blue-700 underline" href={expenseResolutionHref({ resolutionId: row.id, mode: "edit" })} prefetch={false} rel="noopener noreferrer" target="_blank">예산 수정</Link> : null}</td>
        </tr>)}
      </tbody></table>
    </details> : null}
  </section>;
}

function needsBudgetReview(row: BankDraftPreparationRow) {
  return row.state === "BUDGET_REVIEW" || row.state === "CLASSIFICATION_REVIEW" || row.state === "ALLOCATION_REVIEW";
}
