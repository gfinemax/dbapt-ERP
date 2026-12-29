"use server";

import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import type { VatRequest } from "@/features/finance/vat-review-model";

export async function applyVatChanges(rows: VatRequest[], reason: string) {
  const actor = await requireExpenseActor("MANAGE");
  if (!rows.length || rows.length > 100 || new Set(rows.map(row => row.id)).size !== rows.length || !reason.trim()) {
    return { error: "검토 대상과 정정 사유를 확인해 주세요." };
  }
  const { error, data } = await expenseDb().schema("finance").rpc("review_expense_vat", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_rows: rows, p_reason: reason.trim(),
  });
  if (error || data !== rows.length) return { error: error?.code === "P0001" && !/[a-z]/i.test(error.message)
    ? error.message : "저장 결과를 확인할 수 없습니다. 문서 및 전표 상태를 다시 조회해 주세요." };
  revalidatePath("/finance","layout");
  revalidatePath("/approval/inbox");
  return { count: data as number };
}

export async function configureVat(month: string | null) {
  const actor = await requireExpenseActor("MANAGE");
  if (month !== null && !/^\d{4}-(0[1-9]|1[012])$/.test(month)) return false;
  const { error } = await expenseDb().schema("finance").rpc("configure_expense_vat", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_month: month ? month + "-01" : null,
  });
  if (!error) revalidatePath("/finance/vat-review");
  return !error;
}
