import { beforeEach, expect, it, vi } from "vitest";
import { loadBankVoucherReview } from "./voucher-review";

const mocks = vi.hoisted(() => ({ record: vi.fn(), from: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseRecord: mocks.record,
  expenseDb: () => ({ schema: () => ({ from: mocks.from }) }),
}));

function table(data: unknown[], error: unknown = null) {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data, error }), in: vi.fn().mockResolvedValue({ data, error }),
  };
}
const actor = { active: true, organization_id: "org", permissions: ["APPROVE"] };
const resolution = { id: "r", expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인완료" };

beforeEach(() => {
  mocks.record.mockReset().mockResolvedValue({ actor, resolution });
  mocks.from.mockReset();
});

it("reads committed vouchers for the authorized organization and derives the missing side from the journal", async () => {
  const vouchers = table([
    { id: "v1", voucher_no: "AUTO-1", approval_status: "승인대기", lines: [
      { debit_amount: "2750", credit_amount: "0", account_subject_id: null },
      { debit_amount: "0", credit_amount: "2750", account_subject_id: "bank" },
    ] },
    { id: "v2", voucher_no: "AUTO-2", approval_status: "승인완료", lines: [
      { debit_amount: 100, credit_amount: 0, account_subject_id: "travel" },
      { debit_amount: 200, credit_amount: 0, account_subject_id: "supplies" },
      { debit_amount: 0, credit_amount: 300, account_subject_id: "bank" },
    ] },
  ]);
  mocks.from.mockReturnValue(vouchers);
  expect(await loadBankVoucherReview("r")).toEqual({ state: "vouchers", vouchers: [
    { id: "v1", number: "AUTO-1", confirmed: false, amount: 2750, missingDebit: true, missingCredit: false },
    { id: "v2", number: "AUTO-2", confirmed: true, amount: 300, missingDebit: false, missingCredit: false },
  ] });
  expect(mocks.record).toHaveBeenCalledWith("r");
  expect(mocks.from).toHaveBeenCalledWith("vouchers");
  expect(vouchers.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(vouchers.eq).toHaveBeenCalledWith("expense_resolution_id", "r");
  expect(vouchers.is).toHaveBeenCalledWith("deleted_at", null);
});

it("checks the actual withdrawal accounts and rejects inactive subjects before approval", async () => {
  mocks.record.mockResolvedValue({ actor, resolution: {
    ...resolution, approvalStatus: "승인대기", bankTransactionId: "a",
    expenseItems: [{ bankTransactionId: "a" }, { bankTransactionId: "b" }],
  } });
  const banks = table([
    { bank_account_id: "cash", confirmed_account_subject_id: "travel" },
    { bank_account_id: "cash", confirmed_account_subject_id: "inactive" },
  ]);
  const links = table([{ bank_account_id: "cash", account_subject_id: "credit" }]);
  const subjects = table([{ id: "travel" }, { id: "credit" }]);
  mocks.from.mockReturnValueOnce(banks).mockReturnValueOnce(links).mockReturnValueOnce(subjects);
  expect(await loadBankVoucherReview("r")).toEqual({ state: "accounts", missingDebit: true, missingCredit: false });
  expect(banks.in).toHaveBeenCalledWith("id", ["a", "b"]);
  expect(subjects.eq).toHaveBeenCalledWith("is_active", true);
  for (const query of [banks, links, subjects]) expect(query.eq).toHaveBeenCalledWith("organization_id", "org");
});

it("distinguishes empty ledger results from errors without exposing internal errors", async () => {
  mocks.from.mockReturnValueOnce(table([])).mockReturnValueOnce(table([], { message: "internal" }));
  expect(await loadBankVoucherReview("r")).toEqual({ state: "unlinked" });
  expect(await loadBankVoucherReview("r")).toEqual({ state: "unavailable" });
});

it("does not disclose voucher information to an expense editor without inbox permissions", async () => {
  mocks.record.mockResolvedValue({ actor: { ...actor, permissions: ["EXPENSE_EDIT"] }, resolution });
  expect(await loadBankVoucherReview("r")).toEqual({ state: "unavailable" });
  expect(mocks.from).not.toHaveBeenCalled();
});
