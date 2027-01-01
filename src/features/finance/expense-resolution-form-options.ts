import type { ApprovalDocumentCandidate } from "@/features/approval/approval-domain";
import type { CorporateCardTransactionCandidate } from "./corporate-card-transaction";
import type { ExpenseComplianceSettings } from "./expense-compliance";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import { cleanExpenseSubject } from "./expense-resolution-display";
import type { OperatingExpenseDetail } from "./operating-budget-classification";

export function createExpenseResolutionInternalId(resolutionNo: string) {
  const match = resolutionNo.match(/(\d{4})-(\d+)$/);
  if (!match) {
    return `er_${resolutionNo.replace(/[^\dA-Za-z가-힣]+/g, "_").replace(/^_+|_+$/g, "")}`;
  }

  return `er_${match[1]}_${match[2].padStart(4, "0")}`;
}

export function withdrawalDraftSubject(row: BankTransactionResolutionCandidate) {
  return (cleanExpenseSubject(row.description) || cleanExpenseSubject(row.counterparty) || "통장 출금").slice(0, 60);
}

export type ExpenseResolutionFormOptions = {
  approvalDocuments: ApprovalDocumentCandidate[];
  bankTransactions: BankTransactionResolutionCandidate[];
  cardTransactions: CorporateCardTransactionCandidate[];
  directExpenseSettings: ExpenseComplianceSettings;
  expenseDetails: OperatingExpenseDetail[];
  primaryAccounts?: string[];
  salaryRecipients?: import("./expense-salary").SalaryRecipient[];
  accountBudgetLinks?: { accountTitle: string; budgetId: string }[];
  vendorContext?: import("./vendor-classification").VendorContext;
  recentWithdrawalClassifications?: { vendor: string; detailId: string; accountTitle?: string; projectName?: string }[];
  nextResolutionNo?: string;
};

export type WithdrawalDraftEdits = { subject: string; accountTitle?: string; detailId?: string };

export function linkedBankIds(form?: { bankTransactionId?: string; bankTransactions?: Array<{ id: string }> }) {
  return [...new Set([form?.bankTransactionId, ...(form?.bankTransactions ?? []).map(row => row.id)]
    .filter((id): id is string => Boolean(id)))];
}

export function getEditBankTransactionCandidates(
  candidates: BankTransactionResolutionCandidate[],
  editingResolutionId: string | null,
  form: { bankTransactionId?: string; bankTransactions?: Array<{ id: string }> },
) {
  if (!editingResolutionId) return candidates;
  const linkedIds = new Set(linkedBankIds(form));
  if (!linkedIds.size) return candidates;
  return candidates.filter((transaction) => linkedIds.has(transaction.id));
}
