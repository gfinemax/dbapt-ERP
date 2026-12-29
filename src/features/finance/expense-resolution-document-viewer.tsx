"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { getResolutionSubject } from "./expense-resolution-display";
import { ExpenseResolutionPrintPreviewModal } from "./expense-resolution-print-preview";
import type { ManagedExpenseResolution } from "./expense-resolution-types";

export function ExpenseResolutionDocumentViewer({ resolution, onClose, action }: {
  resolution: ManagedExpenseResolution;
  onClose: () => void;
  action?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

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
      className="fixed inset-0 z-[60] m-auto h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-5xl overflow-hidden rounded-2xl bg-white shadow-xl backdrop:bg-slate-900/50 sm:h-[calc(100dvh-3rem)]"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            <h2 id="expense-document-viewer-title" className="break-words text-lg font-black">{getResolutionSubject(resolution)}</h2>
            <p className="text-sm text-[var(--color-stone)]">{resolution.resolutionNo} · {resolution.approvalStatus} · {formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</p>
          </div>
          <div className="flex items-center gap-2">
            {action}
            <Button ref={closeButton} variant="outline" type="button" onClick={onClose} aria-label="결의서 보기 닫기">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-auto bg-[var(--color-cloud-veil)] p-3 sm:px-6 sm:py-4">
          <div className="mx-auto min-w-[36rem]">
            <ExpenseResolutionPrintPreviewModal inline resolution={resolution} onClose={onClose} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
