import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { previewExpenseVouchers } from "./voucher-preview";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), db: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: mocks.actor, expenseDb: mocks.db }));

it("limits review to the signed-in accountant's approved, paid drafts and only reads tax checks", async () => {
  mocks.actor.mockResolvedValue({ organization_id: "org" });
  const calls: string[] = [];
  mocks.db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      if (url.pathname.endsWith("/expense_resolutions")) {
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
          id: "in.(feb,aug)", organization_id: "eq.org", approval_status: "eq.승인완료",
          payment_status: "eq.지급완료", voucher_status: "eq.전표초안", deleted_at: "is.null",
        });
        return Response.json([{ id: "aug", expense_kind: "BANK_POST_APPROVAL", total_payment_amount: 379000, updated_at: "v1", voucher_no: "지출-95" }]);
      }
      return Response.json({ status: "증빙 미첨부" });
    } },
  }));
  await expect(previewExpenseVouchers(["feb", "aug"])).resolves.toEqual([
    { id: "aug", amount: 379000, updatedAt: "v1", voucherNo: "지출-95", reason: "증빙 미첨부" },
  ]);
  expect(mocks.actor).toHaveBeenCalledWith("MANAGE");
  expect(calls).toEqual(["/rest/v1/expense_resolutions", "/rest/v1/rpc/expense_vat_preview"]);
});

it("rejects requests without accounting access before opening the database", async () => {
  mocks.db.mockClear();
  mocks.actor.mockRejectedValueOnce(new Error("권한 없음"));
  await expect(previewExpenseVouchers(["aug"])).rejects.toThrow("권한 없음");
  expect(mocks.db).not.toHaveBeenCalled();
});
