import { resolveBudgetProfile } from "./budget-profile-lookup";
import { recommendExpenseBudget } from "./expense-budget-recommendation";
import type { EvidenceKind, EvidenceStatus } from "./expense-compliance";
import { type ExpenseEvidenceAttachment, normalizeEvidenceVendorFields, type EvidenceOcrData } from "./expense-evidence";
import { projectAnnualExpenseBudget } from "./expense-resolution-budget-refresh";
import { expenseResolutionTypeOptions, type ExpenseResolutionType } from "./expense-resolution-data";
import type { ExpenseBurdenType, ExpenseTiming } from "./expense-resolution-domain";
import { paymentTargets } from "./expense-resolution-options";
import type {
  ApprovalStep,
  ExpenseResolutionHistoryItem,
  BudgetCheckStatus,
  BudgetProfile,
  ApprovalStatus,
  BudgetSnapshot,
  BatchExpenseItem,
  ManagedExpenseResolution,
  ResolutionFormState,
  PaymentTarget,
  SingleExpenseItem,
  AccountAllocation,
  SingleExpenseTaxCategory,
  BatchBudgetStatus,
  ResolutionDocumentType,
} from "./expense-resolution-types";
import { calculateTax } from "./expense-tax";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import { getOrganizationExpenseApprovalLine } from "@/features/approval/organization-approval-line";
import { buildDocumentPdfFileName } from "@/features/shared/document-print-filename";

export function mapEvidenceTypeToComplianceKind(value: string): EvidenceKind {
  if (value.includes("세금계산서")) return "E_TAX_INVOICE";
  if (value.includes("계산서")) return "INVOICE";
  if (value.includes("카드")) return "CARD_RECEIPT";
  if (value.includes("현금영수증")) return "CASH_RECEIPT";
  if (value.includes("영수증")) return "SIMPLE_RECEIPT";
  if (value.includes("이체")) return "BANK_TRANSFER";
  return "OTHER_ALTERNATIVE";
}

export function getDefaultEvidenceStatus(kind: EvidenceKind): EvidenceStatus {
  if (["E_TAX_INVOICE", "INVOICE", "CARD_RECEIPT", "CASH_RECEIPT"].includes(kind)) return "QUALIFIED";
  if (["EXPENSE_FACT_CONFIRMATION", "OTHER_ALTERNATIVE"].includes(kind)) return "ALTERNATIVE";
  if (kind === "NONE") return "NONE";
  return "GENERAL";
}

export function buildApprovalLine(): ApprovalStep[] {
  return getOrganizationExpenseApprovalLine();
}

export function getApproverLabel(step?: ApprovalStep) {
  return step ? `${step.approver} ${step.role}` : "";
}

export function splitActorLabel(actorLabel: string) {
  if (actorLabel === "시스템") {
    return { actorName: "시스템", actorTitle: "" };
  }

  const parts = actorLabel.trim().split(/\s+/);
  if (parts.length <= 1) {
    return { actorName: actorLabel, actorTitle: "" };
  }

  return {
    actorName: parts.slice(0, -1).join(" "),
    actorTitle: parts.at(-1) ?? "",
  };
}

export function formatHistoryActor(item: ExpenseResolutionHistoryItem) {
  return item.actorTitle ? `${item.actorName} ${item.actorTitle}` : item.actorName;
}

export function getBudgetCheckStatus(remainingBudgetAmount: number, budgetUsageRate: number): BudgetCheckStatus {
  if (remainingBudgetAmount < 0) {
    return "예산초과";
  }
  if (budgetUsageRate >= 80) {
    return "주의";
  }
  return "정상";
}

