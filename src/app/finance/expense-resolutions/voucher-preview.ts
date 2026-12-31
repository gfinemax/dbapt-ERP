"use server";

import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { expenseResolutionListPageSize } from "@/features/finance/expense-resolution-list";

export type VoucherReview = { id: string; updatedAt: string; voucherNo: string; amount: number; reason?: string };

export async function previewExpenseVouchers(ids: string[]): Promise<VoucherReview[]> {
  const actor = await requireExpenseActor("MANAGE");
  if (!Array.isArray(ids) || !ids.length || ids.length > expenseResolutionListPageSize
    || new Set(ids).size !== ids.length || ids.some(id => typeof id !== "string" || !id.trim() || id.length > 200)) {
    throw new Error("선택한 결의서를 확인해 주세요.");
  }
  const db = expenseDb().schema("finance");
  const { data, error } = await db.from("expense_resolutions")
    .select("id,updated_at,voucher_no,total_payment_amount,expense_kind")
    .eq("organization_id", actor.organization_id).is("deleted_at", null).in("id", ids)
    .eq("approval_status", "승인완료").eq("payment_status", "지급완료").eq("voucher_status", "전표초안");
  if (error || !data) throw new Error("전표초안을 조회하지 못했습니다.");
  const reviews: VoucherReview[] = [];
  for (let start = 0; start < data.length; start += 5) {
    reviews.push(...await Promise.all(data.slice(start, start + 5).map(async row => {
      const review = { id: row.id, updatedAt: row.updated_at, voucherNo: row.voucher_no, amount: Number(row.total_payment_amount) };
      if (row.expense_kind !== "BANK_POST_APPROVAL") return review;
      const result = await db.rpc("expense_vat_preview", { p_org: actor.organization_id, p_id: row.id });
      const status = result.error ? undefined : result.data?.status;
      return status === "확인완료" ? review : { ...review, reason: status || "증빙 검증 실패" };
    })));
  }
  return reviews;
}
