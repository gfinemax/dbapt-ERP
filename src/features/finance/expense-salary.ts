import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { ResolutionFormState } from "./expense-resolution-types";
import { cleanExpenseSubject } from "./expense-resolution-display";
import { expenseProject, projectYear, standardProject } from "./expense-project";

export type SalaryRecipient = {
  name: string;
  title: string;
  rates: { effective: string; code: string }[];
};
type Options = Pick<ExpenseResolutionFormOptions, "salaryRecipients" | "expenseDetails" | "accountBudgetLinks">;

// Use a complete name in a payroll title. A similar spelling, a vendor or the
// payment amount cannot distinguish two employees or establish a recipient.
export function salaryName(subject: string, people: SalaryRecipient[] = []) {
  if (!people.length || !subject.includes("급여")) return;
  const title = cleanExpenseSubject(subject).replace(/\s+/g, "")
    .replace(/사후결의$/, "").replace(/^(?:\d{4}[-.](?:0[1-9]|1[012])|(?:\d{4}년)?(?:0?[1-9]|1[012])월분?)/, "");
  const matches = people.filter(p => {
    const name = p.name.replace(/\s+/g, "");
    if (!name) return false;
    return [name, name + p.title, p.title + name].some(who =>
      title === who + "급여" || title === who + "급여지급" || title === "급여(" + who + ")"
      || title === "급여지급(" + who + ")" || title === "급여" + who
      || (title.startsWith(who) && /^(?:0?[1-9]|1[012])월분?급여$/.test(title.slice(who.length))));
  });
  return matches.length === 1 ? matches[0].name : undefined;
}

export function syncSalarySubject(form: ResolutionFormState, options: Options, edited = false) {
  const row = form.accountAllocations[0];
  if (!row || !options.salaryRecipients?.length || form.resolutionType !== "SINGLE" || form.accountAllocations.length !== 1
    || form.creationSource !== "DIRECT" || form.approvalDocumentId || form.approvalRecordKind === "HISTORICAL"
    || form.budgetOverReason.trim() || !["GENERAL", "BANK_POST_APPROVAL"].includes(form.expenseKind)
    || (form.projectName && expenseProject(form) !== standardProject("일반운영", projectYear(form)))
    || (!edited && (row.salaryRecipientName || row.salaryRecipientDeferred || form.expenseDetailId))) return form;
  const payroll = ["급여", "사무직원 급여", "사무장 급여", "조합장 급여"].includes(row.accountTitle);
  if (!payroll && (!["", "미지정", "운영비", "인건비"].includes(row.accountTitle) || form.expenseDetailId
    || (form.budgetItem && !form.budgetItem.startsWith("예산 미편성")))) return form;
  const name = salaryName(form.subject, options.salaryRecipients);
  if (!name && !(edited && payroll && row.salaryRecipientName)) return form;
  return selectSalaryRecipient(form, options, name ?? "");
}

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

export function selectSalaryRecipient(form: ResolutionFormState, options: Options, name: string, defer = false): ResolutionFormState {
  if (form.resolutionType !== "SINGLE" || form.accountAllocations.length !== 1 || form.approvalDocumentId
    || form.approvalRecordKind === "HISTORICAL") return form;
  const detail = name ? salaryDetail(options, name, form.budgetPeriod) : undefined;
  const budgetItem = detail?.budgetItem ?? "";
  return { ...form, budgetItem, budgetRecommendation: null, expenseDetailId: detail?.id ?? "",
    operationExpenseDetail: detail?.name ?? "급여",
    accountAllocations: [{ ...form.accountAllocations[0], accountTitle: "급여", budgetItem,
      salaryRecipientName: detail ? name : undefined, salaryRecipientDeferred: !name && defer || undefined }] };
}
