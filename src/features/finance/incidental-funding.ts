import { expenseDb } from "./expense-authorization";
import type { BankDraftPreparation, IncidentalFunding } from "./bank-draft-submission";

export const businessBudgetOrganization = "9641e5ba-4640-4db1-bf18-23aa7acadf83";

export async function loadIncidentalFunding(org: string): Promise<IncidentalFunding | null> {
  if (org !== businessBudgetOrganization) return null;
  const { data, error } = await expenseDb().schema("finance").rpc("incidental_funding_summary", { p_org: org });
  if (error || !data || data.ceiling !== 1_000_000_000 ||
    ![data.pending, data.approved, data.external ?? 0].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  return data;
}

export function includeIncidentalFunding(preparation: BankDraftPreparation, summary: IncidentalFunding | null) {
  return preparation.shortages?.map(item => {
    if (!item.month.startsWith("2026-") || item.amount !== item.annualShortage || item.amount > item.additional) return item;
    const documents = preparation.rows
      .filter(row => row.state === "BUDGET_SHORTAGE" && row.budget?.id === item.budgetId)
      .map(({ id, version, updatedAt, number, reviewDetail }) => ({ id, version, updatedAt, number, amount: reviewDetail?.amount ?? 0 }));
    if (!documents.length || documents.some(doc => doc.amount <= 0)) return item;
    return { ...item, incidental: summary && { ...summary, documents } };
  });
}
