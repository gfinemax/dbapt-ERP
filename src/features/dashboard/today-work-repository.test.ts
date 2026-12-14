import { beforeEach, expect, it, vi } from "vitest";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import { loadFinanceWork } from "./today-work-repository";

const mocks = vi.hoisted(() => ({
  payments: vi.fn(), schema: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  or: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn(),
}));
vi.mock("@/features/finance/reimbursement-repository", () => ({ reimbursementDb: () => mocks }));
vi.mock("@/features/finance/fund-payment-repository", () => ({ loadPaymentWorkspace: mocks.payments }));
const viewer: ReimbursementMember = {
  active: true, user_id: "user", organization_id: "org", display_name: "담당자", permissions: ["PAY"],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.payments.mockResolvedValue({ transactions: [], eligibility: [] });
});

it("restricts returned expense resolutions to the bound author and paginates the full result", async () => {
  const rejected = { approval_status: "반려", binding: { author_user_id: "other" } };
  mocks.range.mockResolvedValueOnce({ data: Array(500).fill(rejected) }).mockResolvedValueOnce({
    data: [{ ...rejected, id: "own", binding: { author_user_id: "user" } }, { id: "payment", approval_status: "승인완료" }],
  });
  const work = await loadFinanceWork(viewer);
  expect(mocks.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(mocks.is).toHaveBeenCalledWith("deleted_at", null);
  expect(mocks.range).toHaveBeenLastCalledWith(500, 999);
  expect(work.resolutions.map(r => r.id)).toEqual(["own", "payment"]);
  expect(work.unavailable).toEqual([]);
});

it("avoids organization finance reads for a personal account", async () => {
  await loadFinanceWork({ ...viewer, permissions: [] });
  expect(mocks.payments).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
});

it("reports a failed payment lookup separately from the inbox", async () => {
  mocks.payments.mockRejectedValueOnce(new Error("offline"));
  mocks.range.mockResolvedValueOnce({ data: [] });
  const work = await loadFinanceWork(viewer);
  expect(work.payments).toBeNull();
  expect(work.unavailable).toContain("지출 분류·지급");
});
