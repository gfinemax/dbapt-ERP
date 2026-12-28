"use server";

import { canAmendExpenseAccountingReview } from "@/features/finance/expense-access-model";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { getExpenseResolutionDetailFromSupabase, listExpenseApprovalInboxCandidatesFromSupabase } from "@/features/finance/expense-resolution-repository";
import { reviewEntry } from "@/features/finance/expense-review-queue";
import type { ManagedExpenseResolution } from "@/features/finance/expense-resolution-types";

export async function loadReviewQueue() {
  const actor = await requireExpenseActor();
  const rows = await listExpenseApprovalInboxCandidatesFromSupabase(actor);
  if (!rows) throw new Error("검토 대기 목록을 불러오지 못했습니다.");
  return rows.filter(row => canAmendExpenseAccountingReview(row, actor)).map(reviewEntry)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

export async function loadReviewDocument(id: string): Promise<ManagedExpenseResolution> {
  const actor = await requireExpenseActor();
  const row = await getExpenseResolutionDetailFromSupabase(id, actor);
  if (!row || !canAmendExpenseAccountingReview(row, actor)) {
    throw new Error("현재 보완할 수 없는 문서입니다. 결재 상태를 확인해 주세요.");
  }
  return row;
}
