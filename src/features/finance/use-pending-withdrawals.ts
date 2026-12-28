"use client";

import { useEffect, useState } from "react";
import type { BankTransactionResolutionCandidate as Withdrawal } from "./expense-compliance-repository";

export type Pending = { total: number; rows: (Withdrawal & { accountLabel?: string })[] };
export type LoadPendingWithdrawals = "api" | ((includeRows: boolean) => Promise<Pending>);

async function fetchWithdrawals(open: boolean, signal: AbortSignal): Promise<Pending> {
  const res = await fetch("/api/finance/expense-resolutions/withdrawals" + (open ? "?rows=1" : ""), { signal, cache: "no-store" });
  if (!res.ok) throw new Error("출금내역 조회 실패");
  return res.json();
}

export function usePendingWithdrawals(load: LoadPendingWithdrawals | undefined, fallback: Pending["rows"], initiallyOpen: boolean) {
  const [open, setExpanded] = useState(initiallyOpen);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number; expanded: boolean; data?: Pending }>();
  const current = result?.version === version && result.expanded === open;
  function setOpen(value: boolean) {
    setExpanded(value);
    // Release the list on close and keep only its count until the next change.
    if (!value) setResult(previous => previous?.expanded && previous.data
      ? { version: previous.version, expanded: false, data: { total: previous.data.total, rows: [] } }
      : previous);
  }
  useEffect(() => {
    if (!load || current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = load === "api" ? fetchWithdrawals(open, signal) : load(open);
    void request.then(
      data => { if (!signal.aborted) setResult({ version, expanded: open, data }); },
      () => { if (!signal.aborted) setResult({ version, expanded: open }); },
    );
    return () => controller.abort();
  }, [load, open, version, current]);
  const local = load ? [] : fallback.filter(row => !row.linkedResolutionId && row.withdrawalAmount > 0);
  return {
    open, setOpen,
    refresh: () => setVersion(value => value + 1),
    total: load ? result?.data?.total : local.length,
    rows: load ? result?.data?.rows ?? [] : local,
    loading: Boolean(load && !current),
    failed: Boolean(load && current && !result?.data),
  };
}
