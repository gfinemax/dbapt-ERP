import { beforeEach, expect, it, vi } from "vitest";
import { classifyVendorDrafts } from "./vendor-actions";

const db = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn(), refresh: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: db.actor, expenseDb: () => ({ schema: () => ({ rpc: db.rpc }) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: db.refresh }));

const range = { from: "2026-01-01", through: "2026-12-31" };
const rows = ["a", "b"].map(id => ({
  id, version: 3, updatedAt: "2026-12-01T00:00:00.000Z", referenceDate: "2027-01-01",
  vendor: "초록애", accountTitle: "복리후생비", budgetId: "budget", detailId: "meal", remember: true,
}));
const issue = { id: "b", reason: "통장 원본의 확정 계정을 확인해 주세요." };

beforeEach(() => {
  vi.resetAllMocks();
  db.actor.mockResolvedValue({ user_id: "writer", organization_id: "org", active: true, display_name: "오학동", permissions: ["ACCOUNTING"] });
});

it("keeps the original scope, fiscal year and revision, and revalidates after partial success", async () => {
  const data = { count: 1, issues: [issue], skippedRules: 1 };
  db.rpc.mockResolvedValue({ data });
  expect(await classifyVendorDrafts(range, rows, ["other"])).toEqual(data);
  expect(db.actor).toHaveBeenCalledWith("MANAGE");
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("classify_vendor_drafts_checked", {
    p_org: "org", p_actor: "writer", p_from: range.from, p_through: range.through,
    p_expected: rows, p_excluded: ["other"],
  });
  expect(db.refresh).toHaveBeenCalledWith("/finance/expense-resolutions");
});

it("returns specific reasons for a fully blocked selection without invalidating caches", async () => {
  const data = { count: 0, issues: [issue], skippedRules: 1 };
  db.rpc.mockResolvedValue({ data });
  expect(await classifyVendorDrafts(range, rows.slice(1), [])).toEqual(data);
  expect(db.refresh).not.toHaveBeenCalled();
});

it("fails closed for unknown ids, duplicate failures, wrong totals and infrastructure errors", async () => {
  for (const data of [
    { count: 1, issues: [{ ...issue, id: "foreign" }], skippedRules: 0 },
    { count: 0, issues: [issue, issue], skippedRules: 0 },
    { count: 2, issues: [issue], skippedRules: 0 },
    null,
  ]) {
    db.rpc.mockResolvedValueOnce(data ? { data } : { error: { message: "internal" } });
    expect(await classifyVendorDrafts(range, rows, [])).toEqual({ error: expect.stringMatching(/다시 검증/) });
  }
  expect(db.refresh).not.toHaveBeenCalled();
});

it("rejects duplicates, exclusions and non-writers before calling the database", async () => {
  await expect(classifyVendorDrafts(range, [rows[0], rows[0]], [])).rejects.toThrow();
  await expect(classifyVendorDrafts(range, rows, ["b"])).rejects.toThrow();
  db.actor.mockResolvedValueOnce({ active: true, display_name: "reader", permissions: ["APPROVE"] });
  await expect(classifyVendorDrafts(range, rows, [])).rejects.toThrow();
  expect(db.rpc).not.toHaveBeenCalled();
});
