import { expenseDb } from "./expense-authorization";
import type { BankDraftPreparation, IncidentalFunding } from "./bank-draft-submission";
import { projectBudgetLabel, type ProjectSource } from "./expense-project";

export const businessBudgetOrganization = "9641e5ba-4640-4db1-bf18-23aa7acadf83";

export function projectApprovalIssue(funding: IncidentalFunding | null) {
  if (!funding || funding.revision === undefined) return "사업비 집계 상태를 확인할 수 없어 최종결재를 보류합니다.";
  if (funding.external === null) return "사업비 부대비용의 ERP 외 배정·사용액을 관리자가 확인한 후 최종결재할 수 있습니다.";
  if (funding.external + funding.pending + funding.approved > funding.ceiling) return "사업비 부대비용 한도가 부족합니다. 배정 현황을 확인해 주세요.";
}

// This provides an actionable message before attempting a final approval.
// The database repeats the check under the organization lock for all writers.
export function checkProjectApprovals(org: string) {
  let summary: ReturnType<typeof loadIncidentalFunding> | undefined;
  return async (row: ProjectSource) => {
    if (org !== businessBudgetOrganization) return;
    const label = projectBudgetLabel(row);
    if (!label) return;
    if (label === "사업비 항목 확인 필요") return "토지·금융·건축 등 별도 사업비 항목을 확인한 후 결재해 주세요.";
    summary ??= loadIncidentalFunding(org);
    return projectApprovalIssue(await summary);
  };
}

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
