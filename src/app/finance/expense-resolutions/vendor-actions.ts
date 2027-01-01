"use server";

import { revalidatePath } from "next/cache";
import { isIsoDay } from "@/features/approval/approval-effective-policy";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { canPrepareBankDraftSubmissions } from "@/features/finance/bank-draft-submission";
import type { VendorSelection } from "@/features/finance/vendor-classification";

type VendorResult = { count: number; issues: { id: string; reason: string }[]; skippedRules: number };

function isVendorResult(value: unknown, ids: Set<string>): value is VendorResult {
  const result = value as VendorResult | null;
  if (!result || !Number.isInteger(result.count) || result.count < 0 || !Number.isInteger(result.skippedRules)
    || result.skippedRules < 0 || !Array.isArray(result.issues) || result.count + result.issues.length !== ids.size) return false;
  return result.issues.every(issue => issue && typeof issue.reason === "string" && issue.reason.length > 0 && ids.delete(issue.id));
}

export async function classifyVendorDrafts(range: { from: string; through: string }, expected: VendorSelection[], outside: string[]) {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor) || !isIsoDay(range.from) || !isIsoDay(range.through)
    || range.from > range.through || range.from.slice(0, 4) !== range.through.slice(0, 4)
    || !Array.isArray(expected) || !expected.length || expected.length > 500 || !Array.isArray(outside)
    || expected.some(row => !row?.id || !Number.isInteger(row.version) || !Number.isFinite(Date.parse(row.updatedAt))
      || !isIsoDay(row.referenceDate) || !row.vendor || !row.budgetId || !row.detailId || !row.accountTitle
      || typeof row.remember !== "boolean")) throw new Error("분류 대상을 확인해 주세요.");
  const ids = new Set(expected.map(row => row.id));
  if (ids.size !== expected.length || outside.some(id => ids.has(id))) throw new Error("분류 대상을 확인해 주세요.");
  const { data, error } = await expenseDb().schema("finance").rpc("classify_vendor_drafts_checked", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
    p_expected: expected, p_excluded: outside,
  });
  if (error || !isVendorResult(data, ids)) {
    return { error: "분류 저장 결과를 확인할 수 없습니다. 다시 검증한 후 진행해 주세요." };
  }
  if (!data.count) return data;
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/expense-authorizations");
  return data;
}
