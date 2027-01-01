import { requireExpenseRecord } from "@/features/finance/expense-authorization";
import { requireApprovalActor } from "@/features/approval/approval-authorization";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { ApprovalNewPage } from "@/features/approval/approval-new-page";
import { listApprovalBudgets } from "@/features/approval/approval-settings-repository";
import { accountChoices, partnerNames } from "@/features/basic-info/reference-cache";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams?: Promise<{ correctExpense?: string }> } = {}) {
let viewer; try { viewer = await requireApprovalActor(); } catch(error) { return <ReimbursementLogin title="기안·결재" description="본인 계정으로 로그인해줘." error={error instanceof Error ? error.message : "로그인이 필요해."} />; }

  const id = (await searchParams)?.correctExpense;
  let correction;
  if (id) {
    const { resolution, binding, actor } = await requireExpenseRecord(id);
    if (actor.organization_id !== viewer.organization_id || resolution.approvalStatus !== "승인완료"
      || (binding?.author_user_id !== actor.user_id && !actor.permissions.some(p => p === "ADMIN" || p === "ACCOUNTING"))) {
      return <p role="alert">정정결의를 작성할 수 있는 승인 문서를 확인해 주세요.</p>;
    }
    correction = { id, number: resolution.resolutionNo, subject: resolution.subject,
      amount: resolution.totalPaymentAmount, vendor: resolution.vendorName, budget: resolution.budgetItem, voucher: resolution.voucherNo };
  }
  const [budgets, partners, accounts] = await Promise.all([
    listApprovalBudgets(viewer.organization_id).catch(() => []),
    partnerNames(viewer.organization_id).catch(() => []),
    accountChoices(viewer.organization_id)
      .then((value) => value ?? [])
      .catch(() => []),
  ]);
  return (
    <ApprovalNewPage
      viewer={viewer}
      key={id}
      correction={correction}
      accountSubjects={accounts
        .filter((item) => item.isActive)
        .map((item) => item.name)}
      budgets={budgets}
      partners={partners}
    />
  );
}
