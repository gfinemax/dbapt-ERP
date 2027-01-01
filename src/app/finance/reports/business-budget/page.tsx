import { businessBudgetOrganization } from "@/features/finance/incidental-funding";
import { expenseDb } from "@/features/finance/expense-authorization";
import { Dashboard } from "./dashboard";
import { OriginalBudget } from "./original";
import { matchesSummary, type Report } from "./model";
import { ErpShell } from "@/components/erp-shell";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { requireFinancialReportActor } from "@/features/reports/financial-report-repository";

export const dynamic = "force-dynamic";

export default async function BusinessBudgetPage() {
  let member;
  try {
    member = await requireFinancialReportActor();
    if (member.organization_id !== businessBudgetOrganization) {
      throw new FinanceAccessError("FORBIDDEN", "이 조합의 사업비 예산을 조회할 권한이 없습니다.");
    }
  } catch (error) {
    return <FinanceAccessPanel error={error} title="사업비 예산" workspace="보고서·공시" />;
  }

  let report: Report | null = null;
  try {
    const { data, error } = await expenseDb().schema("finance").rpc("project_budget_report", {
      p_org: member.organization_id,
      p_actor: member.user_id,
    });
    if (!error && matchesSummary(data)) report = data;
  } catch {
    // A failed read must never look like an unused budget.
  }
  return (
    <ErpShell
      activeDetailLabel="사업비 예산"
      activeLabel="회계·자금"
      activeWorkspaceLabel="보고서·공시"
      userLabel={member.display_name}
    >
      <Dashboard report={report} admin={member.permissions.includes("ADMIN")}>
        <OriginalBudget />
      </Dashboard>
    </ErpShell>
  );
}
