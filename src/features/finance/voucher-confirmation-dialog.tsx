"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { previewExpenseVouchers, type VoucherReview } from "@/app/finance/expense-resolutions/voucher-preview";
import type { DisbursementTransitionRequest, DisbursementTransitionResult } from "./expense-disbursement-workflow";
import { formatExpenseResolutionAmount as money } from "./expense-resolution-data";
import type { ExpenseResolutionListItem } from "./expense-resolution-list";
import type { ManagedExpenseResolution } from "./expense-resolution-types";

export default function VoucherConfirmationDialog({ rows, actor, transition, onClose }: {
  rows: (Pick<ExpenseResolutionListItem,"id" | "resolutionNo" | "expenseKind" | "resolutionType" | "totalPaymentAmount" | "subject"> & { voucherNo?: string | null; updatedAt?: string })[];
  actor: string;
  transition: (input: DisbursementTransitionRequest) => Promise<DisbursementTransitionResult>;
  onClose: (refresh: boolean, confirmed: ManagedExpenseResolution[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const loading = useRef<Promise<VoucherReview[]> | null>(null);
  const started = useRef(false);
  const openedEvidence = useRef(false);
  const [reviews, setReviews] = useState<VoucherReview[]>();
  const [error, setError] = useState(false);
  const [confirmed, setConfirmed] = useState<ManagedExpenseResolution[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"review" | "sending" | "done">("review");
  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    let active = true;
    loading.current ??= previewExpenseVouchers(rows.map(row => row.id));
    loading.current.then(data => { if (active) setReviews(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; element.close?.(); };
  }, [rows]);

  const items = rows.map(row => {
    const review = reviews?.find(item => item.id === row.id);
    const reason = !review || (row.updatedAt && review.updatedAt !== row.updatedAt) || review.voucherNo !== (row.voucherNo ?? "") || review.amount !== row.totalPaymentAmount
      ? "문서가 변경됐습니다. 목록을 새로고침해 주세요." : review.reason;
    return { row, review, reason };
  });
  const ready = items.filter(item => !item.reason && item.review);
  const total = ready.reduce((sum, item) => sum + item.row.totalPaymentAmount, 0);
  function close() {
    if (phase !== "sending") onClose(started.current || openedEvidence.current, confirmed);
  }
  async function confirm() {
    if (started.current || !ready.length) return;
    started.current = true;
    setPhase("sending");
    for (const { row, review } of ready) {
      if (!review) continue;
      try {
        const { amount, updatedAt, voucherNo } = review;
        const result = await transition({
          actorLabel: actor, resolutionId: row.id, command: "VOUCHER_CONFIRM", idempotencyKey: crypto.randomUUID(),
          expectedPaymentStatus: "지급완료", expectedVoucherStatus: "전표초안", expectedVoucherReview: { amount, updatedAt, voucherNo },
        });
        if (result.ok && result.data.id === row.id && result.data.voucherStatus === "전표확정") {
          setConfirmed(current => [...current, result.data]);
        } else {
          setErrors(current => ({ ...current, [row.id]: result.ok ? "전표 상태를 다시 확인해 주세요." : result.error }));
        }
      } catch {
        setErrors(current => ({ ...current, [row.id]: "처리 결과를 받지 못했습니다. 목록에서 확정 여부를 확인해 주세요." }));
      }
    }
    setPhase("done");
  }
  return <dialog ref={dialog} aria-labelledby="voucher-review-title" onCancel={event => { event.preventDefault(); close(); }}
    className="m-auto w-[min(40rem,94vw)] max-w-none rounded-2xl bg-white text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40">
    <div className="flex max-h-[88dvh] flex-col">
      <header className="border-b p-5">
        <h2 className="text-lg font-bold" id="voucher-review-title">{phase === "done" ? "전표 확정 결과" : "선택 전표 확정 검토"}</h2>
        <p className="mt-1 text-slate-600">결의서에 연결된 전표를 문서별로 확정합니다. 보완이 필요한 문서는 제외합니다.</p>
        <p role="status" className="mt-3 font-semibold text-teal-900">
          {phase !== "review" ? `확정 완료 ${confirmed.length}건 · 확인 필요 ${items.length - ready.length + Object.keys(errors).length}건`
            : reviews ? `확정 대상 ${ready.length}건 · ${money(total)} / 확인 필요 ${items.length - ready.length}건`
            : !error && "증빙과 전표 상태를 확인하는 중…"}
        </p>
      </header>
      {error && <p className="p-5 text-red-700" role="alert">전표를 검증하지 못했습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.</p>}
      {reviews && <ul className="divide-y overflow-y-auto px-5">
        {items.map(({ row, reason, review }) => {
          const issue = reason || errors[row.id];
          const done = confirmed.some(saved => saved.id === row.id);
          return <li key={row.id} className="py-3">
            <div className="flex justify-between gap-3 font-semibold"><span>{row.resolutionNo} · {row.subject}</span>
              <span className="shrink-0 tabular-nums">{money(row.totalPaymentAmount)}</span></div>
            <p className="text-xs text-slate-600">{row.voucherNo}{row.resolutionType === "BATCH" && " · 일괄결의 연결 전표 포함"}</p>
            <p className={issue ? "mt-1 text-amber-800" : "mt-1 text-teal-800"}>
              {issue || (done ? "확정 완료" : phase === "sending" ? "처리 중" : "확정 대상")}
              {review?.reason && row.expenseKind === "BANK_POST_APPROVAL" &&
                <a className="ml-2 font-semibold underline" target="_blank" rel="noreferrer"
                  onClick={() => { openedEvidence.current = true; }}
                  href={`/finance/vat-review?q=${encodeURIComponent(row.resolutionNo)}`}>증빙 첨부·부가세 검토</a>}
            </p>
          </li>;
        })}
      </ul>}
      <footer className="flex justify-end gap-2 border-t p-4">
        {phase === "review" && (error || (reviews && ready.length < rows.length)) &&
          <Button variant="outline" className="mr-auto" onClick={() => onClose(true, [])}>목록 새로고침</Button>}
        <Button variant="outline" disabled={phase === "sending"} onClick={close}>닫기</Button>
        {phase !== "done" && <Button disabled={!ready.length || phase === "sending"} onClick={confirm}>
          {phase === "sending" ? "확정 중…" : `결의서 ${ready.length}건 전표 확정`}
        </Button>}
      </footer>
    </div>
  </dialog>;
}
