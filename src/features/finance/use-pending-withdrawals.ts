"use client";

import { useEffect, useState } from "react";
import type { BankTransactionResolutionCandidate as Withdrawal } from "./expense-compliance-repository";

export type Pending = { total: number; rows: (Withdrawal & { accountLabel?: string })[] };
export type LoadPendingWithdrawals = (includeRows: boolean) => Promise<Pending>;

export function usePendingWithdrawals(load: LoadPendingWithdrawals | undefined, fallback: Pending["rows"], initiallyOpen: boolean) {
  const [open, setOpen] = useState(initiallyOpen);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number; expanded: boolean; data?: Pending }>();
  useEffect(() => {
    if (!load) return;
    let active = true;
    void load(open).then(
      data => { if (active) setResult({ version, expanded: open, data }); },
      () => { if (active) setResult({ version, expanded: open }); },
    );
    return () => { active = false; };
  }, [load, open, version]);
  const current = result?.version === version && result.expanded === open;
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
