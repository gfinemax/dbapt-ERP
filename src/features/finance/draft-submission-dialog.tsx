"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { previewActionableDrafts, type DraftPreview, type DraftPreviewRequest } from "@/app/finance/expense-resolutions/draft-preview";
import { bankDraftStates, type BankDraftSubmissionOutcome } from "./bank-draft-submission";
import { expenseResolutionHref } from "./expense-entry";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { submitBankDrafts } from "./submit-bank-drafts";

export default function DraftSubmissionDialog({ request, onClose }: {
  request: DraftPreviewRequest;
  onClose: (submitted: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const loading = useRef<Promise<DraftPreview> | null>(null);
  const started = useRef(false);
  const [preview, setPreview] = useState<DraftPreview>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<BankDraftSubmissionOutcome[]>([]);
  const [phase, setPhase] = useState<"review" | "sending" | "done">("review");
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    let current = true;
    loading.current ??= previewActionableDrafts(request);
    loading.current.then(result => {
      if (current) setPreview(result);
    }).catch(() => {
      if (current) setError("상신 대상을 확인하지 못했습니다. 목록을 새로고침한 뒤 다시 확인해 주세요.");
    });
    return () => { current = false; element.close?.(); };
  }, [request]);

  const rows = preview?.groups.flatMap(group => group.rows) ?? [];
  const selected = rows.filter(row => !excluded.includes(row.id));
  const total = selected.reduce((sum, row) => sum + row.amount, 0);
  const results = new Map(outcomes.map(result => [result.id, result]));
  const succeeded = outcomes.filter(result => result.submitted).length;
  const reviewing = phase === "review";
  const sending = phase === "sending";

  async function submit() {
    if (started.current || !preview || !selected.length) return;
    started.current = true;
    setPhase("sending");
    try {
      for (const group of preview.groups) {
        const targets = group.rows.filter(row => !excluded.includes(row.id));
        if (!targets.length) continue;
        await submitBankDrafts(group.range, group.date, targets, batch => setOutcomes(current => [...current, ...batch]));
      }
    } catch {
      setError("일괄 상신이 중단되었습니다. 결과 미확인 문서는 목록에서 상태를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setPhase("done");
    }
  }

  return <dialog ref={dialog} aria-labelledby="draft-submit-title"
    onCancel={event => { event.preventDefault(); if (!sending) onClose(started.current); }}
    className="m-auto w-[min(42rem,94vw)] max-w-none rounded-2xl bg-white text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40">
    <div className="flex max-h-[88dvh] flex-col">
      <header className="border-b p-5">
        <h2 id="draft-submit-title" className="text-lg font-bold">{reviewing ? request.selectedIds ? "선택 상신 확인" : "전체 상신 확인" : sending ? "일괄 상신 중" : "일괄 상신 결과"}</h2>
        {reviewing && <p className="mt-1 text-slate-600">{request.selectedIds ? "현재 페이지에서 선택한 문서" : "검색·필터에 맞는 모든 페이지"} 중 본인이 작성한 통장 선출금 초안만 상신합니다.</p>}
        {preview && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold tabular-nums" role="status">
          {reviewing ? <>
            <span className="text-blue-900">상신 대상 {selected.length}건 · {formatExpenseResolutionAmount(total)}</span>
            <span className="text-slate-600">제외 {preview.skipped.length + excluded.length}건</span>
          </> : <>
            <span className="text-emerald-800">상신 완료 {succeeded}건</span>
            <span className="text-red-800">실패 {outcomes.length - succeeded}건</span>
            <span>{sending ? "진행" : "결과 확인"} {outcomes.length}/{selected.length}건</span>
          </>}
        </div>}
        {sending && <progress className="mt-3 w-full" aria-label="상신 진행률" value={outcomes.length} max={selected.length} />}
      </header>
      <div className="min-h-0 overflow-y-auto px-5 py-3">
        {!preview && !error && <p role="status">공식 예산과 결재선을 확인하고 있습니다…</p>}
        {error && <p role="alert" className="mb-2 text-red-800">{error}</p>}
        {preview && !rows.length && <p className="py-2">일괄 상신할 수 있는 문서가 없습니다.</p>}
        {preview && preview.skipped.length > 0 && <details open={!rows.length} className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
          <summary className="cursor-pointer font-semibold">제외 사유 {preview.skipped.length}건</summary>
          <ul className="divide-y divide-amber-200">{preview.skipped.map(row => <li key={row.id} className="py-2">
            <a href={expenseResolutionHref({ resolutionId: row.id })} className="underline" target="_blank" rel="noopener noreferrer">{row.number} {row.subject}</a>
            <p className="text-xs">{row.reason}</p>
          </li>)}</ul>
        </details>}
        <ul className="divide-y">{(reviewing ? rows : selected).map(row => {
          const result = results.get(row.id);
          const label = reviewing ? bankDraftStates[row.state] : result?.submitted ? "상신 완료"
            : result ? result.message : sending ? "처리 대기" : "결과 미확인";
          return <li key={row.id} className="flex items-start gap-3 py-3">
            {reviewing && <input type="checkbox" className="mt-1 size-4 shrink-0" aria-label={`${row.number} 상신 포함`}
              checked={!excluded.includes(row.id)} onChange={() => setExcluded(current => current.includes(row.id)
                ? current.filter(id => id !== row.id) : [...current, row.id])} />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <a href={expenseResolutionHref({ resolutionId: row.id })} target="_blank" rel="noopener noreferrer" className="break-all hover:underline">{row.subject || row.number}</a>
                <span className="tabular-nums">{formatExpenseResolutionAmount(row.amount)}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{row.number} · {row.date}{row.budget && ` · ${row.budget.name} (${row.budget.month.slice(0, 7)})`}</p>
              <p className={`mt-1 text-xs font-semibold ${result?.submitted || reviewing ? "text-emerald-800" : sending && !result ? "text-slate-500" : "text-red-800"}`}>{label}</p>
            </div>
          </li>;
        })}</ul>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t p-4">
        {sending ? <p role="status">처리가 끝날 때까지 화면을 열어 두세요.</p> : <>
          {reviewing && selected.some(row => row.state === "PREPARE") && <p className="mr-auto text-xs text-slate-600">실행 시 공식 예산과 결재선을 자동으로 준비합니다.</p>}
          <Button type="button" variant="outline" onClick={() => onClose(started.current)}>{reviewing ? "취소" : "목록으로"}</Button>
          {reviewing && rows.length > 0 && <Button type="button" disabled={!selected.length} onClick={submit}>{selected.length}건 상신 실행</Button>}
        </>}
      </footer>
    </div>
  </dialog>;
}
