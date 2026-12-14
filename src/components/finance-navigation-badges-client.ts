import { useEffect, useState } from "react";
import { loadFinanceNavigationBadgesAction } from "@/app/finance/navigation/actions";
import { expenseApprovalChangedEvent } from "@/features/finance/expense-approval-notifications";

type Badges = Record<string, number>;
let pending: Promise<Badges> | null = null;
let cached: { badges: Badges; expiresAt: number } | null = null;
let lastRefresh: Event | undefined;

export function clearFinanceBadgesCache() {
  cached = null;
  pending = null;
}

function requestFinanceBadges(event?: Event) {
  // The shell and favorites bar receive the same event. Share one fresh request.
  if (event && event !== lastRefresh) {
    lastRefresh = event;
    clearFinanceBadgesCache();
  }
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.badges);
  if (!pending) {
    const request = loadFinanceNavigationBadgesAction().then(badges => {
      if (pending === request) cached = { badges, expiresAt: Date.now() + 60_000 };
      return badges;
    }).finally(() => {
      if (pending === request) pending = null;
    });
    pending = request;
  }
  return pending;
}

export function useFinanceBadges(scope: string | null) {
  const [snapshot, setSnapshot] = useState<{ scope: string; badges: Badges } | null>(null);
  useEffect(() => {
    if (!scope) return;
    let latest = 0;
    function refresh(event?: Event) {
      const version = ++latest;
      void requestFinanceBadges(event).then(badges => {
        if (scope && version === latest) setSnapshot({ scope, badges });
      }).catch(() => {
        if (version === latest) setSnapshot(null);
      });
    }
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(expenseApprovalChangedEvent, refresh);
    return () => {
      latest++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(expenseApprovalChangedEvent, refresh);
    };
  }, [scope]);
  return snapshot && snapshot.scope === scope ? snapshot.badges : {};
}
