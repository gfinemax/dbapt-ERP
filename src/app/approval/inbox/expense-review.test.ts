import { beforeEach, describe, expect, it, vi } from "vitest";
import { expenseResolutionFixture } from "@/features/finance/expense-resolution-test-fixture";
import { loadReviewDocument, loadReviewQueue } from "./expense-review";

const { actor, candidates, detail } = vi.hoisted(() => ({
  actor: { user_id: "reviewer", active: true, organization_id: "org", permissions: ["APPROVE"] },
  candidates: vi.fn(), detail: vi.fn(),
}));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: async () => actor }));
vi.mock("@/features/finance/expense-resolution-repository", () => ({
  listExpenseApprovalInboxCandidatesFromSupabase: candidates,
  getExpenseResolutionDetailFromSupabase: detail,
}));

const step = { role: "회계검토", approver: "회계 담당", order: 1 };
const pending = expenseResolutionFixture({
  approvalStatus: "승인대기", currentApprover: "회계 담당 회계검토",
  approvalLine: [{ ...step, status: "결재대기" }, { role: "최종결재", approver: "결재자", status: "대기", order: 2 }],
  authorization: { author_user_id: "writer", version: 1, steps: [
    { order: 1, approver_user_id: "reviewer", legacy_step: step },
  ] },
});

describe("expense review queue", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("returns only summaries of eligible assignments across page boundaries", async () => {
    candidates.mockResolvedValue([
      ...Array.from({ length: 47 }, (_, i) => ({ ...pending, id: String(i), resolutionNo: "지결-" + (101 + i) })),
      { ...pending, id: "own", authorization: { ...pending.authorization, author_user_id: "reviewer" } },
      { ...pending, id: "final", approvalStatus: "승인완료" },
      { ...pending, id: "voucher", voucherNo: "전표-123" },
    ]);
    const rows = await loadReviewQueue();
    expect(candidates).toHaveBeenCalledWith(actor);
    expect(rows).toHaveLength(47);
    expect(rows.at(-1)?.id).toBe("46");
    expect(rows[0]).not.toHaveProperty("reason");
    expect(rows[0]).not.toHaveProperty("authorization");
  });

  it("rechecks the current assignment when switching to another document", async () => {
    detail.mockResolvedValueOnce(pending).mockResolvedValueOnce({ ...pending, approvalStatus: "승인완료" });
    expect(await loadReviewDocument(pending.id)).toEqual(pending);
    expect(detail).toHaveBeenCalledWith(pending.id, actor);
    await expect(loadReviewDocument(pending.id)).rejects.toThrow(/현재 보완할 수 없는/);
  });
});
