"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import QuickClock from "@/features/attendance/quick-clock";
import { loadExpenseApprovalCountAction } from "@/app/finance/navigation/actions";
import { expenseApprovalChangedEvent } from "@/features/finance/expense-approval-notifications";
import { useDashboardApprovalCount } from "./dashboard-approval-count";
import { ErpQuickMenu } from "./erp-quick-menu";
import { clearFinanceBadgesCache, useFinanceBadges } from "./finance-navigation-badges-client";

export function ErpFavoritesBar({ accountKey }: { accountKey: string }) {
  const pathname = usePathname();
  const scope = accountKey + ":" + pathname;
  useEffect(() => () => clearFinanceBadgesCache(), [accountKey]);
  const counts = useFinanceBadges(accountKey === "anonymous" ? null : accountKey);
  const pageProvidesCount = pathname === "/" || pathname === "/approval/inbox";
  const pageCount = useDashboardApprovalCount();
  const [approvals, setApprovals] = useState<{ accountKey: string; count: number } | null>(null);
  useEffect(() => {
    if (accountKey === "anonymous" || pageProvidesCount) return;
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
  }, [accountKey, pathname, pageProvidesCount]);
  const inbox = pageProvidesCount ? pageCount : approvals;
  const badges = {
    ...counts,
    "결재함": inbox?.accountKey === accountKey ? inbox.count ?? 0 : 0,
  };
  return <div data-erp-global-favorites className="sticky top-0 z-40 flex items-start bg-[var(--color-paper-white)] text-[var(--color-midnight-ink)] shadow-sm print:hidden">
    <div className="min-w-0 flex-1">
      <ErpQuickMenu key={scope} localOnly={accountKey === "anonymous"} badges={badges} />
    </div>
    {accountKey !== "anonymous" && <QuickClock key={accountKey} accountKey={accountKey} />}
  </div>;
}
