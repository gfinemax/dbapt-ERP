"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { getResolutionSubject } from "./expense-resolution-display";
import { ExpenseResolutionPaperViewport, PaperZoomControls } from "./expense-resolution-paper-viewport";
import styles from "./expense-resolution-workspace.module.css";
import { ExpenseResolutionPrintPreviewModal } from "./expense-resolution-print-preview";
import type { ExpenseResolutionEditSection, ManagedExpenseResolution } from "./expense-resolution-types";

export function ExpenseResolutionDocumentViewer({ resolution, onClose, onEditSection, action, reviewNote, error }: {
  resolution: ManagedExpenseResolution;
  onClose: () => void;
  onEditSection?: (section: ExpenseResolutionEditSection) => void;
  action?: ReactNode;
  reviewNote?: string;
  error?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState(1);
  const hasSidebar = Boolean(onEditSection || reviewNote || action || error);
  const editSections = [
    ["overview", "기본정보·업무목적"],
    [1, resolution.expenseKind === "BANK_POST_APPROVAL" ? "출금·거래" : "지급·거래"],
    [2, "금액·계정·예산"],
    ["evidence", "증빙·연결정보"],
    [3, "결재선·검토"],
  ] as const;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = document.activeElement;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    closeButton.current?.focus();
    return () => {
      if (element.close) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialog} aria-modal="true" aria-labelledby="expense-document-viewer-title"
      className={`fixed inset-0 z-[60] m-auto h-[calc(100dvh-1rem)] max-h-none w-[calc(100%-1rem)] overflow-hidden rounded-xl bg-white text-[var(--color-midnight-ink)] shadow-xl backdrop:bg-slate-900/40 ${hasSidebar ? "max-w-[104rem]" : "max-w-6xl"}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2">
          <h2 id="expense-document-viewer-title" className="min-w-0 text-lg font-black [overflow-wrap:anywhere]">{getResolutionSubject(resolution)}</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span className="text-[var(--color-stone)]">{resolution.resolutionNo}</span>
            <span className={styles.status} data-status={resolution.approvalStatus}>{resolution.approvalStatus}</span>
            <strong className="border-l pl-3 text-xl tabular-nums">{formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</strong>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <PaperZoomControls zoom={zoom} onChange={setZoom} />
            <Button ref={closeButton} size="icon" variant="outline" type="button" onClick={onClose} aria-label="결의서 보기 닫기">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </header>
        <div className={`min-h-0 flex-1 overflow-auto ${hasSidebar ? "lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(20rem,31%,28rem)] lg:grid-rows-[minmax(0,1fr)]" : "grid grid-rows-[minmax(0,1fr)]"}`}>
          <div className="min-h-0 min-w-0 bg-[var(--color-cloud-veil)] px-2 py-4">
            <ExpenseResolutionPaperViewport className={`overflow-auto rounded-lg ${hasSidebar ? "lg:h-full" : "h-full"}`} zoom={zoom}>
              <ExpenseResolutionPrintPreviewModal inline resolution={resolution} onClose={onClose} />
            </ExpenseResolutionPaperViewport>
          </div>
          {hasSidebar ? <aside className="grid content-start gap-3 border-t p-4 lg:overflow-auto lg:border-t-0 lg:border-l" aria-label="문서 확인 및 수정">
            {reviewNote ? <p className="rounded-lg bg-[var(--color-morning-tint)] p-3 text-sm leading-6 text-[var(--color-deep-cobalt)]">{reviewNote}</p> : null}
            {error ? <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p> : null}
            {onEditSection ? <div className="grid gap-2">
              <h3 className="text-base font-bold">내용 확인·수정</h3>
              {editSections.map(([key, label]) => <Button className="h-10 justify-start" key={key} onClick={() => onEditSection(key)} type="button" variant="outline">{label}</Button>)}
            </div> : null}
            {action}
          </aside> : null}
        </div>
      </div>
    </dialog>
  );
}
