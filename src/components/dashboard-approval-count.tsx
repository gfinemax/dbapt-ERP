"use client";

import { use, useEffect, useSyncExternalStore } from "react";

type Snapshot = { accountKey: string; count: number | null };
let current: Snapshot | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDashboardApprovalCount() {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

// The persistent favorites bar and the streamed dashboard must use the same read.
export function DashboardApprovalCount({ accountKey, count: source }: { accountKey: string; count: number | null | Promise<number | null> }) {
  const count = typeof source === "object" && source !== null ? use(source) : source;
  useEffect(() => {
    const snapshot = { accountKey, count };
    current = snapshot;
    listeners.forEach(listener => listener());
    return () => {
      if (current !== snapshot) return;
      current = null;
      listeners.forEach(listener => listener());
    };
  }, [accountKey, count]);
  return null;
}
