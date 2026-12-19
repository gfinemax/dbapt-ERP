import type { SupabaseClient } from "@supabase/supabase-js";
import { getExpenseSubjectPresentation, type ExpenseSubjectFields } from "./expense-resolution-display";

// Project the same fields used by the editor without loading approvals, evidence or history.
export const expenseSubjectColumns = `subject,approvalStatus:approval_status,expenseKind:expense_kind,isPostApproval:is_post_approval,
  actualExpenseDate:resolution_data->>actualExpenseDate,resolutionType:resolution_data->>resolutionType,
  vendorName:resolution_data->>vendorName,reason:resolution_data->>reason,accountAllocations:resolution_data->accountAllocations`;

export async function loadExpenseReviewTitles(db: SupabaseClient, organizationId: string, ids: string[]) {
  const prompts = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let start = 0; start < unique.length; start += 100) {
    const { data, error } = await db.schema("finance").from("expense_resolutions").select(`id,${expenseSubjectColumns}`)
      .eq("organization_id", organizationId).is("deleted_at", null)
      .in("id", unique.slice(start, start + 100)).neq("approval_status", "승인완료");
    if (error) {
      // A missing display hint must not hide the bank statement or interrupt a successful draft action.
      console.warn("[expense-subject] Could not load review titles", error.code);
      continue;
    }
    for (const row of (data ?? []) as (ExpenseSubjectFields & { id: string })[]) {
      const { title, needsDetail } = getExpenseSubjectPresentation(row);
      if (needsDetail) prompts.set(row.id, title);
    }
  }
  return prompts;
}
