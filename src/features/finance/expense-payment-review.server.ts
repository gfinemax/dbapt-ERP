import { expenseDb } from "./expense-authorization";
import type { PaymentReview, ReviewChecks } from "./expense-payment-review";

export async function expenseReviewChecks(org: string, ids: string[]): Promise<ReviewChecks | null> {
  try {
    const { data, error } = await expenseDb().schema("finance").rpc("expense_review_checks", { p_org: org, p_ids: ids });
    if (error?.code === "PGRST202" || error?.code === "42883") return null;
    if (error || !Array.isArray(data)) throw new Error("결재 검증 실패");
    return Object.fromEntries(data.map((row: PaymentReview & { id: string }) => [row.id, row]));
  } catch {
    console.warn("[expense-review] 결재 원본 대조 실패, 일괄 결재 중지");
    return {};
  }
}

export async function draftAutomation(org: string) {
  const defaults = { group_recurring: true, fill_reasons: true, suggest_vendor: true };
  const { data, error } = await expenseDb().schema("finance").from("expense_review_settings")
    .select("group_recurring,fill_reasons,suggest_vendor").eq("organization_id", org)
    .order("revision", { ascending: false }).limit(1).maybeSingle();
  if (error?.code === "PGRST205" || error?.code === "42P01") return defaults;
  if (error) return { group_recurring: true, fill_reasons: false, suggest_vendor: false };
  return (data ?? defaults) as typeof defaults;
}
