import { recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import type { ExpenseResolutionFormOptions, WithdrawalDraftEdits } from "./expense-resolution-form-options";
import type { OperatingExpenseDetail } from "./operating-budget-classification";

export function withdrawalDetailAccount(detail: OperatingExpenseDetail) {
  return detail.accountTitle || detail.budgetItem.split(">").at(-1)?.trim() || "";
}

export function resolveWithdrawalDraftClassification(
  source: BankTransactionResolutionCandidate,
  edits: WithdrawalDraftEdits,
  options: Pick<ExpenseResolutionFormOptions, "expenseDetails" | "recentWithdrawalClassifications">,
) {
  const details = options.expenseDetails.filter(detail => detail.status === "CONFIRMED");
  if (edits.detailId !== undefined || edits.accountTitle !== undefined) {
    const detail = details.find(detail => detail.id === edits.detailId);
    return { detail, accountTitle: edits.accountTitle ?? (detail ? withdrawalDetailAccount(detail) : ""), recent: false };
  }

  const vendor = source.counterparty?.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
  const recent = vendor ? options.recentWithdrawalClassifications?.find(item =>
    item.vendor.normalize("NFKC").trim().toLocaleLowerCase("ko-KR") === vendor
    && details.some(detail => detail.id === item.detailId)) : undefined;
  const recentDetail = details.find(detail => detail.id === recent?.detailId);
  if (recentDetail) {
    return { detail: recentDetail, accountTitle: recentDetail.accountTitle || recent?.accountTitle || withdrawalDetailAccount(recentDetail), recent: true };
  }

  const recommendation = recommendOperatingExpenseDetail(details, {
    subject: edits.subject,
    reason: source.description,
    vendorName: source.counterparty,
  });
  return { detail: recommendation?.detail, accountTitle: recommendation?.recommendation.accountTitle ?? "", recent: false };
}
