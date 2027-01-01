import { expenseProject, projectBudgetLabel } from "./expense-project";
import { canProcessPayment } from "./expense-payment-status";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { isExpenseResolutionDocument, type ExpenseResolutionAttention, type ExpenseResolutionListItem } from "./expense-resolution-list";
import { getResolutionSubject } from "./expense-resolution-display";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";
import { canApproveExpense } from "./expense-access-model";
import { canManageAccounting, hasAccountingPermission, type ReimbursementMember } from "./reimbursement-domain";

export function expenseResolutionWorkLabel(
  resolution: Parameters<typeof canApproveExpense>[0] & Pick<ExpenseResolutionListItem,
    "expenseKind" | "creationSource" | "approvalSkipReason" | "workflowTransactionId" | "voucherStatus"
  > & Partial<Pick<ManagedExpenseResolution, "budgetSnapshot" | "budgetId" | "budgetOverReason">>,
  viewer?: ReimbursementMember,
  budgetCheckStatus: string | undefined = resolution.budgetSnapshot?.budgetCheckStatus,
) {
  if (!viewer?.active || isLegacySmallExpenseResolution(resolution)) return;
  if (canApproveExpense(resolution, viewer)) return "결재 차례";
  const managesAccounting = canManageAccounting(viewer.permissions);
  const ownDocument = resolution.authorization?.author_user_id === viewer.user_id;
  if (resolution.approvalStatus === "반려" && (ownDocument || managesAccounting)) return "반려 후 수정";
  if (resolution.approvalStatus === "작성중") {
    if ((ownDocument || managesAccounting) && needsBudgetAttention(resolution, budgetCheckStatus)) {
      return resolution.budgetId && budgetCheckStatus === "예산초과" ? "예산 부족" : "예산 귀속 확인";
    }
    if (ownDocument) return "초안 확인·상신";
  }
  if (!resolution.workflowTransactionId && canProcessPayment(resolution) && hasAccountingPermission(viewer, "PAY")) return "지급 처리";
}

export function isActionableExpenseResolution(...args: Parameters<typeof expenseResolutionWorkLabel>) {
  return Boolean(expenseResolutionWorkLabel(...args));
}

export type ExpenseResolutionFilters = {
  approvalStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  overdueOnly?: boolean;
  paymentStatus?: string;
  expenseKind?: string;
  evidenceStatus?: string;
  postApproval?: string;
  bankLinked?: string;
  spender?: string;
  accountTitle?: string;
  vendor?: string;
  pettyCashBatch?: string;
  query?: string;
};

export type ExpenseResolutionAlert = {
  id: string;
  label: string;
  resolutionId: string;
  severity: "warning" | "danger";
};

export function matchesExpenseResolutionAttention(resolution: ExpenseResolutionListItem, attention: ExpenseResolutionAttention) {
  if (attention === "accounting") return needsAccountingAttention(resolution);
  if (!isExpenseResolutionDocument(resolution)) return false;
  if (attention === "evidence") return !resolution.evidenceAttached;
  return needsBudgetAttention(resolution, resolution.budgetSnapshot.budgetCheckStatus);
}

function needsAccountingAttention(resolution: Pick<ExpenseResolutionListItem, "approvalStatus" | "paymentStatus" | "voucherStatus">) {
  return resolution.approvalStatus === "승인완료" && resolution.paymentStatus === "지급완료" && resolution.voucherStatus !== "전표확정";
}

function needsBudgetAttention(resolution: Pick<ExpenseResolutionListItem, "expenseKind" | "approvalStatus"> & Partial<Pick<ManagedExpenseResolution, "budgetId" | "budgetOverReason" | "projectName" | "actualExpenseDate">>, status?: string) {
  if (resolution.budgetOverReason?.trim() || (resolution.budgetId && status === "예산초과" && projectBudgetLabel(resolution))) return false;
  return status === "예산항목 선택 필요" || status === "예산초과"
    || (resolution.expenseKind === "BANK_POST_APPROVAL" && ["작성중", "반려"].includes(resolution.approvalStatus)
      && !resolution.budgetId);
}

