import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import { withdrawalDraftSubject } from "./expense-resolution-form-options";
import { cleanExpenseSubject, getResolutionSubject } from "./expense-resolution-display";
import { getCurrentDateIso } from "./expense-resolution-calculations";
import { resolveExpenseApprovalRoute } from "./expense-approval-routing";
import type { EvidenceKind, EvidenceStatus, ExpenseKind } from "./expense-compliance";
import { getExpenseBudgetPeriod } from "./expense-resolution-budget-link";
import {
  createBatchExpenseItem,
  createSingleExpenseItem,
  getSingleExpenseTaxCategory,
  createAccountAllocation,
  getResolutionPaymentTargetId,
  applyPaymentTarget,
} from "./expense-resolution-calculations";
import { normalizeExpenseTiming, normalizeInputMethod, normalizeResolutionMode, type ExpenseBurdenType } from "./expense-resolution-domain";
import { approvalSkipReasons, currentUserName, resolutionNoPrefix } from "./expense-resolution-options";
import type { ManagedExpenseResolution, ResolutionFormState, PaymentMethod, EvidenceType } from "./expense-resolution-types";
import type { QuickExpenseConversionDraft } from "./quick-expense-conversion-repository";
import { isDirector } from "@/features/approval/approval-effective-policy";

export function createEditFormState(resolution: ManagedExpenseResolution): ResolutionFormState {
  const bankPost = resolution.expenseKind === "BANK_POST_APPROVAL";
  return {
    creationSource: resolution.creationSource ?? (resolution.approvalDocumentId ? "APPROVAL_LINKED" : "DIRECT"),
    approvalDocumentId: resolution.approvalDocumentId ?? "",
    approvalDocumentNo: resolution.approvalDocumentNo ?? "",
    approvalSkipReason: resolution.approvalSkipReason ?? "",
    approvalSkipReasonDetail: resolution.approvalSkipReason && !approvalSkipReasons.includes(resolution.approvalSkipReason) && resolution.approvalSkipReason !== "소액경비 일괄결의" ? resolution.approvalSkipReason : "",
    approvalRoute: resolveExpenseApprovalRoute(resolution),
    approvalRecordKind: resolution.approvalPolicy?.kind ?? "CURRENT",
    originalApprovalDate: resolution.approvalPolicy?.kind === "HISTORICAL" ? resolution.approvalPolicy.referenceDate : "",
    originalApprovalReference: resolution.approvalPolicy?.originalReference ?? "",
    expenseKind: resolution.expenseKind ?? "GENERAL",
    accountingDate: resolution.accountingDate ?? resolution.actualExpenseDate ?? resolution.createdAt,
    actualExpenseDate: resolution.actualExpenseDate ?? "",
    evidenceKind: resolution.evidenceKind ?? "NONE",
    evidenceStatus: resolution.evidenceStatus ?? "NONE",
    missingEvidenceReason: resolution.missingEvidenceReason ?? "",
    bankTransactionId: resolution.bankTransactionId ?? "",
    bankTransactions: resolution.bankTransactions?.map((transaction) => ({ ...transaction })) ?? [],
    cardTransactionId: resolution.cardTransactionId ?? "",
    cardLastFour: resolution.cardLastFour ?? "",
    cardReconciliationStatus: resolution.cardReconciliationStatus ?? (resolution.cardTransactionId ? "MATCHED" : "PENDING"),
    cardSettlementMode: resolution.cardSettlementMode ?? (resolution.cardTransactionId ? "CARD_BILLING" : "BANK_DIRECT"),
    cardVerificationSource: resolution.cardVerificationSource ?? (resolution.cardTransactionId ? "CARD_TRANSACTION" : undefined),
    settlementRecipient: resolution.settlementRecipient ?? resolution.accountHolder ?? "",
    settlementCompletedAt: resolution.settlementCompletedAt ?? "",
    accountHolder: resolution.accountHolder ?? "",
    author: resolution.author,
    advancePaidAmount: String(resolution.advancePaidAmount ?? ""),
    advancePaidAt: resolution.advancePaidAt ?? "",
    advancePayer: resolution.advancePayer ?? "",
    advancePaymentMethod: (resolution.advancePaymentMethod as PaymentMethod | undefined) ?? "계좌이체",
    actualUsedAmount: String(resolution.actualUsedAmount ?? ""),
    budgetItem: resolution.resolutionType === "BATCH" ? "운영비 > 임대료" : resolution.budgetItem,
    budgetRecommendation: null,
    budgetOverReason: resolution.budgetOverReason ?? "",
    budgetPeriod: getExpenseBudgetPeriod(resolution),
    batchItems: resolution.resolutionType === "BATCH" ? resolution.expenseItems.map((item) => ({ ...item })) : [createBatchExpenseItem(1)],
    singleItems: resolution.singleItems?.length
      ? resolution.singleItems.map((item) => createSingleExpenseItem({
          ...item,
          taxCategory: getSingleExpenseTaxCategory(item),
          ...(resolution.expenseKind === "BANK_POST_APPROVAL" && !item.vatMode && !item.vatAmount
            ? { vatMode: "UNKNOWN" as const, taxCategory: "PENDING" as const } : {}),
        }))
      : [createSingleExpenseItem({
          itemName: resolution.operationExpenseDetail,
          quantity: "1",
          taxCategory: resolution.supplyAmount > 0 && resolution.vat === 0 ? "NO_VAT" : "TAXABLE",
          unitPrice: String(resolution.supplyAmount),
          vatAmount: resolution.vat,
        })],
    accountAllocations: resolution.accountAllocations?.length
      ? resolution.accountAllocations.map((allocation) => ({ ...allocation }))
      : [createAccountAllocation({ accountTitle: resolution.representativeAccountTitle || resolution.expenseType, amount: String(resolution.totalPaymentAmount), budgetItem: resolution.budgetItem })],
    batchPaymentMode: resolution.batchPaymentMode,
    createdAt: resolution.createdAt,
    evidenceFiles: resolution.evidenceFiles?.map((file) => ({ ...file, ocrData: { ...file.ocrData } })) ?? [],
    evidenceType: resolution.evidenceType ?? "기타",
    expenseType: resolution.expenseType,
    expenseTiming: bankPost ? "REIMBURSEMENT" : normalizeExpenseTiming(resolution),
    executionMethod: bankPost ? "AUTHORIZATION_ONLY" : resolution.executionMethod ?? "VENDOR_DIRECT",
    expenseBurdenType: bankPost ? "ORGANIZATION_PAID" : resolution.expenseBurdenType ?? "EMPLOYEE_PREPAID",
    inputMethod: normalizeInputMethod(resolution),
    quickEntryMode: !bankPost && (resolution.cardReconciliationStatus || resolution.cardTransactionId || resolution.bankTransactionId || resolution.bankTransactions?.length) ? "BUDGET_DIRECT" : "NONE",
    quickPaymentMethod: resolution.expenseBurdenType === "CORPORATE_CARD" || resolution.cardReconciliationStatus || resolution.cardTransactionId
      ? "CORPORATE_CARD"
      : resolution.bankTransactionId
        ? "BANK_TRANSFER"
        : resolution.expenseKind === "PERSONAL_REIMBURSEMENT"
          ? "PERSONAL_PREPAID"
          : resolution.expenseBurdenType === "CASH"
            ? "CASH"
            : "BANK_TRANSFER",
    quickExpenseCategory: resolution.subject.includes("택시") ? "택시" : resolution.subject.includes("주차") ? "주차" : resolution.subject.includes("통행료") ? "통행료" : resolution.subject.includes("식대") ? "식대" : resolution.subject.includes("소모품") ? "소모품" : "기타",
    memo: resolution.memo ?? "",
    operationExpenseDetail: resolution.operationExpenseDetail,
    expenseDetailId: resolution.expenseDetailId ?? "",
    paymentTargetId: getResolutionPaymentTargetId(resolution),
    paymentAccountNo: resolution.paymentAccountNo ?? "",
    paymentBank: resolution.paymentBank ?? "",
    paymentFlowType: bankPost ? "사후정산" : resolution.paymentFlowType,
    plannedPaymentDate: bankPost ? resolution.actualExpenseDate ?? "" : resolution.plannedPaymentDate,
    postApprovalReason: resolution.postApprovalReason ?? "",
    bankPaymentLabel: resolution.paymentMethod,
    originalResolutionId: resolution.originalResolutionId ?? "",
    settlementDueDate: resolution.settlementDueDate ?? "",
    settlementManager: resolution.settlementManager ?? "",
    reason: resolution.reason ?? "",
    relatedContract: resolution.relatedContract ?? "",
    relatedMeeting: resolution.relatedMeeting ?? "",
    usageDetails: resolution.usageDetails,
    resolutionNo: resolution.resolutionNo,
    resolutionMode: normalizeResolutionMode(resolution),
    subject: resolution.subject?.trim() ? getResolutionSubject(resolution) : "",
    resolutionType: resolution.resolutionType,
    projectName: resolution.projectName,
    voucherCreationMode: resolution.voucherCreationMode,
    settlementDifferenceAction: resolution.settlementDifferenceAction ?? "차액없음",
    supplyAmount: String(resolution.supplyAmount),
    vat: String(resolution.vat),
    vendorName: resolution.vendorName === "거래처 미입력" ? "" : resolution.vendorName,
    vendorId: resolution.vendorId ?? "",
    vendorAddress: resolution.vendorAddress ?? "",
    vendorBusinessCategory: resolution.vendorBusinessCategory ?? "",
    vendorBusinessNumber: resolution.vendorBusinessNumber ?? "",
    vendorBusinessType: resolution.vendorBusinessType ?? "",
    vendorContact: resolution.vendorContact ?? "",
    vendorRepresentative: resolution.vendorRepresentative ?? "",
  };
}

