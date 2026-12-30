"use client";

import { type RefObject, useEffect, useState } from "react";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { linkedBankIds } from "./expense-resolution-form-options";
import type { ResolutionFormState } from "./expense-resolution-types";

type Snapshot = { saved: number; form: ResolutionFormState; quick: boolean };

function readSnapshot(key: string): Snapshot | undefined {
  try {
    const data: Snapshot = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data?.saved > Date.now() - 86400000 && Array.isArray(data.form?.singleItems) &&
      Array.isArray(data.form.accountAllocations) && Array.isArray(data.form.evidenceFiles) &&
      Array.isArray(data.form.bankTransactions) && Array.isArray(data.form.batchItems)) return data;
  } catch { /* Storage may be unavailable. The form still works. */ }
}

export function clearExpenseRecovery(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* unavailable */ }
}

export function ExpenseEntryRecovery({ storageKey, form, options, restore, quick, busy, flush: flushRef }: {
  flush: RefObject<(() => void) | null>;
  storageKey: string; form: ResolutionFormState; options: ExpenseResolutionFormOptions; quick: boolean; busy: boolean;
  restore: (form: ResolutionFormState, quick: boolean) => void;
}) {
  const [initial] = useState(form);
  const [pending, setPending] = useState(() => readSnapshot(storageKey));
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (busy || pending || initial === form) return;
    const save = () => {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ form, saved: Date.now(), quick }));
        setMessage("이 탭에 자동 저장됨");
      } catch { setMessage("자동 저장 불가 · 임시저장을 이용하세요"); }
    };
    flushRef.current = save;
    const timer = setTimeout(save, 500);
    window.addEventListener("pagehide", save);
    return () => {
      flushRef.current = null;
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [storageKey, busy, form, pending, initial, quick, flushRef]);
  if (!pending) return message ? <span className="text-xs text-slate-600">{message}</span> : null;
  const saved = pending.form;
  const stale = linkedBankIds(saved).some(id => !options.bankTransactions.some(t => t.id === id &&
    (!t.linkedResolutionId || linkedBankIds(initial).includes(t.id))))
    || (saved.cardTransactionId && saved.cardTransactionId !== initial.cardTransactionId &&
      !options.cardTransactions.some(t => t.id === saved.cardTransactionId))
    || (saved.approvalDocumentId && !options.approvalDocuments.some(d => d.id === saved.approvalDocumentId));
  return <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
    <span>{new Date(pending.saved).toLocaleString("ko-KR")} · {saved.subject || "작성 중인 결의서"}</span>
    {stale ? <span>연결된 거래나 기안을 다시 확인해야 복구할 수 있습니다.</span> :
      <button type="button" className="font-bold underline" disabled={busy} onClick={() => {
        restore({ ...saved, author: initial.author, resolutionNo: initial.resolutionNo, createdAt: initial.createdAt }, pending.quick);
        setPending(undefined);
      }}>이어서 작성</button>}
    <button type="button" className="underline" disabled={busy} onClick={() => {
      clearExpenseRecovery(storageKey);
      setPending(undefined);
    }}>자동 저장본 삭제</button>
  </div>;
}
