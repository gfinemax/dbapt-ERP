import { Suspense } from "react";
import { DashboardApprovalCount } from "@/components/dashboard-approval-count";
import { measureServerRead } from "@/lib/measure-server-read";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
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

export default async function Home() {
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

  const inbox = measureServerRead("dashboard-inbox", () => loadInboxSummary(member));
  const dashboardStats = Promise.all([measureServerRead("dashboard-members", registeredMemberCount), inbox])
    .then(([members, counts]) => buildDashboardStats(members, counts.expense));
  const approvalBudget = measureServerRead("dashboard-budget", getApprovalBudgetSummary).catch(() => null);
  const approvalDashboard = Promise.all([
    measureServerRead("dashboard-documents", listDashboardDocuments).catch(() => null),
    inbox,
  ]).then(([documents, counts]) => buildApprovalDashboard(documents, undefined, undefined, counts));

  return (
    <>
      <Suspense fallback={null}>
        <DashboardApprovalCount accountKey={member.organization_id + ":" + member.user_id} count={inbox.then(summary => summary.all)} />
      </Suspense>
      <DashboardPage
        approvalBudget={approvalBudget}
        approvalDashboard={approvalDashboard}
        dashboardStats={dashboardStats}
        logoutAction={reimbursementLogout}
        userLabel={member.display_name}
      />
    </>
  );
}