export function createBudgetSnapshot(
  budgetItem: string,
  requestAmount: number,
  requestedBudgetPeriod: string | undefined,
  budgetProfiles: Record<string, BudgetProfile>,
  currentBudgetId?: string,
  currentBudgetMonth?: string,
  currentApprovalStatus?: ApprovalStatus,
  currentResolutionAmount = 0,
  currentId?: string,
): BudgetSnapshot {
  const selectedProfile = resolveBudgetProfile(budgetItem, requestedBudgetPeriod, budgetProfiles);
  const profile = selectedProfile ?? {
    budgetPeriod: requestedBudgetPeriod ?? getCurrentDateIso().slice(0, 7),
    calculationBasis: "예산항목을 선택해 주세요.",
    currentAnnualBudgetAmount: 0,
    monthlyBudgetAmount: 0,
    paymentWaitingAmount: 0,
    pendingApprovalAmount: 0,
    previousAnnualBudgetAmount: 0,
    usedAmount: 0,
  };
  const currentRequestAmount = requestAmount;
  const paid = currentId && selectedProfile?.paidResolutionIds?.includes(currentId);
  const currentIncludedAmount = selectedProfile?.budgetId
    && currentBudgetId === selectedProfile.budgetId
    && currentBudgetMonth === `${requestedBudgetPeriod}-01`
    && (paid || currentApprovalStatus === "작성중" || currentApprovalStatus === "승인대기")
    ? currentResolutionAmount
    : 0;
  const expectedUsedAmount = profile.usedAmount + (profile.reservedAmount ?? profile.paymentWaitingAmount) + profile.pendingApprovalAmount - currentIncludedAmount + currentRequestAmount;
  const remainingBudgetAmount = selectedProfile ? profile.monthlyBudgetAmount - expectedUsedAmount : 0;
  const annual = selectedProfile && projectAnnualExpenseBudget(selectedProfile, currentRequestAmount - (paid || currentApprovalStatus === "승인대기" ? currentIncludedAmount : 0));
  const budgetUsageRate = annual ? annual.usageRate : selectedProfile && profile.monthlyBudgetAmount > 0 ? Number(((expectedUsedAmount / profile.monthlyBudgetAmount) * 100).toFixed(1)) : 0;

  return {
    ...profile,
    paidResolutionIds: undefined,
    budgetCheckStatus: selectedProfile ? getBudgetCheckStatus(annual ? annual.remaining : remainingBudgetAmount, budgetUsageRate) : "예산항목 선택 필요",
    budgetPeriod: requestedBudgetPeriod ?? profile.budgetPeriod,
    budgetUsageRate,
    currentRequestAmount,
    expectedUsedAmount,
    remainingBudgetAmount,
    annualRemainingAmount: annual ? annual.remaining : undefined,
  };
}

export function createBatchExpenseItem(itemNo: number, overrides: Partial<BatchExpenseItem> = {}): BatchExpenseItem {
  const baseItem: BatchExpenseItem = {
    accountTitle: "",
    allocatedBudget: 0,
    budgetItem: "",
    budgetStatus: "NORMAL",
    currentRequestAmount: 0,
    description: "",
    actualSpender: "",
    businessPurpose: "",
    evidenceFileName: "",
    evidenceKind: "NONE",
    evidenceStatus: "NONE",
    evidenceType: "",
    executedAmount: 0,
    expenseDate: getCurrentDateIso(),
    expenseType: "기타",
    id: `batch-item-${itemNo}-${Date.now()}`,
    itemNo,
    itemTitle: "",
    memo: "",
    overBudgetAmount: 0,
    overBudgetReason: "",
    paymentMethod: "계좌이체",
    paymentStatus: "지급전",
    remainingBudget: 0,
    supplyAmount: "0",
    totalAmount: 0,
    vatAmount: "0",
    vendorName: "",
  };

  return calculateBatchExpenseItem({ ...baseItem, ...overrides, itemNo });
}

export function getPaymentTarget(id: string) {
  return paymentTargets.find((target) => target.id === id) ?? paymentTargets.find((target) => target.id === "manual")!;
}

export function getResolutionPaymentTargetId(resolution: Pick<ManagedExpenseResolution, "accountHolder" | "paymentAccountNo" | "paymentBank" | "paymentTargetId">) {
  if (resolution.paymentTargetId && paymentTargets.some((target) => target.id === resolution.paymentTargetId)) {
    return resolution.paymentTargetId;
  }

  const matchingTarget = paymentTargets.find((target) => (
    target.id !== "manual"
    && target.accountHolder === resolution.accountHolder
    && target.accountNumber === resolution.paymentAccountNo
    && target.bankName === resolution.paymentBank
  ));
  return matchingTarget?.id ?? "manual";
}

