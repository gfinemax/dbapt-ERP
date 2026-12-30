import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { expenseResolutionFixture } from "@/features/finance/expense-resolution-test-fixture";
import { prepareActionableDrafts, previewActionableDrafts } from "./draft-preview";

const { prepare, db, actor, rpc } = vi.hoisted(() => ({ prepare: vi.fn(), db: vi.fn(), actor: vi.fn(), rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: db }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: actor, expenseDb: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("../expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare }));

const viewer = { active: true, display_name: "오학동", organization_id: "org", user_id: "author", permissions: ["ADMIN"] };
const search = { sort: "expense_date_asc" as const, month: "2025-10", query: "쿠팡", attention: "evidence" as const };
const date = "2025-10-28";
const updatedAt = "2025-10-29T00:00:00+00:00";
const binding = { author_user_id: "author", version: 3, steps: [] };
const drafts = Array.from({ length: 53 }, (_, i) => ({
  ...expenseResolutionFixture({ id: String(i), resolutionNo: "지결-" + i, actualExpenseDate: date,
    expenseKind: "BANK_POST_APPROVAL", vendorName: i === 1 ? "다른 거래처" : "쿠팡", totalPaymentAmount: 3000 }),
  updated_at: updatedAt, binding: i === 2 ? { ...binding, author_user_id: "other" } : binding,
}));
const calls: URL[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  actor.mockResolvedValue(viewer);
  rpc.mockResolvedValue({ data: [] });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "preview-test" },
    global: { fetch: async input => {
      const url = new URL(String(input));
      calls.push(url);
      const ids = url.searchParams.get("id")?.slice(4, -1).split(",");
      return Response.json(ids ? drafts.filter(row => ids.includes(row.id)).reverse() : drafts);
    } },
  }));
  prepare.mockResolvedValue({ date, prepared: 0, rows: [...drafts, { id: "unrelated" }].map(({ id }) => ({
    id, state: id === "3" ? "BUDGET_SHORTAGE" : "READY", version: 3, date, updatedAt: id === "4" ? "changed" : updatedAt,
  })) });
});

it("applies the actionable query across pages, then intersects the detail filters, ownership and verified versions", async () => {
  const result = await previewActionableDrafts({ search, filters: { vendor: "쿠팡" } });
  expect(actor).toHaveBeenCalledWith("MANAGE");
  const params = calls[0].searchParams;
  expect(params.get("own.author_user_id")).toBe("eq.author");
  expect(params.getAll("or").join()).toContain("쿠팡");
  expect(params.getAll("or").join()).toContain("evidenceAttached");
  expect(params.getAll("actual_expense_date")).toEqual(["gte.2025-10-01", "lt.2025-11-01"]);
  expect(calls.filter(url => url.searchParams.has("id"))).toHaveLength(2);
  expect(prepare).toHaveBeenCalledExactlyOnceWith({ from: date, through: date });
  expect(result.groups[0].rows.map(row => row.id)).toEqual(drafts.filter((_, i) => ![1, 2, 3, 4].includes(i)).map(row => row.id));
  expect(result.skipped.map(row => row.reason)).toEqual(["다른 작성자의 문서", "예산 조정 필요", "문서 변경 또는 연결 상태 확인 필요"]);
});

it("never widens a selected set, even if a selected item no longer matches", async () => {
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["52"] });
  expect(result.groups[0].rows.map(row => row.id)).toEqual(["52"]);
  await expect(previewActionableDrafts({ search, filters: {}, selectedIds: ["missing"] })).rejects.toThrow("선택한 문서");
  expect(prepare).toHaveBeenCalledTimes(1);
});

it("rejects ineligible users before reading any documents", async () => {
  actor.mockResolvedValue({ ...viewer, display_name: "다른 관리자" });
  await expect(previewActionableDrafts({ search, filters: {} })).rejects.toThrow("상신 권한");
  expect(db).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});


const route = { id: "0", version: 3, updatedAt, referenceDate: date, repairRoute: true, choice: null };
const range = { from: date, through: date };
it("separates repair candidates from prior approvals and annual budget adjustments", async () => {
  rpc.mockResolvedValue({ data: [route, { id: "1", prior: true }] });
  prepare.mockResolvedValue({ date, rows: [
    { id: "0", state: "RECORD_REVIEW", version: 3, updatedAt, date },
    { id: "1", state: "READY", version: 3, updatedAt, date },
    { id: "3", state: "BUDGET_SHORTAGE", budget: { id: "budget" }, version: 3, updatedAt, date },
  ], shortages: [{ budgetId: "budget" }, { budgetId: "unrelated" }] });
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0", "1", "3"] });
  expect(result.groups[0].repairs.map(row => row.plan)).toEqual([route]);
  expect(result.groups[0].rows).toHaveLength(0);
  expect(result.groups[0].shortages).toEqual([{ budgetId: "budget" }]);
  expect(result.skipped.map(row => row.reason)).toEqual(["기존 상신·결재 이력 확인 필요","예산 조정 필요"]);
  expect(rpc).toHaveBeenCalledWith("cleanup_bank_drafts", expect.objectContaining({ p_actor: viewer.user_id, p_org: viewer.organization_id, p_expected: null }));
});

it("prepares only a repaired draft at the exact returned version and never submits it", async () => {
  rpc.mockResolvedValue({ data: [{ id: "0", version: 4, updatedAt: "new" }] });
  prepare.mockResolvedValue({ date, rows: ["0","other"].map(id => ({ id, state: "PREPARE", version: 4, updatedAt: "new" })) });
  expect(await prepareActionableDrafts(range, [route], [], ["outside"])).toEqual({ cleaned: 1, prepared: 1 });
  expect(rpc).toHaveBeenCalledWith("cleanup_bank_drafts", expect.objectContaining({ p_expected: [route] }));
  expect(prepare).toHaveBeenLastCalledWith(range, [{ id: "0", version: 4, updatedAt: "new", referenceDate: date }], undefined, ["outside"]);
  rpc.mockResolvedValue({ data: [{ id: "0", version: 4, updatedAt: "stale" }] });
  expect(await prepareActionableDrafts(range, [route], [], [])).toEqual({ cleaned: 1, prepared: 0 });
  expect(prepare).toHaveBeenCalledTimes(3);
});

it("stops on a rejected repair without preparing further documents", async () => {
  rpc.mockResolvedValue({ error: { message: "stale" } });
  await expect(prepareActionableDrafts(range, [route], [], [])).rejects.toThrow("정리 대상");
  expect(prepare).not.toHaveBeenCalled();
});
