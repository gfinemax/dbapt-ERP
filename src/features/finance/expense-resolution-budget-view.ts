import { listExpenseBudgetProfiles } from "./budget-profile-repository";
import { resolveBudgetProfileById } from "./budget-profile-lookup";
import { recommendExpenseBudget } from "./expense-budget-recommendation";
import { getExpenseBudgetPeriod, getExpenseResolutionBudgetLinkError, type ExpenseBudgetLookupStatus } from "./expense-resolution-budget-link";
import { normalizeFinanceMonth } from "./expense-resolution-list";
import { refreshOpenExpenseResolutionBudgetSnapshots } from "./expense-resolution-budget-refresh";
import { listOperatingExpenseDetails } from "./operating-budget-repository";
import type { BudgetProfile, ManagedExpenseResolution } from "./expense-resolution-page";

export { getExpenseResolutionBudgetLinkError } from "./expense-resolution-budget-link";
export type { ExpenseBudgetLookupStatus } from "./expense-resolution-budget-link";

export type ExpenseBudgetDecisionSnapshot = {
  budgetCheckStatus: string;
  budgetId?: string;
  budgetItem: string;
  budgetPeriod: string;
  checkedAt: string;
  currentRequestAmount: number;
  expectedUsedAmount: number;
  lookupStatus: ExpenseBudgetLookupStatus;
  monthlyBudgetAmount: number;
  remainingBudgetAmount: number;
  source: "OFFICIAL_BUDGET";
};

export type ExpenseResolutionBudgetView = {
  budgetProfiles: Record<string, BudgetProfile>;
  lookupStatuses: Record<string, ExpenseBudgetLookupStatus>;
  resolutions: ManagedExpenseResolution[];
};

export async function prepareAutomaticExpenseBudgetLink(
  resolution: ManagedExpenseResolution,
  organizationId: string,
) {
  if (resolution.approvalStatus !== "작성중" || resolution.resolutionType !== "SINGLE"
    || resolution.budgetId || (resolution.accountAllocations?.length ?? 0) > 1
    || !getExpenseResolutionBudgetLinkError(resolution, undefined)) return undefined;

  const period = normalizeFinanceMonth(resolution.budgetMonth?.slice(0, 7))
    || normalizeFinanceMonth(resolution.actualExpenseDate?.slice(0, 7))
    || getExpenseBudgetPeriod(resolution);
  if (!period) return undefined;
  const recommendation = resolution.expenseDetailId ? undefined : recommendExpenseBudget({
    evidenceText: resolution.evidenceFiles?.flatMap(({ ocrData }) => [
      ocrData?.itemName,
      ocrData?.recognizedText,
      ...(ocrData?.items?.map(({ itemName }) => itemName) ?? []),
    ]).join(" "),
    itemName: resolution.singleItems?.map(({ itemName }) => itemName).join(" "),
    memo: resolution.memo,
    reason: resolution.reason,
    subject: resolution.subject,
  }, { requireUnambiguous: true });
  if (!resolution.expenseDetailId && !recommendation?.detailCode) return undefined;

  const details = await listOperatingExpenseDetails(organizationId, Number(period.slice(0, 4)));
  const matches = details.filter((detail) => resolution.expenseDetailId
    ? detail.id === resolution.expenseDetailId
    : detail.code === recommendation?.detailCode);
  const [detail] = matches;
  if (matches.length !== 1 || detail.status !== "CONFIRMED" || !detail.budgetId) return undefined;

  const candidate = {
    ...resolution,
    budgetId: detail.budgetId,
    budgetItem: detail.budgetItem,
    expenseDetailId: detail.id,
    operationExpenseDetail: detail.name,
    accountAllocations: resolution.accountAllocations?.map((allocation) => ({ ...allocation, budgetItem: detail.budgetItem })),
    budgetSnapshot: { ...resolution.budgetSnapshot, budgetPeriod: period },
  };
  const profiles = await listExpenseBudgetProfiles(organizationId, [period]);
  const profile = resolveBudgetProfileById(detail.budgetId, period, profiles);
  if (profile?.mappingStatus !== "CONFIRMED" || (profile.monthlyBudgetAmount <= 0 && profile.currentAnnualBudgetAmount <= 0)) return undefined;

  // The live totals have not counted this draft against the newly linked budget yet.
  const [refreshed] = refreshOpenExpenseResolutionBudgetSnapshots([{ ...candidate, budgetMonth: undefined }], profiles);
  return { ...refreshed, budgetMonth: `${period}-01` };
}

