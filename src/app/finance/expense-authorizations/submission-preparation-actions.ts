"use server";

import { revalidatePath } from "next/cache";
import { isIsoDay } from "@/features/approval/approval-effective-policy";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import type { BankDraftPreparation } from "@/features/finance/bank-draft-submission-preparation";
import type { BankDraftPreparationSelection } from "@/features/finance/bank-draft-submission";

export async function prepareBankDraftSubmissionsAction(
  range: { from: string; through: string },
  expected?: BankDraftPreparationSelection[],
): Promise<BankDraftPreparation> {
  const actor = await requireExpenseActor("ADMIN");
  if (!isIsoDay(range.from) || !isIsoDay(range.through) || range.from > range.through) {
    throw new Error("실제 지출일의 시작일과 종료일을 확인해줘.");
  }
  const { data, error } = await expenseDb().schema("finance").rpc("prepare_bank_draft_submissions", {
    p_org: actor.organization_id,
    p_actor: actor.user_id,
    p_from: range.from,
    p_through: range.through,
    p_expected: expected ?? null,
  });
  if (error) throw new Error(error.message);
  if (expected) {
    revalidatePath("/finance/expense-authorizations");
    revalidatePath("/finance/expense-resolutions");
  }
  return data as BankDraftPreparation;
}
