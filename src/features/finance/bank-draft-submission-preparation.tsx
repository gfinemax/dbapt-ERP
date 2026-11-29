"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { prepareBankDraftSubmissionsAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";
import { requestPreparedBankDraftApprovalsAction } from "@/app/finance/expense-resolutions/actions";
import { bankDraftSubmissionChunkSize, type BankDraftSubmissionOutcome, type BankDraftPreparationSelection } from "./bank-draft-submission";

const states = {
  PREPARE: "정리 가능",
  READY: "결재선 준비 완료",
  BUDGET_REVIEW: "공식 예산·귀속월 확인 필요",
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
};

export type BankDraftPreparation = { date: string; rows: BankDraftPreparationRow[]; prepared: number };

type SubmissionProgress = {
  total: number;
  outcomes: (BankDraftSubmissionOutcome & { number: string })[];
};

export function BankDraftSubmissionPreparation({ initialRange }: { initialRange: { from: string; through: string } }) {
  const [range, setRange] = useState(initialRange);
  const [result, setResult] = useState<BankDraftPreparation>();
  const [submission, setSubmission] = useState<SubmissionProgress>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const running = useRef(false);
  const eligible = result?.rows.filter(row => row.state === "PREPARE") ?? [];
  const ready = result?.rows.filter(row => row.state === "READY") ?? [];
  const remaining = (result?.rows.length ?? 0) - eligible.length - ready.length;
  const unsubmitted = submission?.outcomes.filter(outcome => !outcome.submitted) ?? [];

  function changeRange(name: "from" | "through", value: string) {
    setRange(current => ({ ...current, [name]: value }));
    setResult(undefined);
    setSubmission(undefined);
    setError("");
  }

  function run(command: "preview" | "prepare" | "submit") {
    if (running.current || (command !== "preview" && !result)) return;
    const selection = command === "prepare" ? eligible : ready;
    const expected: BankDraftPreparationSelection[] = result && command !== "preview"
      ? selection.map(({ id, version, updatedAt }) => ({ id, version, updatedAt, referenceDate: result.date }))
      : [];
    if (command !== "preview" && expected.length === 0) return;
    running.current = true;
    setError("");
    if (command === "submit") {
      setSubmitting(true);
      setSubmission({ total: expected.length, outcomes: [] });
    }
    start(async () => {
      try {
        if (command === "submit") {
          const numbers = new Map(selection.map(row => [row.id, row.number]));
          let outcomes: SubmissionProgress["outcomes"] = [];
          for (let offset = 0; offset < expected.length; offset += bankDraftSubmissionChunkSize) {
            const batch = await requestPreparedBankDraftApprovalsAction(range, expected.slice(offset, offset + bankDraftSubmissionChunkSize));
            outcomes = [...outcomes, ...batch.map(outcome => ({ ...outcome, number: numbers.get(outcome.id) ?? outcome.id }))];
            setSubmission({ total: expected.length, outcomes });
          }
        }
        setResult(await prepareBankDraftSubmissionsAction(range, command === "prepare" ? expected : undefined));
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
    <p className="mt-2 text-sm">오학동 작성분을 장현제 회계검토 → 안동연 최종결재에 연결해. 준비 완료된 문서는 일괄 승인요청할 수 있어.</p>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); run("preview"); }}>
      <label className="grid gap-1 text-sm">실제 지출일 시작<input className="rounded-lg border p-2" type="date" required value={range.from} disabled={pending} onChange={event => changeRange("from", event.target.value)} /></label>
      <label className="grid gap-1 text-sm">실제 지출일 종료<input className="rounded-lg border p-2" type="date" required value={range.through} disabled={pending} onChange={event => changeRange("through", event.target.value)} /></label>
      <button className="rounded-lg border px-4 py-2 font-semibold" disabled={pending} type="submit">준비 대상 확인</button>
    </form>
    {result ? <div className="mt-4 space-y-3">
      <p role="status" className="text-sm">상신 기준일 {result.date} · 전체 {result.rows.length}건 · 정리 가능 {eligible.length}건 · 준비 완료 {ready.length}건 · 확인 필요 {remaining}건{result.prepared > 0 ? ` · 이번에 ${result.prepared}건 정리` : ""}</p>
      <div className="flex flex-wrap gap-2">
        {eligible.length > 0 ? <button className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white" disabled={pending} onClick={() => run("prepare")} type="button">{eligible.length}건 결재선 적용</button> : null}
        {ready.length > 0 ? <button className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white" disabled={pending || submitting} onClick={() => run("submit")} type="button">{submitting ? "일괄 승인요청 처리 중…" : `${ready.length}건 일괄 승인요청`}</button> : null}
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
    {ready.length > 0 && !pending ? <Link href="/finance/expense-resolutions?scope=mine" className="mt-3 block text-sm font-semibold text-blue-700">내 작성문서 열기</Link> : null}
    {result && result.rows.length > 0 ? <details className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer font-semibold">문서별 준비 상태</summary>
      <table className="mt-3 w-full text-left text-sm"><thead><tr><th>문서</th><th>실제 지출일</th><th>준비 상태</th></tr></thead><tbody>
        {result.rows.map(row => <tr className="border-t" key={row.id}><td className="p-2"><Link className="underline" href={`/finance/expense-resolutions?resolutionId=${encodeURIComponent(row.id)}`}>{row.number} {row.subject}</Link></td><td>{row.date}</td><td>{states[row.state]}</td></tr>)}
      </tbody></table>
    </details> : null}
  </section>;
}
