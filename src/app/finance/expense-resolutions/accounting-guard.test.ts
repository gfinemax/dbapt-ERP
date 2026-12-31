import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ guard: vi.fn(), schema: vi.fn(), record: vi.fn() }));
vi.mock("@/features/finance/accounting-workspace-repository", () => ({ assertLegacyVoucherEditable: mocks.guard }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ schema: mocks.schema }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: async () => ({ user_id: "user", organization_id: "org", display_name: "지급 담당자", permissions: ["PAY"] }),
  requireExpenseRecord: mocks.record,
}));
vi.mock("@/features/finance/expense-evidence-ocr.server", () => ({ extractExpenseEvidenceFile: vi.fn() }));
vi.mock("@/features/finance/expense-evidence-openai.server", () => ({ extractExpenseEvidenceWithOpenAI: vi.fn() }));
vi.mock("@/features/finance/expense-evidence-compression.server", () => ({ compressExpenseEvidenceFile: vi.fn() }));
import { transitionExpenseDisbursementAction } from "./actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue({});
});
it.each(["VOUCHER_CREATE", "VOUCHER_CONFIRM", "VOUCHER_CANCEL"] as const)("blocks managed %s before any legacy operation, original status or voucher write", async command => {
  mocks.guard.mockRejectedValueOnce(new Error("통합 전표관리에서 확인해주세요."));
  await expect(transitionExpenseDisbursementAction({ command, resolutionId: "original", idempotencyKey: "attempt", actorLabel: "forged", expectedPaymentStatus: "지급완료" })).rejects.toThrow("통합 전표관리");
  expect(mocks.guard).toHaveBeenCalledWith("original");
  expect(mocks.schema).not.toHaveBeenCalled();
});

it("routes integrated payments to the canonical payment workspace before creating a legacy operation", async () => {
  const query = {
    eq: vi.fn(),
    from: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "workflow" }, error: null }),
    select: vi.fn(),
  };
  query.from.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  mocks.schema.mockReturnValue(query);

  await expect(transitionExpenseDisbursementAction({
    command: "PAYMENT_COMPLETE",
    resolutionId: "integrated-resolution",
    idempotencyKey: "attempt",
    actorLabel: "forged",
    expectedPaymentStatus: "지급대기",
  })).rejects.toThrow("지급관리·수입지출 전표관리");

  expect(query.from).toHaveBeenCalledTimes(1);
  expect(query.from).toHaveBeenCalledWith("workflow_transactions");
  expect(mocks.guard).not.toHaveBeenCalled();
});

const review = { updatedAt: "v1", voucherNo: "지출-2026-AUTO-62", amount: 207000 };
const request = { command: "VOUCHER_CONFIRM", resolutionId: "feb", idempotencyKey: "key", actorLabel: "forged",
  expectedPaymentStatus: "지급완료", expectedVoucherStatus: "전표초안", expectedVoucherReview: review } as const;

function bankVoucher(status: string) {
  const resolution = { id: "feb", approvalStatus: "승인완료", paymentStatus: "지급완료", expenseKind: "BANK_POST_APPROVAL",
    voucherNo: review.voucherNo, voucherStatus: "전표초안", totalPaymentAmount: review.amount };
  mocks.record.mockResolvedValue({ resolution, updatedAt: "v1" });
  const query = {
    from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { id: "operation" } }),
    rpc: vi.fn().mockResolvedValueOnce({ data: { status } }),
  };
  mocks.schema.mockReturnValue(query);
  return { query, resolution };
}

it("rechecks proof before any bank voucher writes even for a direct confirmation request", async () => {
  const { query } = bankVoucher("증빙 미첨부");
  await expect(transitionExpenseDisbursementAction(request)).rejects.toThrow("증빙 미첨부");
  expect(query.rpc).toHaveBeenCalledExactlyOnceWith("expense_vat_preview", { p_org: "org", p_id: "feb" });
  expect(query.from).not.toHaveBeenCalledWith("vouchers");
  expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED" }));
});

it("rejects a document revised since the selection was reviewed", async () => {
  const { query } = bankVoucher("확인완료");
  await expect(transitionExpenseDisbursementAction({ ...request, expectedVoucherReview: { ...review, updatedAt: "old" } }))
    .rejects.toThrow("변경됐습니다");
  expect(query.rpc).not.toHaveBeenCalled();
});

it("uses the bank workflow for all four linked withdrawals and verifies the saved state", async () => {
  const { query, resolution } = bankVoucher("확인완료");
  query.rpc.mockImplementationOnce(async () => {
    mocks.record.mockResolvedValue({ resolution: { ...resolution, voucherStatus: "전표확정" } });
    return { data: { status: "전표 생성 완료", linked_count: 4, completed_count: 4 } };
  });
  await expect(transitionExpenseDisbursementAction(request)).resolves.toMatchObject({ voucherStatus: "전표확정" });
  expect(query.rpc).toHaveBeenLastCalledWith("auto_finalize_bank_expense_vouchers", {
    p_org: "org", p_resolution_id: "feb", p_actor: "user",
  });
  expect(query.from).not.toHaveBeenCalledWith("voucher_lines");
  expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ status: "COMPLETED" }));
});

it("reports incomplete linked withdrawals instead of claiming confirmation", async () => {
  const { query } = bankVoucher("확인완료");
  query.rpc.mockResolvedValueOnce({ data: { status: "확인 필요", linked_count: 4, completed_count: 3 } });
  await expect(transitionExpenseDisbursementAction(request)).rejects.toThrow("미확정");
});
