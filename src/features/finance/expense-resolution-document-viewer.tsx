"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { getResolutionSubject } from "./expense-resolution-display";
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
      className={`fixed inset-0 z-[60] m-auto h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-hidden rounded-2xl bg-white shadow-xl backdrop:bg-slate-900/50 sm:h-[calc(100dvh-3rem)] ${hasSidebar ? "max-w-[84rem]" : "max-w-5xl"}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            <h2 id="expense-document-viewer-title" className="break-words text-lg font-black">{getResolutionSubject(resolution)}</h2>
            <p className="text-sm text-[var(--color-stone)]">{resolution.resolutionNo} · {resolution.approvalStatus} · {formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button ref={closeButton} variant="outline" type="button" onClick={onClose} aria-label="결의서 보기 닫기">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </header>
        <div className={`grid min-h-0 flex-1 overflow-auto ${hasSidebar ? "lg:grid-cols-[minmax(0,1fr)_18rem]" : ""}`}>
          <div className="min-h-0 min-w-0 overflow-auto bg-[var(--color-cloud-veil)] p-3 sm:px-6 sm:py-4">
            <div className="mx-auto min-w-[36rem]">
              <ExpenseResolutionPrintPreviewModal inline resolution={resolution} onClose={onClose} />
            </div>
          </div>
          {hasSidebar ? <aside className="grid content-start gap-3 border-t p-4 lg:overflow-auto lg:border-t-0 lg:border-l" aria-label="문서 확인 및 수정">
            {reviewNote ? <p className="text-sm text-slate-600">{reviewNote}</p> : null}
            {error ? <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p> : null}
            {onEditSection ? <div className="grid gap-2">
              <h3 className="text-sm font-bold">내용 확인·수정</h3>
              {editSections.map(([key, label]) => <Button className="justify-start" key={key} onClick={() => onEditSection(key)} type="button" variant="outline">{label}</Button>)}
            </div> : null}
            {action}
          </aside> : null}
        </div>
      </div>
    </dialog>
  );
}
