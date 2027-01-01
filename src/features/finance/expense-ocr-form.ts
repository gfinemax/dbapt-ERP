import { calculateBatchEvidenceSettlement } from "./expense-batch-settlement";
import { recommendExpenseBudget, recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import { normalizeEvidenceVendorFields, normalizeVendorName } from "./expense-evidence";
import {
  buildSingleExpenseItemsFromOcr,
  createAccountAllocation,
  createBatchExpenseItemFromEvidence,
  getDefaultEvidenceStatus,
  mapEvidenceTypeToComplianceKind,
  reindexBatchItems,
  summarizeSingleExpenseItems,
  toNumber,
} from "./expense-resolution-calculations";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { transactionEvidenceTypeOptions } from "./expense-resolution-options";
import type { AccountAllocation, EvidenceType, ResolutionFormState } from "./expense-resolution-types";

export function applyEvidenceOcrToFormState(
  current: ResolutionFormState,
  id: string,
  { quick, expenseDetails, bankTransactions, automatic }: Pick<ExpenseResolutionFormOptions, "expenseDetails" | "bankTransactions"> & {
    quick: boolean;
    automatic: boolean;
  },
): ResolutionFormState {
  const evidence = current.evidenceFiles.find((file) => file.id === id);
  if (!evidence) return current;
  const ocr = normalizeEvidenceVendorFields(evidence.ocrData);
  const detectedEvidenceType = ocr.normalizedEvidenceType ?? evidence.evidenceType ?? current.evidenceType;
  const evidenceKind = current.evidenceKind === "NONE" || quick ? mapEvidenceTypeToComplianceKind(detectedEvidenceType) : current.evidenceKind;
  const evidenceStatus = current.evidenceStatus === "NONE" || quick ? getDefaultEvidenceStatus(evidenceKind) : current.evidenceStatus;
  const ocrItemNames = ocr.items?.map((item) => item.itemName).filter(Boolean) ?? [];
  const budgetRecommendation = recommendExpenseBudget({
    itemName: ocrItemNames.join(" ") || ocr.itemName,
    reason: current.reason,
    vendorBusinessCategory: ocr.issuerBusinessCategory,
    vendorBusinessType: ocr.issuerBusinessType,
    vendorName: ocr.issuer,
  });
  const expenseDetailRecommendation = recommendOperatingExpenseDetail(expenseDetails, {
    evidenceText: ocr.recognizedText,
    itemName: ocrItemNames.join(" ") || ocr.itemName,
    reason: current.reason,
    subject: current.subject,
    vendorBusinessCategory: ocr.issuerBusinessCategory,
    vendorBusinessType: ocr.issuerBusinessType,
    vendorName: ocr.issuer,
  });
  const next = {
    ...current,
    bankPaymentLabel: current.bankPaymentLabel || (/현금카드|캐시카드/.test(ocr.cardMethod ?? "")
      ? "캐시카드(즉시출금)" : ocr.cardMethod === "체크카드" ? "체크카드(즉시출금)" : undefined),
    budgetItem: automatic ? expenseDetailRecommendation?.detail.budgetItem ?? budgetRecommendation?.budgetItem ?? current.budgetItem : current.budgetItem,
    budgetRecommendation: automatic ? expenseDetailRecommendation?.recommendation ?? budgetRecommendation : current.budgetRecommendation,
    budgetPeriod: ocr.documentDate?.slice(0, 7) ?? current.budgetPeriod,
    accountingDate: quick && ocr.documentDate ? ocr.documentDate : current.accountingDate,
    plannedPaymentDate: ocr.documentDate ?? current.plannedPaymentDate,
    evidenceKind,
    evidenceStatus,
    missingEvidenceReason: evidenceStatus === "DEFICIENT" || evidenceStatus === "NONE" ? current.missingEvidenceReason : "",
    evidenceFiles: current.evidenceFiles.map((file) => file.id === id ? { ...file, ocrStatus: "CONFIRMED" as const } : file),
    vendorName: ocr.issuer ? normalizeVendorName(ocr.issuer) : current.vendorName,
    evidenceType: transactionEvidenceTypeOptions.includes(ocr.normalizedEvidenceType as EvidenceType)
      ? ocr.normalizedEvidenceType as EvidenceType
      : current.evidenceType,
    vendorAddress: ocr.issuerAddress ?? current.vendorAddress,
    vendorBusinessCategory: ocr.issuerBusinessCategory ?? current.vendorBusinessCategory,
    vendorBusinessNumber: ocr.issuerBusinessNumber ?? current.vendorBusinessNumber,
    vendorBusinessType: ocr.issuerBusinessType ?? current.vendorBusinessType,
    vendorContact: ocr.issuerContact ?? current.vendorContact,
    vendorRepresentative: ocr.issuerRepresentative ?? current.vendorRepresentative,
    expenseDetailId: automatic ? expenseDetailRecommendation?.detail.id ?? current.expenseDetailId : current.expenseDetailId,
    operationExpenseDetail: automatic ? expenseDetailRecommendation?.detail.name ?? current.operationExpenseDetail : current.operationExpenseDetail,
    accountAllocations: automatic && budgetRecommendation && current.accountAllocations.length === 1
      ? current.accountAllocations.map((allocation) => ({
          ...allocation,
          accountTitle: expenseDetailRecommendation?.detail.accountTitle ?? budgetRecommendation.accountTitle,
          budgetItem: budgetRecommendation.budgetItem,
          description: ocr.itemName ?? allocation.description,
        }))
      : current.accountAllocations,
  };
  if (current.resolutionType === "BATCH") {
    const existingItems = current.batchItems.filter((item) => item.evidenceId !== id);
    const batchItems = reindexBatchItems([...existingItems, createBatchExpenseItemFromEvidence(evidence, existingItems.length + 1, current.reason)]);
    const settlement = calculateBatchEvidenceSettlement({ advancePaidAmount: toNumber(current.advancePaidAmount), evidenceFiles: next.evidenceFiles });
    return {
      ...next,
      actualUsedAmount: current.expenseTiming === "SETTLEMENT" ? String(settlement.confirmedReceiptTotal) : current.actualUsedAmount,
      batchItems,
      settlementDifferenceAction: settlement.action === "REFUND_REQUIRED" ? "환급필요" : settlement.action === "ADDITIONAL_PAYMENT" ? "추가지급" : "차액없음",
    };
  }
  if (!current.singleItems.length) return next;

  const linkedTotal = current.bankTransactions.reduce((sum, entry) => sum + entry.amount, 0)
    || bankTransactions.find((bank) => bank.id === current.bankTransactionId)?.withdrawalAmount;
  if (linkedTotal && (ocr.totalAmount !== linkedTotal || current.bankTransactions.length > 1)) return next;
  const items = buildSingleExpenseItemsFromOcr(ocr, current.singleItems);
  const summary = summarizeSingleExpenseItems(items);
  const recommendedAllocations = items.map((item) => ({
    item,
    recommendation: recommendExpenseBudget({
      itemName: item.itemName,
      reason: current.reason,
      vendorBusinessCategory: ocr.issuerBusinessCategory,
      vendorBusinessType: ocr.issuerBusinessType,
      vendorName: ocr.issuer,
    }),
  })).filter((entry) => entry.recommendation);
  const allocationGroups = new Map<string, AccountAllocation>();
  for (const { item, recommendation } of recommendedAllocations) {
    if (!recommendation) continue;
    const existing = allocationGroups.get(recommendation.budgetItem);
    allocationGroups.set(recommendation.budgetItem, existing
      ? { ...existing, amount: String(toNumber(existing.amount) + item.totalAmount), description: `${existing.description}, ${item.itemName}` }
      : createAccountAllocation({ accountTitle: recommendation.accountTitle, amount: String(item.totalAmount), budgetItem: recommendation.budgetItem, description: item.itemName }));
  }
  const allocations = allocationGroups.size && automatic
    ? Array.from(allocationGroups.values())
    : next.accountAllocations.length === 1
      ? next.accountAllocations.map((allocation) => ({ ...allocation, amount: String(summary.totalAmount) }))
      : next.accountAllocations;
  return {
    ...next,
    accountAllocations: allocations,
    singleItems: summary.items,
    supplyAmount: String(summary.supplyAmount),
    vat: String(summary.vatAmount),
  };
}
