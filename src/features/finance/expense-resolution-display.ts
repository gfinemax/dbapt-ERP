import type { ManagedExpenseResolution, SingleExpenseItem } from "./expense-resolution-page";
import { normalizeExpenseTiming, type ExpenseTiming } from "./expense-resolution-domain";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";

export function isPostApprovalResolution(resolution: {
  expenseKind?: string;
  isPostApproval?: boolean;
}) {
  return resolution.isPostApproval === true || resolution.expenseKind === "BANK_POST_APPROVAL";
}

type ExpenseSubjectFields = Pick<ManagedExpenseResolution,
  "accountAllocations" | "actualExpenseDate" | "expenseKind" | "isPostApproval" | "operationExpenseDetail"
  | "projectName" | "reason" | "resolutionType" | "subject" | "vendorName"
> & Partial<Pick<ManagedExpenseResolution, "approvalStatus">>;

export function getExpenseSubjectPresentation(resolution: ExpenseSubjectFields): { title: string; suggestion?: string } {
  const subject = resolution.subject?.trim()
    || (resolution.resolutionType === "BATCH" ? resolution.projectName : resolution.operationExpenseDetail)
    || "건명 미입력";
  const vendor = resolution.vendorName?.trim();
  const date = resolution.actualExpenseDate;
  if (resolution.approvalStatus === "승인완료" || !isPostApprovalResolution(resolution)
    || resolution.resolutionType !== "SINGLE" || !date || !vendor || subject !== `${date} ${vendor} 사후결의`) {
    return { title: subject };
  }

  const importedPurpose = `${date} 조합 운영계좌에서 지급된 ${vendor} 거래를 개별 사후결의함.`;
  const reason = resolution.reason?.trim() ?? "";
  const description = resolution.accountAllocations?.length === 1
    ? resolution.accountAllocations[0].description?.trim()
    : "";
  const suggestion = (reason && !reason.startsWith(importedPurpose) ? reason : "")
    || (description && !description.startsWith(importedPurpose) ? description : "")
    || reason.slice(importedPurpose.length).trim().replace(/^\(([\s\S]*)\)$/u, "$1").trim();
  return suggestion ? { title: suggestion, suggestion } : { title: `${vendor} · 지출내용 확인 필요` };
}

export function getResolutionSubject(resolution: ExpenseSubjectFields) {
  return getExpenseSubjectPresentation(resolution).title;
}

export function getExpenseDisplayTiming(resolution: Pick<ManagedExpenseResolution, "expenseTiming" | "expenseKind" | "isPostApproval" | "paymentFlowType">): ExpenseTiming {
  if (resolution.expenseKind === "BANK_POST_APPROVAL") return "REIMBURSEMENT";
  const timing = normalizeExpenseTiming(resolution);
  return !resolution.expenseTiming && timing === "ADVANCE" && isPostApprovalResolution(resolution) ? "REIMBURSEMENT" : timing;
}

export function getExpensePrintAllocationNotes(resolution: ManagedExpenseResolution) {
  if (resolution.resolutionType === "BATCH") return [];
  return (resolution.accountAllocations ?? []).flatMap((allocation) => {
    const description = allocation.description?.trim();
    if (!description) return [];
    const account = allocation.accountTitle?.trim() || "계정과목 미지정";
    const amount = Number(allocation.amount?.replaceAll(",", ""));
    const accountLabel = allocation.amount?.trim() && Number.isFinite(amount) ? `${account} (${formatExpenseResolutionAmount(amount)})` : account;
    return [{ id: allocation.id, text: `${accountLabel} · ${description}` }];
  });
}

export function getBudgetOverageAmount(remainingBudgetAmount: number) {
  return Math.max(0, -remainingBudgetAmount);
}

export function getResolutionOverBudgetAmount(resolution: {
  budgetSnapshot?: { remainingBudgetAmount?: number };
  resolutionType?: string;
  totalOverBudgetAmount?: number;
}) {
  if (resolution.resolutionType === "BATCH") {
    return Math.max(0, resolution.totalOverBudgetAmount ?? 0);
  }

  return getBudgetOverageAmount(resolution.budgetSnapshot?.remainingBudgetAmount ?? 0);
}

export function getResolutionAccountTitle(resolution: ManagedExpenseResolution) {
  if (resolution.correctedAccountSubjectId && resolution.representativeAccountTitle) {
    return resolution.representativeAccountTitle;
  }
  const isBatch = resolution.resolutionType === "BATCH";
  const titles = [...new Set((isBatch
    ? resolution.expenseItems.map((item) => item.accountTitle)
    : (resolution.accountAllocations ?? []).map((item) => item.accountTitle))
    .map((title) => title?.trim()).filter(Boolean))];
  if (titles.length > 1) return "복합계정";

  const accountTitle = titles[0] || resolution.representativeAccountTitle?.trim();
  const detailTitle = isBatch ? "" : resolution.operationExpenseDetail?.trim();
  const budgetItem = resolution.budgetItem || resolution.accountAllocations?.[0]?.budgetItem;
  const budgetTitle = budgetItem?.split(">").at(-1)?.trim();
  // A legacy detail label may remain after the account and budget have changed.
  if (detailTitle && (!accountTitle || resolution.expenseDetailId || detailTitle === budgetTitle || detailTitle.startsWith(`${accountTitle}(`))) {
    return detailTitle;
  }
  return accountTitle || "미지정";
}

export function getSingleExpensePrintDescription(resolution: ManagedExpenseResolution, item: SingleExpenseItem) {
  const accountTitle = resolution.accountAllocations?.length === 1
    ? resolution.accountAllocations[0].accountTitle?.trim()
    : "";
  const vendorName = resolution.vendorName.trim();
  const savedItemName = item.itemName ?? "";
  const separator = savedItemName.indexOf(" / ");
  // Imported bank drafts use an account/vendor label as the initial item name.
  const generatedLabel = resolution.expenseKind === "BANK_POST_APPROVAL"
    && resolution.singleItems?.length === 1
    && item.id === `${resolution.id}-item-1`
    && item.memo?.startsWith("조합통장 계좌이체 원본 연결.")
    && separator > 0
    && vendorName
    && savedItemName.slice(separator + 3) === vendorName;
  const itemName = generatedLabel && accountTitle ? `${accountTitle} / ${vendorName}` : savedItemName;
  return item.memo ? `${itemName}\n${item.memo}` : itemName;
}