export function createFormState(nextNo: string, currentDate = getCurrentDateIso(), authorLabel = currentUserName): ResolutionFormState {
  return applyPaymentTarget({
    creationSource: "DIRECT",
    approvalDocumentId: "",
    approvalDocumentNo: "",
    approvalSkipReason: "",
    approvalSkipReasonDetail: "",
    approvalRoute: isDirector(authorLabel) ? "DIRECTOR_FULL" : "SECRETARY_CHAIR",
    approvalRecordKind: "CURRENT", originalApprovalDate: "", originalApprovalReference: "",
    expenseKind: "GENERAL",
    accountingDate: currentDate,
    actualExpenseDate: "",
    evidenceKind: "NONE",
    evidenceStatus: "NONE",
    missingEvidenceReason: "",
    bankTransactionId: "",
    bankTransactions: [],
    cardTransactionId: "",
    cardLastFour: "",
    cardReconciliationStatus: "PENDING",
    cardSettlementMode: "CARD_BILLING",
    cardVerificationSource: undefined,
    settlementRecipient: "",
    settlementCompletedAt: "",
    resolutionNo: nextNo,
    resolutionMode: "SINGLE",
    subject: "",
    resolutionType: "SINGLE",
    projectName: "",
    createdAt: currentDate,
    author: authorLabel,
    plannedPaymentDate: "",
    paymentFlowType: "사전결의",
    expenseTiming: "ADVANCE",
    executionMethod: "VENDOR_DIRECT",
    expenseBurdenType: "EMPLOYEE_PREPAID",
    inputMethod: "MANUAL",
    quickEntryMode: "NONE",
    quickPaymentMethod: "CORPORATE_CARD",
    quickExpenseCategory: "택시",
    expenseType: "운영비",
    operationExpenseDetail: "기타",
    expenseDetailId: "",
    budgetPeriod: currentDate.slice(0, 7),
    budgetItem: "",
    budgetRecommendation: null,
    budgetOverReason: "",
    batchItems: [createBatchExpenseItem(1)],
    singleItems: [createSingleExpenseItem()],
    accountAllocations: [createAccountAllocation()],
    batchPaymentMode: "ITEM",
    voucherCreationMode: "ITEM_VOUCHER",
    vendorName: "",
    vendorId: "",
    vendorAddress: "",
    vendorBusinessCategory: "",
    vendorBusinessNumber: "",
    vendorBusinessType: "",
    vendorContact: "",
    vendorRepresentative: "",
    paymentTargetId: "manual",
    paymentBank: "",
    paymentAccountNo: "",
    accountHolder: "",
    supplyAmount: "0",
    vat: "0",
    advancePaidAt: "",
    advancePayer: "",
    advancePaymentMethod: "계좌이체",
    advancePaidAmount: "0",
    actualUsedAmount: "0",
    settlementDifferenceAction: "차액없음",
    postApprovalReason: "",
    originalResolutionId: "",
    settlementDueDate: "",
    settlementManager: authorLabel,
    reason: "",
    relatedContract: "",
    relatedMeeting: "",
    evidenceFiles: [],
    evidenceType: "영수증",
    memo: "",
  }, "manual");
}

