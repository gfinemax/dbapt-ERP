import { accountBudget } from "./expense-account-budget";
import { budgetProfilePeriodKey, resolveBudgetProfileById } from "./budget-profile-lookup";
import { createBankTransactionDraftFormState } from "./expense-resolution-form";
import { normalizeFinanceMonth } from "./expense-resolution-list";
import { resolveWithdrawalDraftClassification } from "./expense-withdrawal-draft";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import type { ExpenseResolutionFormOptions, WithdrawalDraftEdits } from "./expense-resolution-form-options";
import type { BudgetProfile } from "./expense-resolution-types";

type Profiles = Record<string, BudgetProfile>;

export async function prepareWithdrawalForm(source: BankTransactionResolutionCandidate, edits: WithdrawalDraftEdits,
  options: ExpenseResolutionFormOptions, nextNo: string, author: string, profiles: Profiles,
  pending: Map<string, Promise<Profiles>>, loadProfiles?: (month: string) => Promise<Profiles>) {
  const classification = resolveWithdrawalDraftClassification(source, edits, options);
  const { detail, accountTitle } = classification;
  const base = createBankTransactionDraftFormState(source, nextNo, author);
  const linked = !detail && edits.accountTitle ? accountBudget(accountTitle, base.budgetPeriod, options) : undefined;
  const budgetId = detail?.budgetId ?? linked?.budgetId;
  const budgetItem = detail?.budgetItem ?? linked?.budgetItem ?? "";
  const form = {
    ...base,
    subject: edits.subject.trim(),
    expenseDetailId: detail?.id ?? "",
    operationExpenseDetail: detail?.name ?? (accountTitle === "급여" ? "급여" : budgetItem),
    budgetItem,
    accountAllocations: base.accountAllocations.map(allocation => ({ ...allocation, accountTitle, budgetItem,
      salaryRecipientName: classification.salaryRecipientName })),
  };
  const month = normalizeFinanceMonth(form.budgetPeriod);
  if (loadProfiles && budgetId && month) {
    const request = pending.get(month) ?? loadProfiles(month);
    pending.set(month, request);
    profiles = await request.catch(() => {
      pending.delete(month);
      throw new Error("공식 예산을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
    });
  }
  const profile = month && resolveBudgetProfileById(budgetId, month, profiles);
  const selectedProfiles: Profiles = profile && profile.mappingStatus !== "POLICY_REVIEW"
    && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0)
    ? { [budgetProfilePeriodKey(form.budgetItem, month)]: profile }
    : {};
  return { form, selectedProfiles };
}
