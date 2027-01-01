import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { ResolutionFormState } from "./expense-resolution-types";

export type SalaryRecipient = {
  name: string;
  title: string;
  rates: { effective: string; code: string }[];
};
type Options = Pick<ExpenseResolutionFormOptions, "salaryRecipients" | "expenseDetails" | "accountBudgetLinks">;

export function salaryDetail(options: Options, name: string, period: string) {
  const people = options.salaryRecipients?.filter(p => p.name === name);
  if (people?.length !== 1 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return;
  const rates = people[0].rates.filter(r => r.effective.slice(0, 7) <= period)
    .sort((a, b) => b.effective.localeCompare(a.effective));
  const rate = rates[0];
  if (!rate || rates[1]?.effective === rate.effective || !/^LABOR-(CHAIR|EXEC|STAFF)$/.test(rate.code)) return;
  const details = options.expenseDetails.filter(d => d.fiscalYear === Number(period.slice(0, 4))
    && d.code === rate.code + "-SALARY" && d.status === "CONFIRMED" && d.budgetId
    && options.accountBudgetLinks?.some(link => link.accountTitle === "급여" && link.budgetId === d.budgetId));
  return details.length === 1 ? details[0] : undefined;
}

export function selectSalaryRecipient(form: ResolutionFormState, options: Options, name: string): ResolutionFormState {
  if (form.resolutionType !== "SINGLE" || form.accountAllocations.length !== 1 || form.approvalDocumentId
    || form.approvalRecordKind === "HISTORICAL") return form;
  const detail = name ? salaryDetail(options, name, form.budgetPeriod) : undefined;
  const budgetItem = detail?.budgetItem ?? "";
  return { ...form, budgetItem, budgetRecommendation: null, expenseDetailId: detail?.id ?? "",
    operationExpenseDetail: detail?.name ?? "급여",
    accountAllocations: [{ ...form.accountAllocations[0], accountTitle: "급여", budgetItem,
      salaryRecipientName: detail ? name : undefined }] };
}