export function createQuickExpenseConversionFormState(source: QuickExpenseConversionDraft, nextNo: string, authorLabel: string): ResolutionFormState {
  const base = createFormState(nextNo, source.occurredDate, authorLabel);
  const evidenceKind: EvidenceKind = source.evidenceKind === "CARD_TRANSACTION" ? "CARD_RECEIPT"
    : source.evidenceKind === "RECEIPT" ? "SIMPLE_RECEIPT"
      : source.evidenceKind === "BANK_TRANSFER" ? "BANK_TRANSFER"
        : source.evidenceKind === "ALTERNATIVE" ? "OTHER_ALTERNATIVE" : "NONE";
  const evidenceStatus: EvidenceStatus = ["QUALIFIED", "GENERAL", "ALTERNATIVE"].includes(source.evidenceStatus)
    ? source.evidenceStatus as EvidenceStatus : "NONE";
  const expenseBurdenType: ExpenseBurdenType = source.paymentMethod === "CORPORATE_CARD" ? "CORPORATE_CARD"
    : ["BANK_TRANSFER", "AUTO_DEBIT"].includes(source.paymentMethod) ? "ORGANIZATION_PAID"
      : source.paymentMethod === "CASH" ? "CASH" : "EMPLOYEE_PREPAID";
  const expenseKind: ExpenseKind = source.paymentMethod === "PERSONAL_PREPAID" ? "PERSONAL_REIMBURSEMENT" : "GENERAL";
  const isBankVerifiedCard = source.paymentMethod === "CORPORATE_CARD" && Boolean(source.bankTransactionId);
  const amount = String(source.amount);
  return {
    ...base,
    accountingDate: source.occurredDate,
    actualExpenseDate: source.occurredDate,
    plannedPaymentDate: source.occurredDate,
    paymentFlowType: "사후정산",
    expenseTiming: "REIMBURSEMENT",
    executionMethod: source.paymentMethod === "CORPORATE_CARD" ? "CORPORATE_CARD" : "AUTHORIZATION_ONLY",
    expenseBurdenType,
    expenseKind,
    approvalSkipReason: source.approvalSkipReason,
    bankTransactionId: isBankVerifiedCard ? "" : source.bankTransactionId ?? "",
    bankTransactions: isBankVerifiedCard && source.bankTransactionId ? [{
      amount: source.amount,
      description: source.usageDescription,
      id: source.bankTransactionId,
      itemId: `quick-bank-${source.bankTransactionId}`,
      transactionDate: source.occurredDate,
    }] : [],
    cardTransactionId: source.cardTransactionId ?? "",
    cardReconciliationStatus: source.cardTransactionId || isBankVerifiedCard ? "MATCHED" : "PENDING",
    cardSettlementMode: isBankVerifiedCard ? "BANK_DIRECT" : "CARD_BILLING",
    cardVerificationSource: isBankVerifiedCard ? "BANK_TRANSACTION" : source.cardTransactionId ? "CARD_TRANSACTION" : undefined,
    budgetItem: source.budgetItem,
    expenseDetailId: source.expenseDetailId ?? "",
    operationExpenseDetail: source.usageDescription,
    subject: cleanExpenseSubject(source.usageDescription),
    vendorName: source.counterparty,
    reason: source.usageDescription,
    quickEntryMode: "BUDGET_DIRECT",
    quickPaymentMethod: source.paymentMethod,
    singleItems: [createSingleExpenseItem({ itemName: source.usageDescription, quantity: "1", vatMode: "UNKNOWN", taxCategory: "PENDING", unitPrice: amount })],
    accountAllocations: [createAccountAllocation({ amount, budgetItem: source.budgetItem, description: source.usageDescription })],
    supplyAmount: amount,
    vat: "0",
    actualUsedAmount: amount,
    postApprovalReason: "간편지출에서 정식 지출결의로 전환",
    settlementRecipient: expenseKind === "PERSONAL_REIMBURSEMENT" ? authorLabel : "",
    evidenceFiles: source.evidenceFiles,
    evidenceKind,
    evidenceStatus,
    evidenceType: (["세금계산서", "계산서", "영수증", "현금영수증", "이체확인증", "계약서", "견적서", "의결서"] as string[]).includes(source.evidenceFiles[0]?.evidenceType ?? "")
      ? source.evidenceFiles[0]!.evidenceType as EvidenceType : "기타",
  };
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function getNextResolutionNo(resolutions: Pick<ManagedExpenseResolution, "resolutionNo">[], currentDate = getCurrentDateIso(), prefix = resolutionNoPrefix) {
  const year = currentDate.slice(0, 4);
  const resolutionNoPattern = new RegExp(`^${escapeRegExp(prefix)}-${year}-(\\d+)$`);
  const maxSequence = resolutions.reduce((max, resolution) => {
    const match = resolution.resolutionNo.match(resolutionNoPattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  return `${prefix}-${year}-${String(maxSequence + 1).padStart(4, "0")}`;
}

export function getNextResolutionNoForLoadedPage(resolutions: Pick<ManagedExpenseResolution, "resolutionNo">[], serverSuggestion?: string) {
  const localSuggestion = getNextResolutionNo(resolutions);
  return serverSuggestion && serverSuggestion > localSuggestion ? serverSuggestion : localSuggestion;
}

export function createBankTransactionDraftFormState(transaction: BankTransactionResolutionCandidate, nextNo: string, author: string): ResolutionFormState {
  const amount = transaction.withdrawalAmount;
  const sourceDate = transaction.sourceTransactionDate ?? transaction.transactedAt.slice(0, 10);
  return {
    ...createFormState(nextNo, undefined, author),
    accountingDate: sourceDate,
    quickPaymentMethod: "BANK_TRANSFER",
    actualExpenseDate: sourceDate,
    budgetPeriod: sourceDate.slice(0, 7),
    subject: withdrawalDraftSubject(transaction),
    bankTransactionId: transaction.id,
    evidenceKind: "BANK_TRANSFER",
    evidenceStatus: "GENERAL",
    expenseKind: "BANK_POST_APPROVAL",
    expenseTiming: "REIMBURSEMENT",
    expenseBurdenType: "ORGANIZATION_PAID",
    executionMethod: "AUTHORIZATION_ONLY",
    paymentFlowType: "사후정산",
    plannedPaymentDate: sourceDate,
    accountAllocations: [createAccountAllocation({ amount: String(amount), description: transaction.description })],
    reason: transaction.description,
    singleItems: [createSingleExpenseItem({ itemName: transaction.description, quantity: "1", vatMode: "UNKNOWN", taxCategory: "PENDING", unitPrice: String(amount) })],
    supplyAmount: String(amount),
    vat: "0",
    vendorName: transaction.counterparty || transaction.description,
  };
}
