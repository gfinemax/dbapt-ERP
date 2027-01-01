import { budgetProfilePeriodKey, isBudgetProfilePeriodKey } from "./budget-profile-lookup";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { BudgetProfile, ManagedExpenseResolution, ResolutionFormState } from "./expense-resolution-types";
import { expenseProject, projectYear, standardProject } from "./expense-project";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import { matchesDetailAccount } from "./vendor-classification";

type Options = Pick<ExpenseResolutionFormOptions, "expenseDetails" | "accountBudgetLinks">;

export function detailsForPeriod(details: OperatingExpenseDetail[], period: string) {
  return details.filter(d => !d.fiscalYear || d.fiscalYear === Number(period.slice(0, 4)));
}

// The server also returns the present month under plain names. Only expose the
// requested month's profiles to selectors, calculations and draft persistence.
export function profilesForPeriod(profiles: Record<string, BudgetProfile>, period: string) {
  if (!period) return profiles;
  const scoped: Record<string, BudgetProfile> = {};
  const prefix = budgetProfilePeriodKey("", period);
  for (const [key, value] of Object.entries(profiles)) {
    if (value.budgetPeriod !== period) continue;
    if (key.startsWith(prefix)) {
      scoped[key] = value;
      scoped[key.slice(prefix.length)] = value;
    } else if (!isBudgetProfilePeriodKey(key)) scoped[key] ??= value;
  }
  return scoped;
}

export function accountBudget(account: string, period: string, options: Options, profiles?: Record<string, BudgetProfile>) {
  if (!account.trim() || !period || account.trim() === "급여") return;
  const details = detailsForPeriod(options.expenseDetails, period);
  const links = new Set(options.accountBudgetLinks?.filter(l => l.accountTitle === account).map(l => l.budgetId));
  const budgets = profiles && Object.entries(profilesForPeriod(profiles, period))
    .filter(([key, p]) => !isBudgetProfilePeriodKey(key) && p.budgetId);
  const matches = details.filter(d => d.budgetId && (links.size ? links.has(d.budgetId) : matchesDetailAccount(account, d)));
  const candidates = budgets ? budgets.filter(([name, p]) => links.size ? links.has(p.budgetId!)
    : matches.length ? matches.some(d => d.budgetId === p.budgetId && d.budgetItem === name)
    : name.split(">").at(-1)?.trim() === account) : [];
  let budgetItem: string;
  let id: string | undefined;
  if (budgets) {
    if (candidates.length !== 1) return;
    const [name, profile] = candidates[0];
    if (profile.mappingStatus === "POLICY_REVIEW") return;
    budgetItem = name;
    id = profile.budgetId;
  } else {
    if (!matches.length || new Set(matches.map(d => d.budgetId)).size !== 1) return;
    budgetItem = matches[0].budgetItem;
    id = matches[0].budgetId;
  }
  const choices = matches.filter(d => d.budgetId === id && d.budgetItem === budgetItem);
  if (choices.length && choices.every(d => d.status !== "CONFIRMED")) return;
  const detail = choices.length === 1 && choices[0].status === "CONFIRMED" ? choices[0] : undefined;
  return { budgetId: id, budgetItem, detail };
}

export function changeAllocationAccount(form: ResolutionFormState, index: number, accountTitle: string,
  options: Options, profiles: Record<string, BudgetProfile>) {
  const allocation = form.accountAllocations[index];
  if (!allocation) return form;
  const match = accountBudget(accountTitle, form.budgetPeriod, options, profiles);
  const budgetItem = match?.budgetItem ?? (allocation.budgetItem === accountTitle && !Object.keys(profiles).length
    && !options.accountBudgetLinks?.length ? accountTitle : "");
  const accountAllocations = form.accountAllocations.map((row, i) =>
    i === index ? { ...row, accountTitle, budgetItem, salaryRecipientName: undefined, salaryRecipientDeferred: undefined } : row);
  return {
    ...form, accountAllocations, budgetRecommendation: null,
    ...(index === 0 ? {
      budgetItem, expenseDetailId: match?.detail?.id ?? "",
      operationExpenseDetail: match?.detail?.name ?? budgetItem.split(">").at(-1)?.trim() ?? "",
    } : {}),
  };
}

const salaryCodes = new Map([
  ["조합장 급여", "LABOR-CHAIR-SALARY"],
  ["사무장 급여", "LABOR-EXEC-SALARY"],
  ["사무직원 급여", "LABOR-STAFF-SALARY"],
]);

// Only derive a form value. Reading a draft must never reserve budget or write to the ledger.
export function restoreDraftBudget(form: ResolutionFormState, saved: ManagedExpenseResolution,
  options: Options, profiles: Record<string, BudgetProfile>) {
  if (saved.approvalStatus !== "작성중" || saved.budgetId || saved.correctedAccountSubjectId
    || form.approvalDocumentId || form.approvalRecordKind === "HISTORICAL" || form.budgetOverReason.trim()
    || form.expenseDetailId || form.resolutionType !== "SINGLE" || form.accountAllocations.length !== 1) return form;

  const row = form.accountAllocations[0];
  const account = row.accountTitle;
  if (!account || account === "급여" || !options.accountBudgetLinks?.some(link => link.accountTitle === account)) return form;
  const salary = salaryCodes.get(account);
  if (!salary) {
    return !saved.budgetItem && !form.budgetItem && account === form.operationExpenseDetail
      ? changeAllocationAccount(form, 0, account, options, profiles) : form;
  }

  // Imported salary drafts may carry a placeholder and a different detail label, e.g. 급여(직원).
  const year = projectYear(form);
  if (form.expenseKind !== "BANK_POST_APPROVAL" || form.creationSource !== "DIRECT" || form.expenseType !== "운영비"
    || !year || year !== form.budgetPeriod.slice(0, 4) || expenseProject(form) !== standardProject("일반운영", year)
    || saved.expenseDetailId || saved.representativeAccountTitle !== account
    || [saved.budgetItem, form.budgetItem, row.budgetItem].some(item => item && item !== "예산 미편성 > " + account)) return form;
  const match = accountBudget(account, form.budgetPeriod, options, profiles);
  if (!match?.detail || match.detail.code !== salary
    || !["", account, match.detail.name].includes(form.operationExpenseDetail)
    || !options.accountBudgetLinks.some(link => link.accountTitle === account && link.budgetId === match.budgetId)) return form;
  const profile = profiles[budgetProfilePeriodKey(match.budgetItem, form.budgetPeriod)] ?? profiles[match.budgetItem];
  if (profile?.mappingStatus !== "CONFIRMED" || profile.budgetId !== match.budgetId
    || profile.budgetPeriod !== form.budgetPeriod || !(profile.currentAnnualBudgetAmount > 0)) return form;
  return { ...form, budgetItem: match.budgetItem, expenseDetailId: match.detail.id, operationExpenseDetail: match.detail.name,
    budgetRecommendation: null, accountAllocations: [{ ...row, budgetItem: match.budgetItem }] };
}
