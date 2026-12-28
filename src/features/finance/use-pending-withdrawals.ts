"use client";

import { useEffect, useState } from "react";
import type { BankTransactionResolutionCandidate as Withdrawal } from "./expense-compliance-repository";

const initialFilter = { page: 1, month: "", query: "" };
type Filter = typeof initialFilter;
export type Pending = { page?: number; filteredTotal?: number; total: number; rows: (Withdrawal & { accountLabel?: string })[] };
export type LoadPendingWithdrawals = "api" | ((includeRows: boolean) => Promise<Pending>);

async function fetchWithdrawals(open: boolean, signal: AbortSignal, filter: Filter): Promise<Pending> {
  const res = await fetch("/api/finance/expense-resolutions/withdrawals", {
    signal, cache: "no-store",
    ...(open && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(filter) }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? "로그인이 필요합니다. 페이지를 다시 열어 로그인해 주세요."
    : res.status === 403 ? "지출결의 업무 권한이 없습니다." : "출금내역을 불러오지 못했습니다. 새로고침해 주세요.");
  return res.json();
}

export function usePendingWithdrawals(load: LoadPendingWithdrawals | undefined, fallback: Pending["rows"], initiallyOpen: boolean) {
  const [open, setExpanded] = useState(initiallyOpen);
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState(initialFilter);
  const [result, setResult] = useState<{ version: number; expanded: boolean; data?: Pending; filter?: Filter; error?: string }>();
  const current = result?.version === version && result.expanded === open && (!open || load !== "api" || filter === result.filter);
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
    const run = () => {
      const request = load === "api" ? fetchWithdrawals(open, signal, filter) : load(open);
      void request.then(
        data => { if (!signal.aborted) setResult({ version, expanded: open, filter, data }); },
        error => { if (!signal.aborted) setResult({ version, expanded: open, filter,
          error: load === "api" && error instanceof Error ? error.message : undefined }); },
      );
    };
    const delayed = open && load === "api" && filter.query && filter.page === 1;
    const timer = delayed ? setTimeout(run, 250) : undefined;
    if (!delayed) run();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, open, version, current, filter]);
  const local = load ? [] : fallback.filter(row => !row.linkedResolutionId && row.withdrawalAmount > 0);
  return {
    open, setOpen, filter, setFilter,
    paged: load === "api", page: result?.data?.page ?? filter.page,
    filteredTotal: result?.data?.filteredTotal, error: result?.error,
    refresh: () => setVersion(value => value + 1),
    total: load ? result?.data?.total : local.length,
    rows: load ? (current && result?.data?.rows) || [] : local,
    loading: Boolean(load && !current),
    failed: Boolean(load && current && !result?.data),
  };
}
