import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { accountBudget, changeAllocationAccount } from "./expense-account-budget";
import { createEditFormState } from "./expense-resolution-form";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { salaryDetail, salaryName, selectSalaryRecipient, syncSalarySubject } from "./expense-salary";
import { prepareWithdrawalForm } from "./expense-withdrawal-form";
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

const roster = { ...options, salaryRecipients: salaryRecipients.map((person, i) =>
  ({ ...person, name: ["안동연", "오학동", "장현제"][i] })) };

it.each([["장현제 급여", 2], ["11월 장현제급여", 2], ["2026-12-25 오학동 급여 사후결의", 1],
  ["급여지급(장현제)", 2], ["2026-09 안동연 조합장 급여", 0], ["오학동 12월 급여", 1]] as const)(
  "matches the registered name in %s and uses the budget period", (subject, index) => {
    const linked = syncSalarySubject({ ...form, subject }, roster);
    expect(linked.accountAllocations[0]).toMatchObject({ accountTitle:"급여", salaryRecipientName:roster.salaryRecipients[index].name,
      budgetItem:options.expenseDetails[index].budgetItem });
    expect(linked.expenseDetailId).toBe("detail" + index);
  });

it("does not use an amount, loan description, spelling guess, duplicate or multiple names", () => {
  for (const subject of ["급여", "9월급여", "미지급 급여", "장현재급여", "장이사급여차용금", "장현제 급여 차입금 상환", "안동연 장현제 급여"]) {
    expect(salaryName(subject, roster.salaryRecipients)).toBeUndefined();
  }
  expect(salaryName("오학동 급여", [...roster.salaryRecipients, roster.salaryRecipients[1]])).toBeUndefined();
});

it("changes or clears a previous link without changing unrelated accounts, projects or explicit deferrals", () => {
  const staff = syncSalarySubject({ ...form, subject:"장현제 급여" }, roster);
  const exec = syncSalarySubject({ ...staff, subject:"오학동 급여" }, roster, true);
  expect(exec.expenseDetailId).toBe("detail1");
  expect(syncSalarySubject({ ...exec, subject:"9월 급여" }, roster, true)).toMatchObject({
    expenseDetailId:"", budgetItem:"", accountAllocations:[{ salaryRecipientName:undefined, budgetItem:"" }] });
  const deferred = selectSalaryRecipient(staff, roster, "", true);
  expect(syncSalarySubject(deferred, roster)).toBe(deferred);
  for (const restricted of [{ approvalDocumentId:"doc" }, { projectName:"2026년 정기총회" },
    { accountAllocations:[{...row,accountTitle:"차입금상환"}] }, { accountAllocations:[row,row] }]) {
    const input = { ...form, subject:"장현제 급여", ...restricted };
    expect(syncSalarySubject(input, roster, true)).toBe(input);
  }
});

it("persists the same recipient in the bank withdrawal draft without modifying the source", async () => {
  const source = { sourceTransactionDate:"2026-09-23", description:"9월급여", withdrawalAmount:2000000, id:"bank" } as Parameters<typeof prepareWithdrawalForm>[0];
  const result = await prepareWithdrawalForm(source, { subject:"장현제 급여" }, roster as ExpenseResolutionFormOptions,
    "지결-2026-0203", "작성자", {}, new Map());
  expect(result.form).toMatchObject({ subject:"장현제 급여", reason:"9월급여", expenseDetailId:"detail2",
    budgetPeriod:"2026-09", accountAllocations:[{salaryRecipientName:"장현제", accountTitle:"급여"}] });
});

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
