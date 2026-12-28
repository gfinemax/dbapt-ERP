import { randomUUID } from "node:crypto";
import { canAutoLinkExpenseAccounts, getAutomaticExpenseAccountLinks } from "./expense-account-auto-link";
import { expenseDb, type ExpenseAuthorization } from "./expense-authorization";
import { commitExpenseCommand } from "./expense-resolution-repository";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { ReimbursementMember } from "./reimbursement-domain";

export async function autoLinkExpenseAccounts(resolution: ManagedExpenseResolution, actor: ReimbursementMember): Promise<ExpenseAuthorization | null> {
  if (!canAutoLinkExpenseAccounts(resolution, actor)) return null;
  const names = [...new Set([resolution.author, ...resolution.approvalLine.map((step) => step.approver)])];
  const { data, error } = await expenseDb().schema("finance").from("reimbursement_members")
    .select("organization_id,user_id,display_name,permissions,active")
    .eq("organization_id", actor.organization_id).eq("active", true).in("display_name", names);
  if (error) throw new Error("활성 결재 계정을 조회하지 못했어.");
  const links = getAutomaticExpenseAccountLinks(resolution, actor, (data ?? []) as ReimbursementMember[]);
  if (!links) return null;
  if (links.complete) return resolution.authorization ?? null;

  const saved = await commitExpenseCommand("BIND", resolution.id, resolution, {
    author_user_id: actor.user_id,
    steps: links.steps.map(({ order, approver_user_id }) => ({ order, approver_user_id })),
    reason: "통장 선출금 사후결의의 현재 결재선과 고유 활성 계정 확인 후 자동 연결",
    expected_binding_version: resolution.authorization?.version ?? 0,
  }, randomUUID(), { actor, includeAuthorization: false }) as ExpenseAuthorization;
  return { author_user_id: saved.author_user_id, steps: saved.steps, version: saved.version };
}