function applyApprovedBudgetDecision(resolution: ManagedExpenseResolution): ManagedExpenseResolution {
  if (resolution.approvalStatus !== "승인완료") return resolution;
  const decision = [...resolution.history]
    .reverse()
    .find((item) => item.budgetDecision?.source === "OFFICIAL_BUDGET")
    ?.budgetDecision;
  if (!decision || decision.lookupStatus !== "LINKED") return resolution;
  const budgetUsageRate = decision.monthlyBudgetAmount > 0
    ? Number(((decision.expectedUsedAmount / decision.monthlyBudgetAmount) * 100).toFixed(1))
    : 0;
  return {
    ...resolution,
    budgetSnapshot: {
      ...resolution.budgetSnapshot,
      budgetCheckStatus: decision.budgetCheckStatus as ManagedExpenseResolution["budgetSnapshot"]["budgetCheckStatus"],
      budgetId: decision.budgetId,
      budgetPeriod: decision.budgetPeriod,
      budgetUsageRate,
      currentRequestAmount: decision.currentRequestAmount,
      expectedUsedAmount: decision.expectedUsedAmount,
      monthlyBudgetAmount: decision.monthlyBudgetAmount,
      remainingBudgetAmount: decision.remainingBudgetAmount,
    },
  };
}

export async function loadExpenseResolutionBudgetView(
  resolutions: ManagedExpenseResolution[],
  organizationId: string,
): Promise<ExpenseResolutionBudgetView> {
  if (!resolutions.length) return { budgetProfiles: {}, lookupStatuses: {}, resolutions: [] };
  const periods = Array.from(new Set(
    resolutions
      .map(getExpenseBudgetPeriod)
      .filter((period): period is string => Boolean(period)),
  ));
  const budgetProfiles = await listExpenseBudgetProfiles(organizationId, periods);
  const refreshed = refreshOpenExpenseResolutionBudgetSnapshots(resolutions, budgetProfiles)
    .map(applyApprovedBudgetDecision);
  const lookupStatuses = Object.fromEntries(refreshed.map((resolution) => {
    const profile = resolveBudgetProfileById(
      resolution.budgetId,
      resolution.budgetSnapshot?.budgetPeriod,
      budgetProfiles,
    );
    const linked = Boolean(profile && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0));
    return [resolution.id, linked ? "LINKED" : "UNBUDGETED"];
  })) as Record<string, ExpenseBudgetLookupStatus>;

  return { budgetProfiles, lookupStatuses, resolutions: refreshed };
}

export function createExpenseBudgetDecisionSnapshot(
  resolution: ManagedExpenseResolution,
  lookupStatus: ExpenseBudgetLookupStatus,
  checkedAt = new Date().toISOString(),
): ExpenseBudgetDecisionSnapshot {
  const budget = resolution.budgetSnapshot;
  const linked = lookupStatus === "LINKED";
  return {
    budgetCheckStatus: linked ? budget.budgetCheckStatus : "예산항목 선택 필요",
    budgetId: linked ? budget.budgetId ?? resolution.budgetId : undefined,
    budgetItem: resolution.budgetItem,
    budgetPeriod: budget.budgetPeriod,
    checkedAt,
    currentRequestAmount: budget.currentRequestAmount,
    expectedUsedAmount: linked ? budget.expectedUsedAmount : resolution.totalPaymentAmount,
    lookupStatus,
    monthlyBudgetAmount: linked ? budget.monthlyBudgetAmount : 0,
    remainingBudgetAmount: linked ? budget.remainingBudgetAmount : 0,
    source: "OFFICIAL_BUDGET",
  };
}
