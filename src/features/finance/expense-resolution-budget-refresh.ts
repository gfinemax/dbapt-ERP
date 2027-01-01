import type { BudgetProfile, ManagedExpenseResolution } from "./expense-resolution-types";
import { projectBudgetLabel } from "./expense-project";
import { resolveBudgetProfileById } from "./budget-profile-lookup";

export function projectAnnualExpenseBudget(profile: BudgetProfile, additionalAmount: number) {
  if (profile.annualUsedAmount === undefined) return undefined;
  const total = profile.annualUsedAmount + (profile.annualReservedAmount ?? 0)
    + (profile.annualPendingAmount ?? 0) + additionalAmount;
  return {
    remaining: profile.currentAnnualBudgetAmount - total,
    usageRate: profile.currentAnnualBudgetAmount > 0
      ? Number(((total / profile.currentAnnualBudgetAmount) * 100).toFixed(1))
      : 0,
  };
}

export function refreshOpenExpenseResolutionBudgetSnapshots(
  resolutions: ManagedExpenseResolution[],
  budgetProfiles: Record<string, BudgetProfile>,
  reservationCredits: Record<string, number> = {},
): ManagedExpenseResolution[] {
  return resolutions.map((resolution): ManagedExpenseResolution => {
    const stored = resolution.budgetSnapshot;
    if (resolution.approvalStatus === "승인완료") return resolution;
    const profile = resolveBudgetProfileById(resolution.budgetId, stored.budgetPeriod, budgetProfiles);
    if (!profile || (profile.monthlyBudgetAmount <= 0 && profile.currentAnnualBudgetAmount <= 0)) return resolution;
    const project = projectBudgetLabel(resolution);
    const currentIncluded = Boolean(project) || Boolean(
      profile.budgetId
      && resolution.budgetId === profile.budgetId
      && resolution.budgetMonth === `${stored.budgetPeriod}-01`
      && (resolution.approvalStatus === "작성중" || resolution.approvalStatus === "승인대기"),
    );
    const expectedUsedAmount = profile.usedAmount
      + (profile.reservedAmount ?? profile.paymentWaitingAmount)
      + profile.pendingApprovalAmount
      + ((resolution.approvalStatus === "작성중" || resolution.approvalStatus === "승인대기") && !currentIncluded ? resolution.totalPaymentAmount : 0);
    const remainingBudgetAmount = profile.monthlyBudgetAmount - expectedUsedAmount;
    const pending = resolution.approvalStatus === "승인대기";
    const draft = resolution.approvalStatus === "작성중";
    const reservationCredit = reservationCredits[`${resolution.approvalDocumentId}:${profile.budgetId}`] ?? 0;
    const additional = !project && ((draft && !profile.paidResolutionIds?.includes(resolution.id)) || (pending && !currentIncluded))
      ? Math.max(0, resolution.totalPaymentAmount - reservationCredit)
      : 0;
    const annual = projectAnnualExpenseBudget(profile, additional);
    const budgetUsageRate = annual?.usageRate ?? (profile.monthlyBudgetAmount > 0
      ? Number(((expectedUsedAmount / profile.monthlyBudgetAmount) * 100).toFixed(1))
      : 0);
    return {
      ...resolution,
      budgetSnapshot: {
        ...profile,
        paidResolutionIds: undefined,
        budgetCheckStatus: (annual?.remaining ?? remainingBudgetAmount) < 0 ? "예산초과" : budgetUsageRate >= 80 ? "주의" : "정상",
        budgetPeriod: stored.budgetPeriod,
        budgetUsageRate,
        currentRequestAmount: project ? 0 : resolution.totalPaymentAmount,
        expectedUsedAmount,
        remainingBudgetAmount,
        annualRemainingAmount: annual?.remaining,
      },
    };
  });
}
