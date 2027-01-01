import { budgetProfilePeriodKey } from "./budget-profile-lookup";
import { normalizeFinanceMonth } from "./expense-resolution-list";
import type { BudgetProfile, ManagedExpenseResolution, ResolutionFormState } from "./expense-resolution-types";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import { detailAccount, matchesDetailAccount, operatingDraftMatch, type VendorContext } from "./vendor-classification";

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
    const accountMatches = matchesDetailAccount(account, detail);
    if (!detail.budgetId || (!accountMatches && detail.id !== form.expenseDetailId)) return [];
    const profile = byId.get(detail.budgetId);
    if (!profile || (profile.monthlyBudgetAmount <= 0 && profile.currentAnnualBudgetAmount <= 0)) return [];
    return [{ detail, profile }];
  });
}

export function proposeExpenseBudgetLink(form: ResolutionFormState, details: OperatingExpenseDetail[], profiles: Record<string, BudgetProfile>, context?: VendorContext) {
  if (form.accountAllocations[0]?.accountTitle === "급여") return;
  if (form.budgetOverReason.trim() || form.approvalDocumentId || form.approvalRecordKind === "HISTORICAL") return;
  const match = operatingDraftMatch(form, form.budgetPeriod, details, context);
  if (match?.review) return;
  const account = form.accountAllocations[0]?.accountTitle.trim();
  if (!account && !match) return;
  const selection = match ? { ...form, expenseDetailId: match.detail.id } : form;
  const choices = getExpenseBudgetLinkChoices(selection, details, profiles)
    .filter(({ detail }) => !selection.expenseDetailId || detail.id === selection.expenseDetailId);
  const [choice] = choices;
  if (choices.length !== 1 || choice.detail.status !== "CONFIRMED" || choice.profile.mappingStatus !== "CONFIRMED") return;
  const { detail, profile } = choice;
  const current = form.budgetItem.trim();
  // Respect explicit choices and preserve the accounting classification of the draft.
  if (!match && current && current !== account && current !== detail.budgetItem && !current.startsWith("예산 미편성")) return;
  const existing = profiles[budgetProfilePeriodKey(current, form.budgetPeriod)] ?? profiles[current];
  if (existing?.budgetId && existing.budgetPeriod === form.budgetPeriod && existing.budgetId !== profile.budgetId) return;
  if (!match && detailAccount(detail) !== account) return;
  const resolved = profiles[budgetProfilePeriodKey(detail.budgetItem, form.budgetPeriod)] ?? profiles[detail.budgetItem];
  if (resolved?.budgetId !== profile.budgetId || resolved?.budgetPeriod !== form.budgetPeriod) return;
  if (form.expenseDetailId === detail.id && form.budgetItem === detail.budgetItem) return;
  return {
    ...form,
    budgetItem: detail.budgetItem,
    budgetRecommendation: null,
    expenseDetailId: detail.id,
    operationExpenseDetail: detail.name,
    accountAllocations: form.accountAllocations.map(allocation => ({ ...allocation,
      accountTitle: match?.accountTitle ?? allocation.accountTitle, budgetItem: detail.budgetItem })),
  };
}
