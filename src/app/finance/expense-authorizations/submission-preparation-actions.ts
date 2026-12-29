"use server";

import { revalidatePath } from "next/cache";
import { isIsoDay } from "@/features/approval/approval-effective-policy";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import type { BankDraftPreparation } from "@/features/finance/bank-draft-submission-preparation";
import { loadExpenseReviewTitles } from "@/features/finance/expense-subject-index";
import type { BankDraftPreparationSelection } from "@/features/finance/bank-draft-submission";

export async function prepareBankDraftSubmissionsAction(
  range: { from: string; through: string },
  expected?: BankDraftPreparationSelection[],
  only?: string,
  excludedDraftIds?: string[],
  deferRefresh = false,
): Promise<BankDraftPreparation> {
  const actor = await requireExpenseActor("MANAGE");
  if (!isIsoDay(range.from) || !isIsoDay(range.through) || range.from > range.through) {
    throw new Error("실제 지출일의 시작일과 종료일을 확인해줘.");
  }
  const { data, error } = await expenseDb().schema("finance").rpc("prepare_bank_draft_budget_workflow", {
    p_org: actor.organization_id,
    p_actor: actor.user_id,
    p_from: range.from,
    p_through: range.through,
    p_expected: expected ?? null,
    p_only: only ?? null,
    ...(excludedDraftIds?.length ? { p_excluded: excludedDraftIds } : {}),
  });
  if (error) throw new Error(error.message);
  if (expected && !(only && deferRefresh)) {
    revalidatePath("/finance/expense-authorizations");
    revalidatePath("/finance/expense-resolutions");
  }
  const preparation = data as BankDraftPreparation;
  // Per-resolution saves only consume the state and version, never the table's display title.
  if (only) return preparation;
  const prompts = await loadExpenseReviewTitles(expenseDb(), actor.organization_id, preparation.rows.map(row => row.id));
  return { ...preparation, rows: preparation.rows.map(row => ({ ...row, subject: prompts.get(row.id) ?? row.subject })) };
}

export async function createBankDraftBudgetAdjustmentAction(
  range: { from: string; through: string },
  input: { budgetId: string; month: string; sourceId: string; amount: number; reason: string; authority: string },
  excludedDraftIds?: string[],
): Promise<{ adjustmentNo: string }> {
  const actor = await requireExpenseActor("ADMIN");
  if (!isIsoDay(range.from) || !isIsoDay(range.through) || range.from > range.through
    || !isIsoDay(input.month) || !input.month.endsWith("-01")
    || !Number.isSafeInteger(input.amount) || input.amount <= 0 || !input.reason.trim() || !input.authority.trim()) {
    throw new Error("귀속월, 조정 금액, 사유와 승인 근거를 확인해줘.");
  }
  const { data, error } = await expenseDb().schema("finance").rpc("create_bank_draft_budget_adjustment", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
    p_budget: input.budgetId, p_month: input.month, p_source: input.sourceId, p_amount: input.amount,
    p_reason: input.reason.trim(), p_authority: input.authority.trim(),
    ...(excludedDraftIds?.length ? { p_excluded: excludedDraftIds } : {}),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/basic-info/approval");
  revalidatePath("/finance/expense-authorizations");
  return { adjustmentNo: data.adjustment_no };
}
