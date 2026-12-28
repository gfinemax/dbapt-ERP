import { listApprovedApprovalDocumentCandidates } from "@/features/approval/approval-repository";
import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { getExpenseComplianceSettings, listUnresolvedWithdrawalTransactions } from "./expense-compliance-repository";
import { listUnresolvedCorporateCardTransactions } from "./corporate-card-transaction-repository";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { accountChoices, expenseChoices } from "@/features/basic-info/reference-cache";
import { requireExpenseActor } from "./expense-authorization";
import { getNextExpenseResolutionNoFromSupabase } from "./expense-resolution-repository";
import { readPendingWithdrawals } from "./expense-pending-withdrawals";

export async function loadExpenseResolutionFormOptions(bankTransactionId?: string): Promise<ExpenseResolutionFormOptions> {
  const actor = await requireExpenseActor();
  const organizationId = actor.organization_id;
  const [approvalDocuments, directExpenseSettings, bankTransactions, cardTransactions, expenseDetails, nextResolutionNo, subjects, selected] = await Promise.all([
    listApprovedApprovalDocumentCandidates(organizationId, 50),
    getExpenseComplianceSettings(organizationId),
    listUnresolvedWithdrawalTransactions(organizationId, 500),
    listUnresolvedCorporateCardTransactions(organizationId, 50),
    expenseChoices(organizationId),
    getNextExpenseResolutionNoFromSupabase(actor),
    accountChoices(organizationId),
    bankTransactionId ? readPendingWithdrawals(organizationId, true, bankTransactionId) : undefined,
  ]);

  return {
    approvalDocuments,
    bankTransactions: selected
      ? [...selected.rows, ...bankTransactions.filter(row => row.id !== bankTransactionId)]
      : bankTransactions,
    cardTransactions,
    directExpenseSettings: directExpenseSettings ?? defaultExpenseComplianceSettings,
    expenseDetails,
    primaryAccounts: subjects?.filter(s => s.isActive && s.isPrimary && s.subjectType === "지출" && s.normalBalance === "차변").map(s => s.name),
    nextResolutionNo,
  };
}
