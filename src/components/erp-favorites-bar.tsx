"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { loadExpenseApprovalCountAction } from "@/app/finance/navigation/actions";
import { expenseApprovalChangedEvent } from "@/features/finance/expense-approval-notifications";
import { ErpQuickMenu } from "./erp-quick-menu";
import { requestFinanceBadges } from "./finance-navigation-badges-client";

export function ErpFavoritesBar({ accountKey }: { accountKey: string }) {
  const pathname = usePathname();
  const scope = accountKey + ":" + pathname;
  const [counts, setCounts] = useState<{ scope: string; badges: Record<string, number> } | null>(null);
  const [approvals, setApprovals] = useState<{ accountKey: string; count: number } | null>(null);
  useEffect(() => {
    if (accountKey === "anonymous") return;
    let active = true;
    const loadBadges = () => {
      void requestFinanceBadges().then((badges) => {
        if (active) setCounts({ scope: accountKey, badges });
      }).catch(() => { /* Favorites remain available when counts cannot be refreshed. */ });
    };
    const idleWindow = window as Window & { requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number; cancelIdleCallback?: (handle: number) => void };
    const idleHandle = idleWindow.requestIdleCallback?.(loadBadges, { timeout: 1500 });
    const timer = idleHandle === undefined ? window.setTimeout(loadBadges, 0) : undefined;
    return () => {
      active = false;
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [accountKey]);
  useEffect(() => {
    if (accountKey === "anonymous" || pathname === "/approval/inbox") return;
    let active = true;
    let latestRequest = 0;
    async function refreshApprovalCount() {
      const request = ++latestRequest;
      const result = await loadExpenseApprovalCountAction().catch(() => null);
      if (active && request === latestRequest) setApprovals(result);
    }
    const timer = window.setTimeout(refreshApprovalCount, 0);
    window.addEventListener("focus", refreshApprovalCount);
    window.addEventListener(expenseApprovalChangedEvent, refreshApprovalCount);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refreshApprovalCount);
      window.removeEventListener(expenseApprovalChangedEvent, refreshApprovalCount);
    };
  }, [accountKey, pathname]);
  const badges = {
    ...(counts?.scope === accountKey ? counts.badges : {}),
    "결재함": pathname !== "/approval/inbox" && approvals?.accountKey === accountKey ? approvals.count : 0,
  };
  return <div data-erp-global-favorites className="sticky top-0 z-40 bg-[var(--color-paper-white)] text-[var(--color-midnight-ink)] shadow-sm print:hidden">
    <ErpQuickMenu key={scope} localOnly={accountKey === "anonymous"} badges={badges} />
  </div>;
}
