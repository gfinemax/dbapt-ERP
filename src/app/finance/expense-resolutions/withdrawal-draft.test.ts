import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { expenseResolutionFixture } from "@/features/finance/expense-resolution-test-fixture";
import { revalidatePath } from "next/cache";
import { createWithdrawalDraftAction, refreshWithdrawalDraftsAction } from "./actions";

const db = vi.hoisted(() => ({
  pending: vi.fn(), guard: vi.fn(), existing: vi.fn(), next: vi.fn(), save: vi.fn(),
}));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: async () => ({ user_id: "author", organization_id: "org", display_name: "오학동", permissions: ["ADMIN"] }),
  assertExpenseRelatedRow: vi.fn(),
}));
vi.mock("@/features/finance/expense-pending-withdrawals", () => ({
  readPendingWithdrawals: db.pending, assertNoOtherBankResolution: db.guard,
}));
vi.mock("@/features/finance/expense-resolution-repository", () => ({
  getNextExpenseResolutionNoFromSupabase: db.next, upsertExpenseResolutionInSupabase: db.save,
}));
vi.mock("@/features/finance/expense-account-auto-link.server", () => ({ autoLinkExpenseAccounts: async () => null }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: () => ({ schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: db.existing }) }) }) }) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));

const draft = expenseResolutionFixture({
  expenseKind: "BANK_POST_APPROVAL", bankTransactionId: "bank-1", actualExpenseDate: "2026-12-10",
  vendorName: "통신사", reason: "인터넷", totalPaymentAmount: 30000, supplyAmount: 30000,
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db.pending.mockResolvedValue({ rows: [{
    id: "bank-1", sourceTransactionDate: "2026-12-10", counterparty: "통신사", description: "인터넷", withdrawalAmount: 30000,
  }] });
  db.existing.mockResolvedValue({ data: null });
  db.next.mockResolvedValue("지결-2026-0251");
  db.save.mockImplementation(async resolution => resolution);
});
afterEach(() => { vi.restoreAllMocks(); });

it("assigns the current number and authenticated author to a new draft only", async () => {
  const result = await createWithdrawalDraftAction(draft);
  expect(result).toMatchObject({ ok: true, draft: {
    id: "er_2026_0251", resolutionNo: "지결-2026-0251", author: "오학동", approvalStatus: "작성중", paymentStatus: "지급전",
  } });
  expect(db.pending).toHaveBeenCalledWith("org", true, "bank-1");
  expect(db.guard).toHaveBeenCalledWith("org", "er_2026_0251", ["bank-1"]);
  expect(db.save).toHaveBeenCalledWith(expect.anything(), null, expect.any(String));
  expect(revalidatePath).not.toHaveBeenCalled();
  await refreshWithdrawalDraftsAction();
  expect(revalidatePath).toHaveBeenCalledWith("/finance/exp");
  expect(revalidatePath).toHaveBeenCalledWith("/finance/bank-transactions");
});

it("never edits a resolution allocated by a concurrent save", async () => {
  db.existing.mockResolvedValue({ data: { id: "er_2026_0251" } });
  expect(await createWithdrawalDraftAction(draft)).toMatchObject({ ok: false, error: expect.stringContaining("번호") });
  expect(db.save).not.toHaveBeenCalled();
});

it("skips a source linked after the user opened the preview", async () => {
  db.pending.mockResolvedValue({ rows: [] });
  expect(await createWithdrawalDraftAction(draft)).toMatchObject({ ok: false, error: expect.stringContaining("이미 연결") });
  expect(db.save).not.toHaveBeenCalled();
});

it.each([{ totalPaymentAmount: 200 }, { actualExpenseDate: "2026-12-09" }, { vendorName: "다른 업체" },
  { approvalStatus: "승인대기" as const }, { paymentStatus: "지급완료" as const }, { subject: "" }])(
  "rejects a changed transaction or invalid draft %j", async change => {
    expect(await createWithdrawalDraftAction({ ...draft, ...change })).toMatchObject({ ok: false });
    expect(db.save).not.toHaveBeenCalled();
  },
);