export function applyPaymentTarget(formState: ResolutionFormState, paymentTargetId: string): ResolutionFormState {
  const target = getPaymentTarget(paymentTargetId);

  return {
    ...formState,
    accountHolder: target.accountHolder,
    paymentAccountNo: target.accountNumber,
    paymentBank: target.bankName,
    paymentTargetId: target.id,
  };
}

export function maskAccountNumber(accountNumber?: string | null) {
  const digits = (accountNumber ?? "").replace(/\D/g, "");
  const suffix = digits.slice(-4);
  return suffix ? `****${suffix}` : "계좌 미등록";
}

export function getExpenseBurdenLabel(value: ExpenseBurdenType) {
  return {
    CORPORATE_CARD: "법인카드 결제",
    EMPLOYEE_PREPAID: "임직원 개인 선결제",
    ORGANIZATION_PAID: "조합계좌에서 이미 지급",
    VENDOR_UNPAID: "거래처 미지급 청구",
    CASH: "현금 사용",
  }[value];
}

export function getPaymentTargetSummary(target: PaymentTarget, formState: Pick<ResolutionFormState, "accountHolder" | "paymentAccountNo" | "paymentBank">) {
  if (target.id === "manual") {
    return `${formState.paymentBank || "은행 미입력"} ${maskAccountNumber(formState.paymentAccountNo)} · 예금주 ${formState.accountHolder || "미입력"}`;
  }

  return `${target.bankName} ${maskAccountNumber(target.accountNumber)} · 예금주 ${target.accountHolder}`;
}

export function calculateSingleExpenseItem(item: SingleExpenseItem, recalculateVat = false): SingleExpenseItem {
  const base = Math.max(0, toNumber(item.quantity) * toNumber(item.unitPrice));
  return calculateTax(item, item.vatMode ? Math.round(base) : base, recalculateVat);
}

