import { beforeEach, expect, it, vi } from "vitest";
import { linkExpenseDebit, loadBankVoucherReview } from "./voucher-review";

const mocks = vi.hoisted(() => ({ record: vi.fn(), from: vi.fn(), save: vi.fn() }));
vi.mock("@/features/finance/bank-transaction-repository", () => ({ saveBankTransactionReview: mocks.save }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseRecord: mocks.record,
  expenseDb: () => ({ schema: () => ({ from: mocks.from, rpc: async () => ({ data: null }) }) }),
}));

function table(data: unknown[], error: unknown = null) {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data, error }), in: vi.fn().mockResolvedValue({ data, error }),
    maybeSingle: vi.fn().mockResolvedValue({ data: data[0] ?? null, error }),
  };
}
const actor = { active: true, organization_id: "org", permissions: ["APPROVE"] };
const resolution = { id: "r", expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인완료" };

beforeEach(() => {
  mocks.record.mockReset().mockResolvedValue({ actor, resolution });
  mocks.from.mockReset();
  mocks.save.mockReset();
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

it("resolves each credit by the actual withdrawal account without using the travel debit", async () => {
  mocks.record.mockResolvedValue({ actor, resolution: {
    ...resolution, approvalStatus: "승인대기", bankTransactionId: "a", expenseItems: [{ bankTransactionId: "b" }],
  } });
  const banks = table([
    { bank_account_id: "mg", withdrawal_amount: 15800, confirmed_account_subject_id: "travel" },
    { bank_account_id: "cu", withdrawal_amount: 1000, confirmed_account_subject_id: "travel" },
  ]);
  const links = table([{ bank_account_id: "mg", account_subject_id: "mg-deposit" },
    { bank_account_id: "cu", account_subject_id: "cu-deposit" }]);
  const subjects = table([{ id: "travel", name: "여비교통비" }, { id: "mg-deposit", name: "새마을금고 보통예금" },
    { id: "cu-deposit", name: "신협 보통예금" }]);
  mocks.from.mockReturnValueOnce(banks).mockReturnValueOnce(links).mockReturnValueOnce(subjects);
  expect(await loadBankVoucherReview("r")).toMatchObject({
    missingDebit: false, missingCredit: false, debitNames: ["여비교통비"], creditNames: ["새마을금고 보통예금", "신협 보통예금"],
  });
  expect(links.in).toHaveBeenCalledWith("bank_account_id", ["mg", "cu"]);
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

const access = {
  actor: { ...actor, permissions: ["ADMIN"], user_id: "chair" },
  binding: { version: 7, steps: [{ order: 1, approver_user_id: "chair" }] },
  resolution: {
    ...resolution, approvalStatus: "승인대기", resolutionNo: "DOC-36", bankTransactionId: "t", expenseItems: [],
    approvalLine: [{ status: "결재대기" }], budgetId: "budget", representativeAccountTitle: "복리후생비(식대)",
  },
};
const withdrawal = {
  id: "t", description: "식당", transacted_at: "2026-02-02", bank_account_id: "cash", withdrawal_amount: 48000,
  classification_status: "UNREVIEWED", confirmed_account_subject_id: null, uploaded_account_title: "복리후생비(식대)",
};
const input = { transactionId: "t", accountId: "meal", resolutionId: "r", version: 7, amount: 48000 };

it("shows distinct budget and exact-name candidates without saving either", async () => {
  mocks.record.mockResolvedValue(access);
  const choices = table([{ id: "meal", name: "복리후생비(식대)", code: "MEAL" }, { id: "general", name: "복리후생비", code: "GEN" }]);
  const links = { ...table([]), data: [{ account_subject_id: "general" }], error: null };
  mocks.from.mockReturnValueOnce(table([withdrawal])).mockReturnValueOnce(table([]))
    .mockReturnValueOnce(choices).mockReturnValueOnce(links);
  const review = await loadBankVoucherReview("r");
  expect(review).toMatchObject({ state: "accounts", missingDebit: true, selection: {
    version: 7, withdrawals: [{ id: "t", amount: 48000, candidates: [
      { id: "meal", reason: "결의서 명칭 일치 · 통장 분류 일치" }, { id: "general", reason: "예산 연결" },
    ] }],
  } });
  expect(links.eq).toHaveBeenCalledWith("budget_id", "budget");
  expect(links.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("uses only transaction-specific recommendations on a resolution covering multiple withdrawals", async () => {
  mocks.record.mockResolvedValue({ ...access, resolution: { ...access.resolution, expenseItems: [{ bankTransactionId: "t2" }] } });
  mocks.from.mockReturnValueOnce(table([withdrawal, {
    ...withdrawal, id: "t2", transacted_at: "2026-02-03", uploaded_account_title: null,
    classification_status: "RECOMMENDED", recommended_account_subject_id: "general",
  }])).mockReturnValueOnce(table([])).mockReturnValueOnce(table([
    { id: "meal", name: "복리후생비(식대)", code: "MEAL" }, { id: "general", name: "복리후생비", code: "GEN" },
  ]));
  expect(await loadBankVoucherReview("r")).toMatchObject({ state: "accounts", selection: { withdrawals: [
    { id: "t", description: "2026-02-02 · 식당", candidates: [{ id: "meal", reason: "통장 분류 일치" }] },
    { id: "t2", description: "2026-02-03 · 식당", candidates: [{ id: "general", reason: "은행거래 추천" }] },
  ] } });
  expect(mocks.from).not.toHaveBeenCalledWith("account_subject_budget_links");
});

it("uses the signed-in admin and only confirms the selected bank transaction, preserving its note", async () => {
  mocks.record.mockResolvedValue(access);
  const subject = table([{ id: "meal" }]);
  const bank = table([{ ...withdrawal, classification_note: "기존 메모" }]);
  mocks.from.mockReturnValueOnce(subject).mockReturnValueOnce(bank);
  mocks.save.mockResolvedValue({ transaction_id: "t", account_subject_id: "meal", classification_status: "CONFIRMED" });
  expect(await linkExpenseDebit(input)).toEqual({ ok: true });
  for (const query of [bank, subject]) expect(query.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(subject.eq).toHaveBeenCalledWith("is_active", true);
  expect(subject.eq).toHaveBeenCalledWith("subject_type", "지출");
  expect(subject.eq).toHaveBeenCalledWith("normal_balance", "차변");
  expect(mocks.save).toHaveBeenCalledWith("org", "chair", {
    action: "CONFIRM", ruleScope: "SINGLE", transactionId: "t", accountSubjectId: "meal", adminNote: "기존 메모",
  });
});

it("rejects an unrelated transaction, stale document, wrong actor, or insufficient permission", async () => {
  mocks.record.mockResolvedValue(access);
  expect((await linkExpenseDebit({ ...input, transactionId: "other" })).ok).toBe(false);
  expect((await linkExpenseDebit({ ...input, version: 6 })).ok).toBe(false);
  mocks.record.mockResolvedValueOnce({ ...access, actor: { ...access.actor, user_id: "other" } });
  expect((await linkExpenseDebit(input)).ok).toBe(false);
  mocks.record.mockResolvedValueOnce({ ...access, actor: { ...access.actor, permissions: ["APPROVE"] } });
  expect((await linkExpenseDebit(input)).ok).toBe(false);
  mocks.record.mockResolvedValueOnce({ ...access, resolution: { ...access.resolution, approvalStatus: "승인완료" } });
  expect((await linkExpenseDebit(input)).ok).toBe(false);
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([{ confirmed_account_subject_id: "already" }, { classification_status: "EXCLUDED" }, { withdrawal_amount: 1 }])(
  "stops when the original withdrawal has changed: %o", async change => {
    mocks.record.mockResolvedValue(access);
    mocks.from.mockReturnValueOnce(table([{ id: "meal" }])).mockReturnValueOnce(table([{ ...withdrawal, ...change }]));
    expect((await linkExpenseDebit(input)).ok).toBe(false);
    expect(mocks.save).not.toHaveBeenCalled();
  },
);
