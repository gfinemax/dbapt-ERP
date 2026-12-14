import { dashboardCash } from "@/features/dashboard/cash-flow-repository";
import { koreaDate } from "@/features/finance/reimbursement-domain";
import { Suspense } from "react";
import { DashboardApprovalCount } from "@/components/dashboard-approval-count";
import { measureServerRead } from "@/lib/measure-server-read";
import { todayWork } from "@/features/dashboard/today-work";
import { loadFinanceWork } from "@/features/dashboard/today-work-repository";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { dashboardRates } from "@/features/dashboard/dashboard-rate-repository";
import { buildDashboardStats } from "@/features/dashboard/dashboard-data";
import { registeredMemberCount } from "@/lib/peopleon/registered-member-count";
import { loadInboxSummary } from "@/features/finance/finance-navigation-badges";
import { buildApprovalDashboard } from "@/features/approval/approval-dashboard";
import { getApprovalBudgetSummary, listDashboardDocuments } from "@/features/approval/approval-repository";
import { ErpShell } from "@/components/erp-shell";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { reimbursementLogout } from "@/app/finance/reimbursements/actions";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams?: Promise<{ year?: string }> } = {}) {
  let member;
  let authenticationError;
  try {
    member = await reimbursementIdentity();
  } catch (error) {
    authenticationError = error instanceof Error
      ? error.message
      : "로그인 상태를 확인하지 못했어.";
  }

  if (!member) {
    return (
      <ErpShell userLabel="로그인 필요">
        <ReimbursementLogin
          description="대시보드와 회계·자금 업무에 같은 계정을 사용해. 한 번 로그인하면 메뉴를 이동해도 로그인 상태가 유지돼."
          error={authenticationError}
          title="ERP 로그인"
        />
      </ErpShell>
    );
  }

  const today = koreaDate();
  const year = Number((await searchParams)?.year);
  const cash = dashboardCash(Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : Number(today.slice(0, 4)));
  const inbox = measureServerRead("dashboard-inbox", () => loadInboxSummary(member));
  const approvalBudget = measureServerRead("dashboard-budget", getApprovalBudgetSummary).catch(() => null);
  const rates = dashboardRates(member, approvalBudget);
  const dashboardStats = Promise.all([measureServerRead("dashboard-members", registeredMemberCount), inbox])
    .then(([members, counts]) => buildDashboardStats(members, counts.expense, rates));

  const approvalDashboard = Promise.all([
    measureServerRead("dashboard-documents", listDashboardDocuments).catch(() => null),
    inbox,
  ]).then(([documents, counts]) => buildApprovalDashboard(documents, undefined, undefined, counts));

  const work = Promise.all([approvalDashboard, inbox, loadFinanceWork(member)]).then(([dashboard, summary, finance]) => {
    const unavailable = [...finance.unavailable];
    if (dashboard.documentsUnavailable) unavailable.push("기안");
    if (summary.all === null) unavailable.push("통합 결재함");
    return {
      rows: todayWork(member, dashboard.tasks, summary.tasks, finance.payments, finance.resolutions),
      unavailable,
    };
  });

  return (
    <>
      <Suspense fallback={null}>
        <DashboardApprovalCount accountKey={member.organization_id + ":" + member.user_id} count={inbox.then(summary => summary.all)} />
      </Suspense>
      <DashboardPage
        work={work}
        today={today}
        cash={cash}
        approvalBudget={approvalBudget}
        approvalDashboard={approvalDashboard.then(({ cards, alerts, documentsUnavailable }) => ({ cards, alerts, documentsUnavailable }))}
        dashboardStats={dashboardStats}
        logoutAction={reimbursementLogout}
        userLabel={member.display_name}
      />
    </>
  );
}
