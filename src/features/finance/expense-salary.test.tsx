import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { accountBudget, changeAllocationAccount } from "./expense-account-budget";
import { createEditFormState } from "./expense-resolution-form";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { salaryDetail, selectSalaryRecipient } from "./expense-salary";
import SalaryField from "./expense-salary-field";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";

const codes = ["LABOR-CHAIR", "LABOR-EXEC", "LABOR-STAFF"];
const salaryRecipients = codes.map((code, index) => ({
  name: "담당" + index, title: ["조합장", "사무국장", "이사"][index], rates: [{ effective: "2026-01-01", code }],
}));
const options = {
  salaryRecipients,
  accountBudgetLinks: codes.map(budgetId => ({ budgetId, accountTitle: "급여" })),
  expenseDetails: codes.map((budgetId, index) => ({
    id: "detail" + index, name: "세목" + index, code: budgetId + "-SALARY", budgetId, fiscalYear: 2026,
    budgetItem: "인건비>급여>" + ["조합장", "상근임원", "직원"][index], status: "CONFIRMED" as const,
    quickExpenseEligible: false, groupName: "급여",
  })),
};
const row = { accountTitle: "급여", amount: "3500000", id: "a", budgetItem: "", description: "급여" };
const doc = expenseResolutionFixture({ resolutionType: "SINGLE", accountAllocations: [row], approvalDocumentId: undefined });
const form = { ...createEditFormState(doc), budgetPeriod: "2026-11" };

it.each([0, 1, 2])("preserves one debit and selects only the recipient's approved budget %i", i => {
  const chosen = selectSalaryRecipient(form, options, salaryRecipients[i].name);
  const detail = options.expenseDetails[i];
  expect(chosen).toMatchObject({ budgetItem: detail.budgetItem, expenseDetailId: detail.id,
    accountAllocations: [{ ...row, salaryRecipientName: salaryRecipients[i].name, budgetItem: detail.budgetItem }] });
  const reopened = createEditFormState({ ...doc, accountAllocations: chosen.accountAllocations });
  expect(reopened.accountAllocations).toEqual(chosen.accountAllocations);
  expect(selectSalaryRecipient(chosen, options, "")).toMatchObject({ budgetItem: "", expenseDetailId: "", accountAllocations: [row] });
  expect(changeAllocationAccount(chosen, 0, "통신비", options, {}).accountAllocations[0].salaryRecipientName).toBeUndefined();
});

it("uses the effective period and refuses unidentified, overlapping or unconfirmed matches", () => {
  const person = { ...salaryRecipients[0], rates: [...salaryRecipients[0].rates, { effective: "2026-09-01", code: codes[1] }] };
  const revised = { ...options, salaryRecipients: [person] };
  expect(salaryDetail(revised, person.name, "2026-08")?.budgetId).toBe(codes[0]);
  expect(salaryDetail(revised, person.name, "2026-09")?.budgetId).toBe(codes[1]);
  expect(salaryDetail(revised, person.name, "2027-01")).toBeUndefined();
  expect(salaryDetail({ ...options, salaryRecipients: [person,person] }, person.name, form.budgetPeriod)).toBeUndefined();
  expect(salaryDetail({ ...options, accountBudgetLinks: [] }, person.name, form.budgetPeriod)).toBeUndefined();
  expect(salaryDetail({ ...options, expenseDetails: [{...options.expenseDetails[0], status: "POLICY_REVIEW"}] },
    person.name, form.budgetPeriod)).toBeUndefined();
  expect(accountBudget("급여", form.budgetPeriod, { ...options, accountBudgetLinks: options.accountBudgetLinks.slice(0,1) })).toBeUndefined();
});

it("chooses the recipient explicitly in the editor and leaves the bank description alone", () => {
  const replace = vi.fn();
  render(<SalaryField form={form} options={options as ExpenseResolutionFormOptions} replace={replace} />);
  fireEvent.change(screen.getByLabelText("급여 지급 대상자"), { target: { value: "담당2" } });
  expect(replace).toHaveBeenCalledWith(expect.objectContaining({ expenseDetailId: "detail2", reason: form.reason }));
});
