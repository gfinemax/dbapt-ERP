import { normalizeFinanceMonth } from "./expense-resolution-list";
import type { BudgetProfile, ManagedExpenseResolution, ResolutionFormState } from "./expense-resolution-types";
import type { OperatingExpenseDetail } from "./operating-budget-classification";

export const expenseBudgetLinkMessage = "공식 예산 세부항목과 귀속월을 연결하거나 예산 외 집행 사유를 입력한 후 승인요청해줘.";
export type ExpenseBudgetLookupStatus = "LINKED" | "UNBUDGETED";

export function getExpenseBudgetPeriod(resolution: ManagedExpenseResolution) {
  return normalizeFinanceMonth(resolution.budgetSnapshot?.budgetPeriod)
    || normalizeFinanceMonth(resolution.budgetMonth?.slice(0, 7))
    || normalizeFinanceMonth(resolution.accountingDate?.slice(0, 7))
    || normalizeFinanceMonth(resolution.actualExpenseDate?.slice(0, 7));
}

export function getExpenseResolutionBudgetLinkError(resolution: ManagedExpenseResolution, lookupStatus: ExpenseBudgetLookupStatus | undefined) {
  if (resolution.resolutionType === "BATCH" || resolution.budgetOverReason?.trim()) return undefined;
  if (!resolution.creationSource && resolution.expenseKind !== "BANK_POST_APPROVAL") return undefined;
  const period = resolution.budgetSnapshot?.budgetPeriod;
  if (!resolution.budgetId || !period || resolution.budgetMonth !== `${period}-01` || lookupStatus !== "LINKED") {
    return expenseBudgetLinkMessage;
  }
}

type BudgetSelection = Pick<ResolutionFormState, "budgetPeriod" | "resolutionType" | "accountAllocations" | "expenseDetailId">;
export function getExpenseBudgetLinkChoices(form: BudgetSelection, details: OperatingExpenseDetail[], profiles: Record<string, BudgetProfile>) {
  const period = normalizeFinanceMonth(form.budgetPeriod);
  if (!period || form.resolutionType !== "SINGLE" || form.accountAllocations.length !== 1) return [];
  const account = form.accountAllocations[0].accountTitle.trim();
  const byId = new Map<string, BudgetProfile>();
  for (const profile of Object.values(profiles)) {
    if (profile.budgetPeriod === period && profile.budgetId && !byId.has(profile.budgetId)) byId.set(profile.budgetId, profile);
  }
  return details.flatMap((detail) => {
    const accountMatches = account && (detail.accountTitle ?? detail.budgetItem.split(">").at(-1)?.trim()) === account;
    if (!detail.budgetId || (!accountMatches && detail.id !== form.expenseDetailId)) return [];
    const profile = byId.get(detail.budgetId);
    if (!profile || (profile.monthlyBudgetAmount <= 0 && profile.currentAnnualBudgetAmount <= 0)) return [];
    return [{ detail, profile }];
  });
}
