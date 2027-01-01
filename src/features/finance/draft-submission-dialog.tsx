"use client";

import { HelpTrigger } from "@/app/help/trigger";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { createBankDraftBudgetAdjustmentAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";
import { DraftVendorForm } from "./draft-vendor-form";
import type { VendorSelection } from "./vendor-classification";
import { classifyVendorDrafts } from "@/app/finance/expense-resolutions/vendor-actions";
import { DraftReviewPanel } from "./draft-review-panel";
import { DraftSupplementForm, type SupplementRequest } from "./draft-supplement-form";
import type { AdjustmentInput } from "./bank-draft-shortage-form";
import { prepareActionableDrafts, previewActionableDrafts, supplementActionableDrafts, type DraftGroup, type DraftPreview, type DraftPreviewRequest } from "@/app/finance/expense-resolutions/draft-preview";
import { draftBudgetLabel, bankDraftStates, type BankDraftSubmissionOutcome } from "./bank-draft-submission";
import { expenseResolutionHref } from "./expense-entry";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { submitBankDrafts } from "./submit-bank-drafts";

export default function DraftSubmissionDialog({ request, onClose, onPending }: {
  onPending?: (ids: string[]) => void;
  request: DraftPreviewRequest;
  onClose: (submitted: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const loading = useRef<Promise<DraftPreview> | null>(null);
  const started = useRef(false);
  const [preview, setPreview] = useState<DraftPreview>();
  const [deferred, setDeferred] = useState<string[]>(request.deferredIds ?? []);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<BankDraftSubmissionOutcome[]>([]);
  const [phase, setPhase] = useState<"review" | "sending" | "done">("review");
  const [changed, setChanged] = useState(false);
  const pendingReview = useRef(false);
  const [working, setWorking] = useState("");
  const [notice, setNotice] = useState("");
  const [issues, setIssues] = useState<{ id: string; number: string; reason: string }[]>([]);
  const [error, setError] = useState<ReactNode>();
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
  const recurring = new Map<string, typeof rows>();
  if (preview?.groupRecurring) for (const row of rows) {
    const account = row.reviewDetail?.accountTitle;
    if (!account || !row.date || !row.budget?.id) continue;
    const key = [row.date.slice(0, 7), account, draftBudgetLabel(row.budget)].join(" · ");
    const group = recurring.get(key) ?? [];
    group.push(row);
    recurring.set(key, group);
  }
  const total = selected.reduce((sum, row) => sum + row.amount, 0);
  const results = new Map(outcomes.map(result => [result.id, result]));
  const succeeded = outcomes.filter(result => result.submitted).length;
  const needsAdjustment = selected.filter(row => row.shortageSubmissionState && (phase !== "done" || results.get(row.id)?.submitted));
  const reviewing = phase === "review";
  const sending = phase === "sending";

  const repairs = preview?.groups.flatMap(group => group.repairs).filter(row => !excluded.includes(row.plan.id)) ?? [];
  const routeCount = repairs.filter(row => row.plan.repairRoute).length;
  const choiceCount = repairs.filter(row => row.plan.choice).length;
  const cleanupCount = repairs.length;
  // Never apply the payroll explanation to a regular withdrawal in the same year.
  const supplements = preview?.groups.flatMap(group => group.supplements?.length
    ? [true, false].map(salary => ({ ...group, supplements: group.supplements.filter(row => !!row.salary === salary) }))
      .filter(batch => batch.supplements.length)
    : []) ?? [];
  const vendorCount = preview?.groups.reduce((sum, g) => sum + (g.classification?.drafts.length ?? 0), 0) ?? 0;
  const supplementCount = supplements.reduce((sum, group) => sum + group.supplements.length, 0);
  const blocked = (preview?.skipped.filter(row => !deferred.includes(row.id)).length ?? 0) + supplementCount + vendorCount + repairs.length;
  const omitted = (preview?.scopeIds.length ?? 0) - selected.length - blocked;

  function toggle(id: string) {
    setExcluded(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }

  async function review(command: "prepare" | "refresh" | SupplementRequest | { group: DraftGroup; classify: VendorSelection[] } | { defer: string[] } | { group: DraftGroup; input: AdjustmentInput }) {
    if (!preview || pendingReview.current || started.current) return;
    pendingReview.current = true;
    setWorking(command === "prepare" ? "결재선과 예산을 정리하고 다시 검증하고 있습니다…" :
      command === "refresh" ? "다시 검증하고 있습니다…" : "defer" in command ? "연간 잔액을 다시 계산하고 있습니다…" : "classify" in command ? "거래처별 분류를 저장하고 있습니다…" : "fields" in command ? "필수 항목을 저장하고 있습니다…" : "예산변경 초안을 저장하고 있습니다…");
    setError("");
    setNotice("");
    let savedCount = 0;
    let classified = 0;
    try {
      let nextDeferred = deferred;
      let message = "상신 대상을 다시 검증했습니다.";
      if (command === "prepare") {
        let cleaned = 0;
        let prepared = 0;
        for (const group of preview.groups) {
          const plans = group.repairs.map(row => row.plan).filter(plan => !excluded.includes(plan.id));
          if (!plans.length) continue;
          setChanged(true);
          const result = await prepareActionableDrafts(group.range, plans, [], group.outside);
          cleaned += result.cleaned;
          prepared += result.prepared;
        }
        message = `초안 정리 ${cleaned}건 · 상신 준비 완료 ${prepared}건. 아직 상신되지 않았습니다.`;
      } else if (command !== "refresh" && "defer" in command) {
        nextDeferred = command.defer;
      } else if (command !== "refresh" && "classify" in command) {
        const { group, classify } = command;
        const saved = await classifyVendorDrafts(group.range, classify, group.outside);
        if ("error" in saved) return setError(saved.error);
        classified = saved.count;
        if (classified) setChanged(true);
        const numbers = new Map(group.classification?.drafts.map(row => [row.id, row.number]));
        const rejected = (saved.issues ?? []).map(item => ({ ...item, number: numbers.get(item.id) || item.id }));
        setIssues(rejected);
        if (rejected.length) setExcluded(current => [...new Set([...current, ...rejected.map(row => row.id)])]);
        message = `거래처 분류 ${classified}건 저장 · 예산 재검증 완료`
          + (saved.skippedRules ? ` · 공통 규칙 ${saved.skippedRules}건은 변경하지 않았습니다.` : "");
      } else if (command !== "refresh" && "fields" in command) {
        const { group, expected, fields } = command;
        const saved = await supplementActionableDrafts(group.range, expected, group.outside, fields);
        if (saved === "AUTH_REQUIRED") {
          setError(<>로그인이 필요해 보완 내용을 저장하지 못했습니다. <a className="font-bold underline" target="_blank"
            rel="noopener noreferrer" href="/finance/expense-resolutions">새 탭에서 다시 로그인</a>한 후 이 창에서 보완 저장을 다시 눌러 주세요.</>);
          return;
        }
        if (typeof saved === "object") return setError(saved.error);
        savedCount = saved;
        setChanged(true);
        message = `필수 항목 ${saved}건 저장 완료. 상신 대상과 금액을 확인해 주세요.`;
      } else if (command !== "refresh") {
        setChanged(true);
        const { group, input } = command;
        const saved = await createBankDraftBudgetAdjustmentAction(group.range, input, group.outside);
        if ("error" in saved) return setError(saved.error);
        onPending?.((group.budgetRows ?? []).filter(row => row.budget?.id === input.budgetId && (row.state === "BUDGET_SHORTAGE" || row.shortageSubmissionState)).map(row => row.id));
        message = `예산변경 초안 ${saved.adjustmentNo} 저장 완료. 예산변경 결재 후 다시 검증해 주세요.`;
      }
      // A budget link may remove the document from the original attention filter.
      // Keep exactly the IDs reviewed in this dialog, even if the queue has grown.
      const next = await previewActionableDrafts({
        search: { sort: request.search.sort, query: "", month: "" }, filters: {}, selectedIds: preview.scopeIds,
        ...(nextDeferred.length ? { deferredIds: nextDeferred } : {}),
      });
      if (command === "refresh") setIssues([]);
      setDeferred(nextDeferred);
      setPreview(next);
      setNotice(message);
    } catch {
      setError(classified
        ? `분류 ${classified}건을 저장했지만 예산을 다시 조회하지 못했습니다. 다시 검증을 눌러 주세요.`
        : savedCount
        ? `필수 항목 ${savedCount}건을 저장했지만 상신 대상을 다시 조회하지 못했습니다. 다시 검증을 눌러 주세요.`
        : "처리 결과를 확인하지 못했습니다. 일부 초안이 변경됐을 수 있습니다. 다시 검증한 뒤 진행해 주세요.");
    } finally {
      pendingReview.current = false;
      setWorking("");
    }
  }

  async function submit() {
    if (started.current || pendingReview.current || error || !preview || !selected.length) return;
    started.current = true;
    setNotice("");
    setPhase("sending");
    try {
      for (const group of preview.groups) {
        const targets = group.rows.filter(row => !excluded.includes(row.id));
        if (!targets.length) continue;
        await submitBankDrafts(group.range, group.date, targets, batch => setOutcomes(current => [...current, ...batch]), group.outside);
      }
    } catch {
      setError("일괄 상신이 중단되었습니다. 결과 미확인 문서는 목록에서 상태를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setPhase("done");
    }
  }

  return <dialog ref={dialog} aria-labelledby="draft-submit-title"
    onCancel={event => { event.preventDefault(); if (!sending && !pendingReview.current) onClose(started.current || changed); }}
    className="m-auto w-[min(42rem,94vw)] max-w-none rounded-2xl bg-white text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40">
    <div className="flex max-h-[88dvh] flex-col">
      <header className="border-b p-5">
        <h2 id="draft-submit-title" className="text-lg font-bold">{reviewing ? "상신 전 검토" : sending ? "일괄 상신 중" : "일괄 상신 결과"}</h2>
        {reviewing && <p className="mt-1 text-slate-600">선택한 초안의 분류·예산·증빙·결재선을 자동 검증합니다. 보완이 필요한 문서는 상신에서 제외됩니다.</p>}
        {preview && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold tabular-nums" role="status">
          {reviewing ? <>
            <span>검토 대상 {preview.scopeIds.length}건 · {formatExpenseResolutionAmount(preview.scopeAmount)}</span>
            <span className="text-emerald-800">상신 가능 {selected.length}건 · {formatExpenseResolutionAmount(total)}</span>
            {blocked > 0 && <span className="text-amber-800">보완 필요 {blocked}건</span>}
            {omitted > 0 && <span className="text-slate-600">제외 {omitted}건</span>}
          </> : <>
            <span className="text-emerald-800">상신 완료 {succeeded}건</span>
            <span className="text-red-800">실패 {outcomes.length - succeeded}건</span>
            <span>{sending ? "진행" : "결과 확인"} {outcomes.length}/{selected.length}건</span>
          </>}
        </div>}
        {needsAdjustment.length > 0 && <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <strong>예산 부족 · {needsAdjustment.length}건 · {formatExpenseResolutionAmount(needsAdjustment.reduce((sum, row) => sum + row.amount, 0))}</strong>
          <p>이미 출금되어 예산에 반영된 문서입니다. 최종결재 전에 예산을 조정해 주세요.{" "}
            <a href="/basic-info/approval#budget-adjustments" target="_blank" rel="noreferrer" className="font-bold underline">예산변경 열기</a></p>
        </div>}
        {reviewing && cleanupCount > 0 && <p className="mt-2 font-semibold text-blue-900">
          결재선 정리 {routeCount}건 · 예산 매칭 {choiceCount}건
        </p>}
        {preview && reviewing && request.resume && preview.scopeIds.length < request.selectedIds.length &&
          <p className="text-amber-800">처리할 일에서 빠진 {request.selectedIds.length - preview.scopeIds.length}건은 제외했습니다.</p>}
        {working && <p className="mt-2 text-blue-900" role="status">{working}</p>}
        {notice && <p className="mt-2 text-emerald-800" role="status">{notice}</p>}
        {sending && <progress className="mt-3 w-full" aria-label="상신 진행률" value={outcomes.length} max={selected.length} />}
      </header>
      <div className="min-h-0 overflow-y-auto px-5 py-3" inert={Boolean(working)}>
        {!preview && !error && <p role="status">공식 예산과 결재선을 확인하고 있습니다…</p>}
        {error && <p role="alert" className="mb-2 text-red-800">{error}</p>}
        {reviewing && (error || supplements.length>0 || (preview && !rows.length)) && <HelpTrigger context="blocked" label="상신 문제 해결"/>}
        {reviewing && issues.length > 0 && <section role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <strong>분류 보류 {issues.length}건 · 원본에서 확인해 주세요.</strong>
          <ul className="mt-1 max-h-40 overflow-auto">{issues.map(row => <li key={row.id}>
            <a className="font-semibold underline" target="_blank" rel="noopener noreferrer"
              href={expenseResolutionHref({ resolutionId: row.id })}>{row.number}</a> · {row.reason}
          </li>)}</ul>
        </section>}
        {reviewing && preview?.groups.map(group => group.classification && <DraftVendorForm
          key={group.classification.drafts.map(row => row.id + row.version).join(",") + issues.map(row => row.id).join(",")}
          blocked={issues}
          year={group.range.from.slice(0, 4)} classification={group.classification} onSave={classify => void review({ group, classify })} />)}
        {reviewing && supplements.map(group => <DraftSupplementForm key={group.supplements.map(row => row.updatedAt + row.id).join(",")}
          group={group} onSave={command => void review(command)} />)}
        {preview && reviewing && <DraftReviewPanel preview={preview} excluded={excluded} toggle={toggle}
          onDefer={(id, defer) => void review({ defer: defer ? [...deferred, id] : deferred.filter(value => value !== id) })}
          onAdjust={(group, input) => void review({ group, input })} />}
        {preview && !rows.length && !supplementCount && <p className="py-2">{cleanupCount ? "자동 정리 후 상신할 수 있는 문서를 다시 확인합니다." : "현재 바로 상신할 수 있는 문서가 없습니다."}</p>}
        {reviewing && rows.length > 0 && <h3 className="mt-3 font-bold">상신할 문서 확인</h3>}
        {reviewing && [...recurring].map(([key, items]) => {
          if (items.length < 2) return null;
          const ids = new Set(items.map(row => row.id));
          const all = items.every(row => !excluded.includes(row.id));
          return <label key={key} className="mt-2 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 font-semibold">
            <input type="checkbox" checked={all} onChange={() => setExcluded(current => all
              ? [...current, ...ids] : current.filter(id => !ids.has(id)))} />
            {key} · {items.length}건 · {formatExpenseResolutionAmount(items.reduce((sum, row) => sum + row.amount, 0))}
          </label>;
        })}
        <ul className="divide-y">{(reviewing ? rows : selected).map(row => {
          const result = results.get(row.id);
          const label = reviewing ? row.shortageSubmissionState ? "상신 가능 · 최종결재 전 예산 조정" : bankDraftStates[row.state] : result?.submitted ? "상신 완료"
            : result ? result.message : sending ? "처리 대기" : "결과 미확인";
          return <li key={row.id} className="flex items-start gap-3 py-3">
            {reviewing && <input type="checkbox" className="mt-1 size-4 shrink-0" aria-label={`${row.number} 상신 포함`}
              checked={!excluded.includes(row.id)} onChange={() => toggle(row.id)} />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <a href={expenseResolutionHref({ resolutionId: row.id })} target="_blank" rel="noopener noreferrer" className="break-all hover:underline">{row.subject || row.number}</a>
                <span className="tabular-nums">{formatExpenseResolutionAmount(row.amount)}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{row.number} · {row.date}{row.budget && ` · ${draftBudgetLabel(row.budget)} (${row.budget.month.slice(0, 7)})`}</p>
              <p className={`mt-1 text-xs font-semibold ${row.shortageSubmissionState && reviewing ? "text-amber-800" : result?.submitted || reviewing ? "text-emerald-800" : sending && !result ? "text-slate-500" : "text-red-800"}`}>{label}</p>
              {row.shortageSubmissionState && result?.submitted && <p className="text-amber-800">예산 조정 필요</p>}
              {result && !result.submitted && <a href={expenseResolutionHref({ resolutionId: row.id, mode: "edit" })}
                className="text-blue-800 underline" target="_blank" rel="noopener noreferrer">결의서 수정</a>}
            </div>
          </li>;
        })}</ul>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t p-4">
        {sending ? <p role="status">처리가 끝날 때까지 화면을 열어 두세요.</p> : <>
          {preview && reviewing && <Button type="button" variant="outline" className="mr-auto" disabled={Boolean(working)}
            onClick={() => void review("refresh")}>다시 검증</Button>}
          <Button type="button" variant="outline" disabled={Boolean(working)} onClick={() => onClose(started.current || changed)}>{reviewing ? changed ? "닫기" : "취소" : "목록으로"}</Button>
          {reviewing && cleanupCount > 0 && <Button type="button" variant="outline"
            disabled={Boolean(working || error)} onClick={() => void review("prepare")}>자동 정리 및 재검증 {cleanupCount}건</Button>}
          {reviewing && rows.length > 0 && <Button type="button" disabled={!selected.length || Boolean(working || error)} onClick={submit}>{selected.length}건 상신 실행</Button>}
        </>}
      </footer>
    </div>
  </dialog>;
}
