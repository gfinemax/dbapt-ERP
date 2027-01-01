import { ReportsPage } from "@/features/reports/reports-page";
import type { ReportSection } from "@/features/reports/report-data";
import { loadFinancialReportWorkspace, loadLaborBudget } from "@/features/reports/financial-report-repository";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";

type ReportsRouteProps = {
  searchParams?: Promise<{
    section?: string | string[];
  }>;
};

export function parseReportSection(section: string | string[] | undefined): ReportSection {
  const value = Array.isArray(section) ? section[0] : section;

  if (value === "performance" || value === "cash-flow" || value === "budget" || value === "overview") {
    return value;
  }

  return "overview";
}

export default async function ReportsRoute({ searchParams }: ReportsRouteProps) {
  const params = await searchParams;
  const section = parseReportSection(params?.section);
  if (section === "budget") {
    let budget;
    try {
      budget = await loadLaborBudget();
    } catch (error) {
      return <FinanceAccessPanel error={error} title="운영비 예산" workspace="보고서·공시" />;
    }
    return <ReportsPage initialSection={section} budget={budget} />;
  }
  let workspace; let error;
  try { workspace = await loadFinancialReportWorkspace(); }
  catch (cause) { error = cause instanceof Error ? cause.message : "ERP 보고서 자료를 불러오지 못했어."; }
  return <ReportsPage initialSection={section} workspace={workspace} loadError={error} />;
}
