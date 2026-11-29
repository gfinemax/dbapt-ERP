import type { ManagedExpenseResolution } from "./expense-resolution-page";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";
import type { ReimbursementMember } from "./reimbursement-domain";

export type ExpenseCorrectionOption = {
  accountId: string;
  accountName: string;
  budgetId: string;
  budgetName: string;
  detailId: string;
  detailName: string;
};

export type ExpenseCorrectionInput = {
  id: string;
  revision: number;
  key: string;
  reason: string;
  patch: {
    subject?: string;
    reason?: string;
    memo?: string;
    itemNames?: Record<string, string>;
    itemPurposes?: Record<string, string>;
    classification?: Pick<ExpenseCorrectionOption, "accountId" | "budgetId" | "detailId">;
  };
};

export type ExpenseCorrectionOptions = { options: ExpenseCorrectionOption[]; blockedReason?: string };

export function preserveReviewedAccountId(existing: ManagedExpenseResolution | undefined, next: ManagedExpenseResolution) {
  if (!existing?.correctedAccountSubjectId || existing.budgetId !== next.budgetId
    || existing.budgetMonth !== next.budgetMonth || existing.expenseDetailId !== next.expenseDetailId
    || existing.representativeAccountTitle !== next.representativeAccountTitle || existing.budgetItem !== next.budgetItem) return undefined;
  const classifications = (resolution: ManagedExpenseResolution) => [
    ...(resolution.accountAllocations ?? []).map(item => [item.accountTitle, item.budgetItem]),
    ...(resolution.expenseItems ?? []).map(item => [item.accountTitle, item.budgetItem]),
  ];
  return JSON.stringify(classifications(existing)) === JSON.stringify(classifications(next))
    ? existing.correctedAccountSubjectId
    : undefined;
}

export function canCorrectExpense(resolution: ManagedExpenseResolution, viewer?: ReimbursementMember) {
  return Boolean(viewer?.active && resolution.approvalStatus === "승인완료"
    && !isLegacySmallExpenseResolution(resolution)
    && (viewer.permissions.includes("ADMIN") || resolution.authorization?.author_user_id === viewer.user_id));
}
