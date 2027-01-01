"use server";

import { revalidatePath } from "next/cache";
import { isIsoDay } from "@/features/approval/approval-effective-policy";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import type { BankDraftPreparation } from "@/features/finance/bank-draft-submission-preparation";
import { loadExpenseReviewTitles } from "@/features/finance/expense-subject-index";
import { businessBudgetOrganization, includeIncidentalFunding, loadIncidentalFunding } from "@/features/finance/incidental-funding";
import type { AdjustmentInput, BankDraftPreparationSelection } from "@/features/finance/bank-draft-submission";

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
  if (!only && actor.organization_id === businessBudgetOrganization && actor.permissions.includes("ADMIN")
    && range.from >= "2026-01-01" && range.through <= "2026-12-31" && preparation.shortages?.length) {
    preparation.shortages = includeIncidentalFunding(preparation, await loadIncidentalFunding(actor.organization_id));
  }
  // Keep the raw shortage state for funding calculations. Only the fresh database
  // preview can certify that a linked withdrawal may proceed to review.
  for (const row of preparation.rows) {
    if (row.state === "BUDGET_SHORTAGE" && row.budget && row.budget.remaining < 0
      && (row.shortageSubmissionState === "PREPARE" || row.shortageSubmissionState === "READY")) {
      row.state = row.shortageSubmissionState;
    }
  }
  if (only) return preparation;
  const prompts = await loadExpenseReviewTitles(expenseDb(), actor.organization_id, preparation.rows.map(row => row.id));
  return { ...preparation, rows: preparation.rows.map(row => ({ ...row, subject: prompts.get(row.id) ?? row.subject })) };
}

export async function createBankDraftBudgetAdjustmentAction(
  range: { from: string; through: string },
  input: AdjustmentInput,
  excludedDraftIds?: string[],
): Promise<{ adjustmentNo: string } | { error: string }> {
  const actor = await requireExpenseActor("ADMIN");
  if (!isIsoDay(range.from) || !isIsoDay(range.through) || range.from > range.through
    || !isIsoDay(input.month) || !input.month.endsWith("-01")
    || !Number.isSafeInteger(input.amount) || input.amount <= 0 || !input.reason.trim() || !input.authority.trim()) {
    throw new Error("귀속월, 조정 금액, 사유와 승인 근거를 확인해줘.");
  }
  if (input.sourceId === "INCIDENTAL") {
    const funding = input.incidental;
    if (actor.organization_id !== businessBudgetOrganization || range.from < "2026-01-01" || range.through > "2026-12-31"
      || !input.month.startsWith("2026-") || !funding || !Number.isSafeInteger(funding.external)
      || funding.external < 0 || funding.external + input.amount > 1_000_000_000
      || !Array.isArray(funding.documents) || !funding.documents.length) {
      return { error: "2026년 기지급 내역과 부대비용 기존 배정·사용액을 확인해 주세요." };
    }
    const { data, error } = await expenseDb().schema("finance").rpc("create_bank_incidental_adjustment", {
      p_org: actor.organization_id, p_actor: actor.user_id, p_from: range.from, p_through: range.through,
      p_budget: input.budgetId, p_month: input.month, p_amount: input.amount, p_reason: input.reason.trim(),
      p_authority: input.authority.trim(), p_excluded: excludedDraftIds ?? [],
      p_external: funding.external, p_documents: funding.documents,
    });
    if (error || !data?.adjustment_no) return { error: error?.code === "P0001" ? error.message :
      "부대비용 신청 결과를 확인할 수 없습니다. 예산변경 내역을 확인하고 다시 검증해 주세요." };
    revalidatePath("/basic-info/approval");
    revalidatePath("/finance/expense-authorizations");
    revalidatePath("/finance/reports/business-budget");
    return { adjustmentNo: data.adjustment_no };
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