export function filterExpenseResolutions<T extends ExpenseResolutionListItem>(resolutions: T[], filters: ExpenseResolutionFilters) {
  const query = filters.query?.trim().toLocaleLowerCase("ko-KR") ?? "";
  return resolutions.filter((resolution) => {
    const searchable = query && [
      resolution.resolutionNo,
      resolution.subject,
      getResolutionSubject(resolution),
      expenseProject(resolution),
      resolution.projectName,
      resolution.author,
      resolution.currentApprover,
      resolution.representativeVendorName,
      resolution.vendorName,
      resolution.representativeAccountTitle,
      resolution.expenseType,
      resolution.approvalStatus,
      resolution.paymentStatus,
      resolution.voucherNo,
    ].filter(Boolean).join(" ").toLocaleLowerCase("ko-KR");
    if (query && !searchable.includes(query)) return false;
    if (filters.approvalStatus && resolution.approvalStatus !== filters.approvalStatus) return false;
    if (filters.paymentStatus && resolution.paymentStatus !== filters.paymentStatus) return false;
    if (filters.expenseKind && (resolution.expenseKind ?? "GENERAL") !== filters.expenseKind) return false;
    if (filters.evidenceStatus && (resolution.evidenceStatus ?? "NONE") !== filters.evidenceStatus) return false;
    if (filters.postApproval === "YES" && !resolution.isPostApproval) return false;
    if (filters.postApproval === "NO" && resolution.isPostApproval) return false;
    if (filters.bankLinked === "YES" && !resolution.bankTransactionId) return false;
    if (filters.bankLinked === "NO" && resolution.bankTransactionId) return false;
    if (filters.spender && !(resolution.advancePayer ?? "").toLocaleLowerCase("ko-KR").includes(filters.spender.toLocaleLowerCase("ko-KR"))) return false;
    if (filters.accountTitle && ![resolution.representativeAccountTitle, ...(resolution.accountAllocations ?? []).map((item) => item.accountTitle), ...resolution.expenseItems.map((item) => item.accountTitle)].some((value) => value?.toLocaleLowerCase("ko-KR").includes(filters.accountTitle!.toLocaleLowerCase("ko-KR")))) return false;
    if (filters.vendor && ![resolution.vendorName, resolution.representativeVendorName, ...resolution.expenseItems.map((item) => item.vendorName)].some((value) => value?.toLocaleLowerCase("ko-KR").includes(filters.vendor!.toLocaleLowerCase("ko-KR")))) return false;
    if (filters.pettyCashBatch === "YES" && !isLegacySmallExpenseResolution(resolution)) return false;
    if (filters.pettyCashBatch === "NO" && isLegacySmallExpenseResolution(resolution)) return false;
    const filterDate = resolution.actualExpenseDate ?? resolution.createdAt;
    if (filters.dateFrom && filterDate < filters.dateFrom) return false;
    if (filters.dateTo && filterDate > filters.dateTo) return false;
    if (filters.overdueOnly && !isSettlementOverdue(resolution)) return false;
    return true;
  });
}

export function buildExpenseResolutionAlerts(resolutions: ManagedExpenseResolution[], today: string): ExpenseResolutionAlert[] {
  return resolutions.flatMap((resolution) => {
    const alerts: ExpenseResolutionAlert[] = [];
    if (resolution.approvalStatus === "승인완료" && resolution.paymentStatus === "지급대기" && resolution.plannedPaymentDate && resolution.plannedPaymentDate < today) {
      alerts.push({ id: `${resolution.id}-payment`, label: `지급예정일 ${resolution.plannedPaymentDate} 경과`, resolutionId: resolution.id, severity: "danger" });
    }
    if (isSettlementOverdue(resolution, today)) {
      alerts.push({ id: `${resolution.id}-settlement`, label: `정산기한 ${resolution.settlementDueDate} 경과`, resolutionId: resolution.id, severity: "danger" });
    }
    if (resolution.paymentStatus === "지급완료" && !resolution.transferReceiptStatus?.includes("완료")) {
      alerts.push({ id: `${resolution.id}-receipt`, label: "이체확인증 첨부 필요", resolutionId: resolution.id, severity: "warning" });
    }
    return alerts;
  });
}

export function getExpenseResolutionDashboard(resolutions: ManagedExpenseResolution[], today: string) {
  const alerts = buildExpenseResolutionAlerts(resolutions, today);
  return {
    alertCount: alerts.length,
    overdueSettlementCount: alerts.filter((alert) => alert.id.endsWith("-settlement")).length,
    paidAmount: resolutions.filter((item) => item.paymentStatus === "지급완료").reduce((sum, item) => sum + (item.actualPaidAmount ?? item.totalPaymentAmount), 0),
    voucherWaitingCount: resolutions.filter((item) => item.paymentStatus === "지급완료" && item.voucherStatus !== "전표확정").length,
  };
}

function isSettlementOverdue(resolution: Pick<ExpenseResolutionListItem, "settlementDueDate" | "settlementStatus">, today = new Date().toISOString().slice(0, 10)) {
  return Boolean(resolution.settlementDueDate && resolution.settlementDueDate < today && !["정산완료", "정산없음"].includes(resolution.settlementStatus));
}
