import { approvalRepairBlockReason, expenseApprovalPeriodIssues } from "./expense-approval-period";
import { hasExpenseApprovalRouteDrift } from "./expense-approval-routing";
import type { ExpenseAuthorization } from "./expense-authorization";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { canManageAccounting, type ReimbursementMember } from "./reimbursement-domain";

export type ExpenseAccountLinkResult = { ok: true; authorization: ExpenseAuthorization } | { ok: false; error: string };

export function canAutoLinkExpenseAccounts(resolution: ManagedExpenseResolution, actor?: ReimbursementMember) {
  const linkedAuthor = resolution.authorization?.author_user_id;
  return Boolean(actor?.active && canManageAccounting(actor.permissions) && actor.display_name === resolution.author
    && (!linkedAuthor || linkedAuthor === actor.user_id)
    && (resolution.expenseKind === "BANK_POST_APPROVAL" || resolution.approvalPolicy?.staff) && resolution.approvalStatus === "작성중"
    && resolution.approvalRoute && resolution.approvalPolicy?.kind === "CURRENT" && resolution.approvalLine.length
    && !approvalRepairBlockReason(resolution) && !hasExpenseApprovalRouteDrift(resolution)
    && expenseApprovalPeriodIssues(resolution, true).length === 0);
}

export function getAutomaticExpenseAccountLinks(resolution: ManagedExpenseResolution, actor: ReimbursementMember, members: ReimbursementMember[]) {
  if (!canAutoLinkExpenseAccounts(resolution, actor)) return null;
  const active = members.filter((member) => member.active && member.organization_id === actor.organization_id);
  function findUnique(name: string) {
    const matches = active.filter((member) => member.display_name === name);
    return matches.length === 1 ? matches[0] : undefined;
  }
  if (findUnique(resolution.author)?.user_id !== actor.user_id) return null;

  const approverIds = new Set([actor.user_id]);
  const steps: ExpenseAuthorization["steps"] = [];
  for (const step of resolution.approvalLine) {
    const member = findUnique(step.approver);
    if (!member || approverIds.has(member.user_id) || !member.permissions.some((permission) => permission === "ADMIN" || permission === "ACCOUNTING" || permission === "APPROVE")) return null;
    approverIds.add(member.user_id);
    steps.push({ order: step.order, approver_user_id: member.user_id, legacy_step: { order: step.order, approver: step.approver, role: step.role } });
  }

  const existing = resolution.authorization?.steps ?? [];
  if (new Set(existing.map((step) => step.order)).size !== existing.length || existing.some((saved) => {
    const expected = steps[saved.order - 1];
    return !expected || saved.approver_user_id !== expected.approver_user_id
      || saved.legacy_step?.order !== expected.order || saved.legacy_step?.approver !== expected.legacy_step.approver
      || saved.legacy_step?.role !== expected.legacy_step.role;
  })) return null;

  return { steps, complete: resolution.authorization?.author_user_id === actor.user_id && existing.length === steps.length };
}
