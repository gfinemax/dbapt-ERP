import { detailsForPeriod } from "./expense-account-budget";
import { salaryDetail, salaryName } from "./expense-salary";
import { detailAccount as withdrawalDetailAccount, specialPurpose, vendorForEntry } from "./vendor-classification";
import { recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import type { ExpenseResolutionFormOptions, WithdrawalDraftEdits } from "./expense-resolution-form-options";
export { withdrawalDetailAccount };

export function resolveWithdrawalDraftClassification(
  source: BankTransactionResolutionCandidate,
  edits: WithdrawalDraftEdits,
  options: Pick<ExpenseResolutionFormOptions, "expenseDetails" | "vendorContext" | "recentWithdrawalClassifications" | "salaryRecipients" | "accountBudgetLinks">,
) {
  if (edits.accountTitle === "급여" || (!edits.accountTitle && !edits.detailId && edits.subject.includes("급여"))) {
    const name = salaryName(edits.subject, options.salaryRecipients);
    if (name || edits.accountTitle === "급여" || /^(?:\d+월|미지급)?급여(?:지급)?$/.test(edits.subject.replace(/\s+/g, ""))) {
      const period = (source.sourceTransactionDate || source.transactedAt).slice(0, 7);
      const detail = name ? salaryDetail(options, name, period) : undefined;
      return { accountTitle: "급여", detail, recent: false, salaryRecipientName: detail ? name : undefined,
        label: detail ? name + " · " + detail.name : "급여 지급 대상자 확인 필요" };
    }
  }
  const details = detailsForPeriod(options.expenseDetails, source.sourceTransactionDate || source.transactedAt).filter(detail => detail.status === "CONFIRMED");
  if (edits.detailId !== undefined || edits.accountTitle !== undefined) {
    const detail = details.find(detail => detail.id === edits.detailId);
    return { detail, accountTitle: edits.accountTitle ?? (detail ? withdrawalDetailAccount(detail) : ""), recent: false };
  }

  const vendor = (source.counterparty?.trim() || source.description)?.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
  const purpose = [edits.subject, source.description].join(" ");
  const match = vendorForEntry({ ...options, expenseDetails: details }, vendor ?? "", purpose, source.sourceTransactionDate || source.transactedAt);
  if (match?.detail && match.choice) {
    return { detail: match.detail, accountTitle: match.choice.accountTitle, recent: false, label: match.reason };
  }
  if (match?.kind === "review") return { detail: undefined, accountTitle: "", recent: false, label: match.reason };
  const history = vendor && !options.vendorContext && !specialPurpose.test(purpose) ? options.recentWithdrawalClassifications?.filter(item =>
    item.vendor.normalize("NFKC").trim().toLocaleLowerCase("ko-KR") === vendor
    && details.some(detail => detail.id === item.detailId)) : undefined;
  if (history && new Set(history.map(h => h.detailId)).size > 1) return { detail: undefined, accountTitle: "", recent: false, label: "거래처 이력 확인 필요" };
  const recent = history?.[0];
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
