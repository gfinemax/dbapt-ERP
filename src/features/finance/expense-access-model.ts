import { canManageAccounting, type ReimbursementMember } from "./reimbursement-domain";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { getLegacyPendingExpenseApprovalRoute } from "./expense-approval-period";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";

export function canApproveExpense(
  resolution: Parameters<typeof getLegacyPendingExpenseApprovalRoute>[0] & Pick<ManagedExpenseResolution, "authorization">,
  viewer: ReimbursementMember,
) {
  const index = resolution.approvalLine.findIndex(step => step.status === "결재대기");
  return viewer.active && resolution.authorization?.author_user_id !== viewer.user_id && resolution.approvalStatus === "승인대기" && index >= 0 &&
    resolution.authorization?.steps.some(step => step.order === index + 1 && step.approver_user_id === viewer.user_id) === true
    && !getLegacyPendingExpenseApprovalRoute(resolution);
}

export function canEditExpense(resolution: ManagedExpenseResolution, viewer: ReimbursementMember) {
  return viewer.active && ["작성중", "반려", "승인대기"].includes(resolution.approvalStatus) &&
    (canManageAccounting(viewer.permissions) || viewer.permissions.includes("EXPENSE_EDIT") || resolution.authorization?.author_user_id === viewer.user_id);
}

export function canAmendExpenseAccountingReview(resolution: ManagedExpenseResolution, viewer?: ReimbursementMember) {
  const binding = resolution.authorization;
  if (!viewer || !binding?.author_user_id || binding.author_user_id === viewer.user_id
    || !viewer.permissions.some(permission => ["ADMIN", "ACCOUNTING", "APPROVE", "PAY"].includes(permission))
    || resolution.paymentStatus !== "지급전" || resolution.voucherNo || resolution.voucherStatus
    || resolution.disbursedAt || resolution.actualPaidAmount || isLegacySmallExpenseResolution(resolution)
    || !canApproveExpense(resolution, viewer)) return false;
  const index = resolution.approvalLine.findIndex(step => step.status === "결재대기");
  const step = resolution.approvalLine[index];
  return ["회계검토", "검토"].includes(step.role)
    && resolution.approvalLine.slice(index + 1).some(next => next.role === "최종결재" && next.status === "대기");
}

export function canDeleteExpense(resolution: ManagedExpenseResolution, viewer: ReimbursementMember) {
  return viewer.active && ["작성중", "반려"].includes(resolution.approvalStatus) &&
    (canManageAccounting(viewer.permissions) || resolution.authorization?.author_user_id === viewer.user_id);
}