export function createSingleExpenseItem(overrides: Partial<SingleExpenseItem> = {}): SingleExpenseItem {
  return calculateSingleExpenseItem({
    id: `single-item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    itemName: "",
    memo: "",
    quantity: "1",
    supplyAmount: 0,
    taxCategory: "TAXABLE",
    totalAmount: 0,
    unitPrice: "0",
    vatAmount: 0,
    ...overrides,
  });
}

export function summarizeSingleExpenseItems(items: SingleExpenseItem[]) {
  const calculatedItems = items.map((item) => calculateSingleExpenseItem(item));
  const supplyAmount = calculatedItems.reduce((sum, item) => sum + item.supplyAmount, 0);
  const vatAmount = calculatedItems.reduce((sum, item) => sum + item.vatAmount, 0);
  return { items: calculatedItems, supplyAmount, totalAmount: supplyAmount + vatAmount, vatAmount };
}

export function createAccountAllocation(overrides: Partial<AccountAllocation> = {}): AccountAllocation {
  return {
    accountTitle: "운영비",
    amount: "0",
    budgetItem: "",
    description: "",
    id: `allocation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ...overrides,
  };
}

export function getPaymentTargetHeaderSummary(target: PaymentTarget, formState: Pick<ResolutionFormState, "paymentAccountNo" | "paymentBank">) {
  if (target.id === "manual") {
    return `직접 입력 · ${formState.paymentBank || "은행 미입력"} ${maskAccountNumber(formState.paymentAccountNo)}`;
  }

  return `${target.label} · ${target.bankName} ${maskAccountNumber(target.accountNumber)}`;
}

export function getExpenseInfoSummary(formState: ResolutionFormState) {
  const [year, month] = (formState.budgetPeriod || formState.createdAt.slice(0, 7)).split("-");
  const classification = formState.budgetItem.trim().replace(/\s*>\s*/g, " > ")
    || formState.accountAllocations[0]?.accountTitle.trim()
    || "예산항목 미선택";
  return `${classification} · ${year}년 ${month}월 예산`;
}

export function getExpenseDetailForBudgetSelection(budgetItem: string, expenseDetailId: string, expenseDetails: OperatingExpenseDetail[]) {
  const selectedDetail = expenseDetails.find((detail) => detail.id === expenseDetailId && detail.budgetItem === budgetItem);
  return {
    expenseDetailId: selectedDetail?.id ?? "",
    operationExpenseDetail: selectedDetail?.name ?? (budgetItem.split(">").at(-1)?.trim() || ""),
  };
}

export function getExpensePrintPersonName(value: string) {
  return value
    .trim()
    .replace(/\s+(?:담당자|사무장|사무국장|팀장|실장|부장|차장|과장|대리|주임|본부장|이사|상무|전무|대표|조합장)$/u, "")
    .trim();
}

export function buildExpenseResolutionPdfFileName(resolutionNo: string, subject: string) {
  return buildDocumentPdfFileName(resolutionNo, subject, "지출결의서");
}

export function getSingleExpenseTaxCategory(item: { supplyAmount: number | string; taxCategory?: SingleExpenseTaxCategory; vatAmount: number | string }): SingleExpenseTaxCategory {
  return item.taxCategory ?? (toNumber(String(item.supplyAmount)) > 0 && toNumber(String(item.vatAmount)) === 0 ? "NO_VAT" : "TAXABLE");
}

export function createBatchExpenseItemFromEvidence(evidence: ExpenseEvidenceAttachment, itemNo: number, reason: string) {
  const ocr = normalizeEvidenceVendorFields(evidence.ocrData);
  const itemNames = ocr.items?.map((item) => item.itemName).filter(Boolean) ?? (ocr.itemName ? [ocr.itemName] : []);
  const evidenceKind = mapEvidenceTypeToComplianceKind(ocr.normalizedEvidenceType ?? evidence.evidenceType);
  const recommendation = recommendExpenseBudget({
    itemName: itemNames.join(" "),
    reason,
    vendorBusinessCategory: ocr.issuerBusinessCategory,
    vendorBusinessType: ocr.issuerBusinessType,
    vendorName: ocr.issuer,
  });
  const vatAmount = ocr.vatAmount ?? 0;
  const supplyAmount = ocr.supplyAmount ?? Math.max((ocr.totalAmount ?? 0) - vatAmount, 0);
  const itemTitle = itemNames.length ? `${itemNames[0]}${itemNames.length > 1 ? ` 외 ${itemNames.length - 1}종` : ""}` : evidence.fileName;
  const expenseType = expenseResolutionTypeOptions.includes(recommendation?.accountTitle as ExpenseResolutionType)
    ? recommendation?.accountTitle as ExpenseResolutionType
    : "운영비";
  return createBatchExpenseItem(itemNo, {
    accountTitle: recommendation?.accountTitle ?? "운영비",
    budgetItem: recommendation?.budgetItem ?? "",
    description: itemNames.join("\n") || `${ocr.issuer ?? "거래처 미확인"} 증빙 지출`,
    evidenceFileName: evidence.fileName,
    evidenceId: evidence.id,
    evidenceKind,
    evidenceStatus: getDefaultEvidenceStatus(evidenceKind),
    evidenceType: ocr.normalizedEvidenceType ?? evidence.evidenceType,
    expenseDate: ocr.documentDate ?? getCurrentDateIso(),
    expenseType,
    itemTitle,
    supplyAmount: String(supplyAmount),
    vatAmount: String(vatAmount),
    vendorAddress: ocr.issuerAddress,
    vendorBusinessCategory: ocr.issuerBusinessCategory,
    vendorBusinessNumber: ocr.issuerBusinessNumber,
    vendorBusinessType: ocr.issuerBusinessType,
    vendorContact: ocr.issuerContact,
    vendorName: ocr.issuer ?? "",
    vendorRepresentative: ocr.issuerRepresentative,
  });
}

export function buildSingleExpenseItemsFromOcr(ocr: EvidenceOcrData, fallback: SingleExpenseItem[]) {
  const sourceItems = ocr.items?.filter((item) => item.itemName.trim()) ?? [];
  if (!sourceItems.length) {
    const supplyAmount = ocr.supplyAmount ?? (ocr.totalAmount !== undefined ? Math.max(ocr.totalAmount - (ocr.vatAmount ?? 0), 0) : undefined);
    if (supplyAmount === undefined) return fallback;
    const exclusive = !!ocr.vatAmount && Math.round(supplyAmount * .1) === ocr.vatAmount
      && (ocr.totalAmount === undefined || ocr.totalAmount === supplyAmount + ocr.vatAmount);
    return [calculateSingleExpenseItem({
      ...(fallback[0] ?? createSingleExpenseItem()),
      itemName: ocr.itemName ?? fallback[0]?.itemName ?? "",
      quantity: String(ocr.quantity ?? 1),
      vatMode: exclusive ? "EXCLUSIVE" : ocr.vatAmount ? "MANUAL" : "UNKNOWN", taxCategory: "PENDING",
      unitPrice: String((exclusive ? supplyAmount : ocr.totalAmount ?? supplyAmount + (ocr.vatAmount ?? 0)) / Math.max(ocr.quantity ?? 1, 1)),
      vatAmount: ocr.vatAmount ?? 0,
    })];
  }

  const grossAmounts = sourceItems.map((item) => item.totalAmount ?? ((item.unitPrice ?? 0) * Math.max(item.quantity ?? 1, 1)));
  const grossSum = grossAmounts.reduce((sum, amount) => sum + amount, 0);
  const receiptSupply = ocr.supplyAmount ?? Math.max((ocr.totalAmount ?? grossSum) - (ocr.vatAmount ?? 0), 0);
  const receiptVat = ocr.vatAmount ?? Math.max((ocr.totalAmount ?? grossSum) - receiptSupply, 0);
  let allocatedSupply = 0;
  let allocatedVat = 0;

  return sourceItems.map((item, index) => {
    const quantity = Math.max(item.quantity ?? 1, 1);
    const isLast = index === sourceItems.length - 1;
    const ratio = grossSum > 0 ? grossAmounts[index] / grossSum : 1 / sourceItems.length;
    const supplyAmount = item.supplyAmount ?? (isLast ? receiptSupply - allocatedSupply : Math.round(receiptSupply * ratio));
    const vatAmount = item.vatAmount ?? (isLast ? receiptVat - allocatedVat : Math.round(receiptVat * ratio));
    allocatedSupply += supplyAmount;
    allocatedVat += vatAmount;
    return calculateSingleExpenseItem({
      ...createSingleExpenseItem(),
      itemName: item.itemName,
      quantity: String(quantity),
      vatMode: vatAmount ? "MANUAL" : "UNKNOWN", taxCategory: "PENDING",
      unitPrice: String((item.totalAmount ?? supplyAmount + vatAmount) / quantity),
      vatAmount,
    });
  });
}

export function getSingleExpenseTaxCategoryLabel(item: { supplyAmount: number | string; taxCategory?: SingleExpenseTaxCategory; vatAmount: number | string }) {
  const category = getSingleExpenseTaxCategory(item);
  return category === "PENDING" ? "부가세 확인 필요" : category === "NO_VAT" ? "부가세 없음" : category === "NON_DEDUCTIBLE" ? "부가세 불공제" : "부가세 공제";
}

export function getResolutionTaxCategorySummary(resolution: ManagedExpenseResolution) {
  if (resolution.expenseKind === "BANK_POST_APPROVAL") {
    const items = resolution.resolutionType === "BATCH" ? resolution.expenseItems : resolution.singleItems ?? [];
    if (!items.length || items.some(i => !i.vatMode || i.vatMode === "UNKNOWN" || i.taxCategory === "PENDING")) return "부가세 확인 필요";
    const categories = new Set(items.map(getSingleExpenseTaxCategoryLabel));
    return categories.size === 1 ? [...categories][0] : "부가세 처리 혼합";
  }
  if (resolution.resolutionType === "BATCH" || !resolution.singleItems?.length) {
    return resolution.supplyAmount > 0 && resolution.vat === 0 ? "부가세 없음" : "부가세 공제";
  }

  const labels = new Set(resolution.singleItems.map(getSingleExpenseTaxCategoryLabel));
  return labels.size === 1 ? Array.from(labels)[0] : "부가세 처리 혼합";
}

export function formatApprovalDateTime(value?: string) {
  if (!value) return undefined;
  const match = value.match(/^\d{4}-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  return match ? `${match[1]}.${match[2]} ${match[3] ?? "00"}:${match[4] ?? "00"}` : value;
}

export function getExpensePrintEvidenceText(resolution: ManagedExpenseResolution) {
  const writtenReason = resolution.missingEvidenceReason?.trim();
  if (writtenReason) return writtenReason;

  const evidenceFiles = resolution.evidenceFiles ?? [];
  if (evidenceFiles.length > 0) {
    const evidenceTypes = Array.from(new Set(
      evidenceFiles
        .map((file) => file.ocrData.normalizedEvidenceType || file.evidenceType)
        .filter(Boolean),
    ));
    return `${evidenceTypes.join(", ") || "증빙자료"} ${evidenceFiles.length}건 첨부`;
  }

  const bankTransactionCount = resolution.bankTransactions?.length || (resolution.bankTransactionId ? 1 : 0);
  if (resolution.expenseBurdenType === "CORPORATE_CARD") {
    if (bankTransactionCount > 0 && (resolution.cardVerificationSource === "BANK_TRANSACTION" || resolution.cardSettlementMode === "BANK_DIRECT")) {
      return `법인 체크카드 사용 · 조합 통장 건별출금 내역 ${bankTransactionCount}건으로 결제 확인`;
    }
    if (resolution.cardTransactionId) return "공용 법인카드 승인내역으로 대체 · 카드 승인내역 연결";
    return "법인카드 사용내역 미연결 · 증빙 확인 필요";
  }
  if (bankTransactionCount > 0) return `조합 통장 거래내역 ${bankTransactionCount}건 연결 · 원본 거래로 결제 확인`;
  return "증빙 미첨부 · 사유 미입력";
}

export function getExpensePrintItemDescription(item: BatchExpenseItem) {
  let detail = item.description.trim();
  for (const prefix of [item.expenseDate, item.vendorName, item.itemTitle]) {
    if (prefix && detail.startsWith(prefix)) detail = detail.slice(prefix.length).trim().replace(/^[·\-–—\s]+/, "");
  }
  const primaryDescription = Array.from(new Set([item.itemTitle, detail].map((value) => value.trim()).filter(Boolean)));
  if (primaryDescription.length > 0) return primaryDescription.join("\n");
  return item.businessPurpose.trim() || item.memo.trim() || "-";
}

export function calculateBatchExpenseItem(item: BatchExpenseItem): BatchExpenseItem {
  const supplyAmount = toNumber(item.supplyAmount);
  const vatAmount = toNumber(item.vatAmount);
  const totalAmount = supplyAmount + vatAmount;
  const profile = { allocatedBudget: item.allocatedBudget, executedAmount: item.executedAmount };
  const currentRequestAmount = totalAmount;
  const remainingBudget = profile.allocatedBudget - profile.executedAmount - currentRequestAmount;
  const budgetStatus: BatchBudgetStatus = remainingBudget < 0 ? "OVER_BUDGET" : "NORMAL";

  return {
    ...item,
    allocatedBudget: profile.allocatedBudget,
    budgetStatus,
    currentRequestAmount,
    executedAmount: profile.executedAmount,
    overBudgetAmount: budgetStatus === "OVER_BUDGET" ? Math.abs(remainingBudget) : 0,
    remainingBudget,
    totalAmount,
  };
}

export function reindexBatchItems(items: BatchExpenseItem[]) {
  return items.map((item, index) => calculateBatchExpenseItem({ ...item, itemNo: index + 1 }));
}

export function summarizeBatchItems(items: BatchExpenseItem[]) {
  const calculatedItems = reindexBatchItems(items);
  const accountTitles = new Set(calculatedItems.map((item) => item.accountTitle).filter(Boolean));
  const expenseTypes = new Set(calculatedItems.map((item) => item.expenseType).filter(Boolean));
  const vendorNames = new Set(calculatedItems.map((item) => item.vendorName).filter(Boolean));
  const overBudgetItems = calculatedItems.filter((item) => item.budgetStatus === "OVER_BUDGET");
  const totalSupplyAmount = calculatedItems.reduce((sum, item) => sum + toNumber(item.supplyAmount), 0);
  const totalVatAmount = calculatedItems.reduce((sum, item) => sum + toNumber(item.vatAmount), 0);

  return {
    items: calculatedItems,
    itemCount: calculatedItems.length,
    overBudgetItemCount: overBudgetItems.length,
    representativeAccountTitle: accountTitles.size === 0 ? "-" : accountTitles.size === 1 ? [...accountTitles][0] : "복합계정",
    representativeExpenseType: expenseTypes.size === 0 ? "기타" : expenseTypes.size === 1 ? ([...expenseTypes][0] as ExpenseResolutionType) : "기타",
    representativeExpenseTypeLabel: expenseTypes.size === 0 ? "-" : expenseTypes.size === 1 ? [...expenseTypes][0] : "복합지출",
    representativeVendorName:
      calculatedItems.some((item) => !item.vendorName.trim()) ? "거래처 미입력" : vendorNames.size === 1 ? [...vendorNames][0] : vendorNames.size > 1 ? "다수 거래처" : "거래처 미입력",
    totalAmount: totalSupplyAmount + totalVatAmount,
    totalOverBudgetAmount: overBudgetItems.reduce((sum, item) => sum + item.overBudgetAmount, 0),
    totalSupplyAmount,
    totalVatAmount,
  };
}

export function getResolutionTypeFullLabel(type: ResolutionDocumentType) {
  return type === "BATCH" ? "프로젝트 일괄 지출결의" : "단일 지출결의";
}

export function getExpenseTimingLabel(timing: ExpenseTiming) {
  return timing === "ADVANCE" ? "사전 집행결의" : timing === "REIMBURSEMENT" ? "사후 지출결의" : "선지급금 정산";
}

export function getExpenseDateLabel(timing: ExpenseTiming) {
  return timing === "ADVANCE" ? "집행예정일" : timing === "REIMBURSEMENT" ? "실제 지출일" : "정산일";
}

export function getBudgetOverLabel(count: number) {
  return count > 0 ? `예산초과 ${count}건` : "정상";
}

export function getFormAmounts(form: ResolutionFormState, profiles: Record<string, BudgetProfile>, editing?: ManagedExpenseResolution,
  formSingleSummary = summarizeSingleExpenseItems(form.singleItems)) {
  const formTotalAmount = formSingleSummary.totalAmount;
  const accountTitle = new Set(form.accountAllocations.map(item => item.accountTitle)).size > 1
    ? "복합계정" : form.accountAllocations[0]?.accountTitle ?? form.expenseType;
  const formBudgetSnapshot = createBudgetSnapshot(form.budgetItem, formTotalAmount, form.budgetPeriod,
    profiles, editing?.budgetId, editing?.budgetMonth, editing?.approvalStatus, editing?.totalPaymentAmount, editing?.id);
  return {
    formSingleSummary, formTotalAmount, accountTitle, formBudgetSnapshot,
    accountAllocationTotal: form.accountAllocations.reduce((sum, item) => sum + toNumber(item.amount), 0),
    settlementDifference: toNumber(form.advancePaidAmount) - toNumber(form.actualUsedAmount || String(formTotalAmount)),
  };
}

export function getCurrentDateTime() {
  const now = new Date();
  const date = getCurrentDateIso();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${date} ${hours}:${minutes}`;
}

export function toNumber(value: string) {
  const number = Number(value.replaceAll(",", ""));
  return Number.isFinite(number) ? number : 0;
}

export function getCurrentDateIso() {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Seoul",
    year: "numeric",
  }).format(new Date());
}
