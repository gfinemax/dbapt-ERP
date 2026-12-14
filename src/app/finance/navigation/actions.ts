"use server";

import { loadExpenseApprovalCount, loadFinanceNavigationBadges } from "@/features/finance/finance-navigation-badges";

export async function loadFinanceNavigationBadgesAction() {
  try { return await loadFinanceNavigationBadges(); }
  catch { return {}; }
}

export async function loadExpenseApprovalCountAction() {
  try { return await loadExpenseApprovalCount(); }
  catch { return null; }
}
