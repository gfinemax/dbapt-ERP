"use server";

import { revalidatePath } from "next/cache";
import { isIsoDay } from "@/features/approval/approval-effective-policy";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { canPrepareBankDraftSubmissions } from "@/features/finance/bank-draft-submission";
import type { VendorSelection } from "@/features/finance/vendor-classification";

export async function classifyVendorDrafts(range: { from: string; through: string }, expected: VendorSelection[], outside: string[]) {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor) || !isIsoDay(range.from) || !isIsoDay(range.through)
    || range.from > range.through || range.from.slice(0, 4) !== range.through.slice(0, 4)
    || !Array.isArray(expected) || !expected.length || expected.length > 500 || !Array.isArray(outside)
    || new Set(expected.map(row => row.id)).size !== expected.length) throw new Error("분류 대상을 확인해 주세요.");
  const { data, error } = await expenseDb().schema("finance").rpc("classify_vendor_drafts", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
    p_expected: expected, p_excluded: outside,
  });
  if (error || data !== expected.length) return { error: "분류를 저장하지 못했습니다. 문서 변경 여부와 통장 원본의 확정 계정, 공식 예산을 확인해 주세요." };
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/expense-authorizations");
  return { count: expected.length };
}
