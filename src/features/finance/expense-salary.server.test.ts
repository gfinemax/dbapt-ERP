import { beforeEach, expect, it, vi } from "vitest";
import { listSalaryRecipients, verifySalaryDraft } from "./expense-salary.server";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import type { ReimbursementMember } from "./reimbursement-domain";

const { db, details } = vi.hoisted(() => ({ db: vi.fn(), details: vi.fn() }));
vi.mock("./expense-authorization", () => ({ expenseDb: db }));
vi.mock("./operating-budget-repository", () => ({ listOperatingExpenseDetails: details }));

const actor: ReimbursementMember = { user_id: "u", organization_id: "org", display_name: "담당자", active: true, permissions: ["ADMIN"] };
const budgetItem = "인건비>급여>직원";
const row = { id: "line", accountTitle: "급여", salaryRecipientName: "대상", amount: "1000", description: "", budgetItem };
const doc = expenseResolutionFixture({ accountAllocations: [row], representativeAccountTitle: "급여", budgetId: "staff",
  resolutionType: "SINGLE", approvalDocumentId: undefined, budgetMonth: "2026-07-01", budgetItem, expenseDetailId: "detail" });
const detail = { id: "detail", code: "LABOR-STAFF-SALARY", budgetId: "staff", name: "급여(직원)", status: "CONFIRMED", budgetItem };

beforeEach(() => {
  vi.clearAllMocks();
  details.mockResolvedValue([detail]);
  const data: Record<string, unknown> = {
    payroll_people: [{ id: "p", name: "대상", title: "이사" }],
    payroll_rates: [{ person: "p", effective: "2026-07-01", code: "LABOR-STAFF", gross: 1000 }],
    account_subjects: { id: "salary" }, budgets: { budget_code: "LABOR-STAFF" }, account_subject_budget_links: { budget_id: "staff" },
  };
  db.mockReturnValue({ schema: () => ({ from: (table: string) => ({
    data: data[table], select() { return this; }, eq(key: string, value: unknown) {
      if (key === "organization_id") expect(value).toBe("org");
      return this;
    }, single() { return this; },
  }) }) });
});

it("limits payroll choices to admins and excludes amounts and internal IDs", async () => {
  expect(await listSalaryRecipients({ ...actor, permissions: ["EXPENSE_EDIT"] })).toEqual([]);
  expect(db).not.toHaveBeenCalled();
  expect(await listSalaryRecipients(actor)).toEqual([{ name: "대상", title: "이사",
    rates: [{ effective: "2026-07-01", code: "LABOR-STAFF" }] }]);
});

it("checks the effective month and authoritative account instead of trusting the form", async () => {
  expect(await verifySalaryDraft(actor, { ...doc, correctedAccountSubjectId: "wrong" })).toMatchObject({
    correctedAccountSubjectId: "salary", operationExpenseDetail: detail.name,
  });
  await expect(verifySalaryDraft(actor, { ...doc, budgetMonth: "2026-06-01" })).rejects.toThrow("귀속월");
  await expect(verifySalaryDraft(actor, { ...doc, expenseDetailId: "chair" })).rejects.toThrow("귀속월");
  await expect(verifySalaryDraft(actor, { ...doc, subject:"대상 급여",
    accountAllocations:[{ ...row, salaryRecipientName:"다른사람" }] })).rejects.toThrow("건명과 급여 지급 대상자");
  await expect(verifySalaryDraft(actor, { ...doc, accountAllocations: [{ ...row, salaryRecipientName: undefined }] })).rejects.toThrow("지급 대상자");
});

it("keeps an unresolved draft unallocated", async () => {
  const unresolved = { ...doc, budgetId: undefined, expenseDetailId: undefined, budgetItem: "",
    accountAllocations: [{ ...row, salaryRecipientName: undefined, budgetItem: "" }] };
  expect((await verifySalaryDraft(actor, unresolved)).correctedAccountSubjectId).toBeUndefined();
  expect(db).not.toHaveBeenCalled();
});
