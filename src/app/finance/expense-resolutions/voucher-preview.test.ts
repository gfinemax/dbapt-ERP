import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { previewExpenseVouchers } from "./voucher-preview";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), db: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: mocks.actor, expenseDb: mocks.db }));

it("limits review to the signed-in accountant's approved, paid drafts and only runs one read-only preflight", async () => {
  mocks.actor.mockResolvedValue({ organization_id: "org", user_id: "actor" });
  const calls: string[] = [];
  mocks.db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      expect(JSON.parse(String(init?.body))).toEqual({ p_org: "org", p_actor: "actor", p_ids: ["feb","aug"] });
      return Response.json([{ id: "aug", totalPaymentAmount: 379000, updatedAt: "v1", voucherNo: "지출-95", reason: "증빙 미첨부" },
        { id: "feb", voucherStatus: "전표확정" }]);
    } },
  }));
  await expect(previewExpenseVouchers(["feb", "aug"])).resolves.toEqual([
    { id: "aug", amount: 379000, updatedAt: "v1", voucherNo: "지출-95", reason: "증빙 미첨부" },
  ]);
  expect(mocks.actor).toHaveBeenCalledWith("MANAGE");
  expect(calls).toEqual(["/rest/v1/rpc/expense_voucher_queue"]);
});

it("rejects requests without accounting access before opening the database", async () => {
  mocks.db.mockClear();
  mocks.actor.mockRejectedValueOnce(new Error("권한 없음"));
  await expect(previewExpenseVouchers(["aug"])).rejects.toThrow("권한 없음");
  expect(mocks.db).not.toHaveBeenCalled();
});
