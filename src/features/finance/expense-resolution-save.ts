import { resolveBudgetProfile } from "./budget-profile-lookup";
import { evaluateDirectExpensePolicy } from "./direct-expense-policy";
import { canAutoLinkExpenseAccounts } from "./expense-account-auto-link";
import { validateEmployeeAdvanceSelection, type ExpenseAdvanceSource } from "./expense-advance-source";
import { resolveBankPostApprovalRoute, buildExpenseApprovalRoute } from "./expense-approval-routing";
import { calculateBatchEvidenceSettlement } from "./expense-batch-settlement";
import { validateExpenseCompliance } from "./expense-compliance";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import { getFormAmounts, summarizeBatchItems, toNumber, getApproverLabel, createBudgetSnapshot, getCurrentDateTime } from "./expense-resolution-calculations";
import { cleanExpenseSubject, getAllocationSubject, getBudgetOverageAmount } from "./expense-resolution-display";
import { createHistoryItem } from "./expense-resolution-document";
import { validateExpenseResolutionWorkflow } from "./expense-resolution-domain";
import { type ExpenseResolutionFormOptions, createExpenseResolutionInternalId } from "./expense-resolution-form-options";
import type { ManagedExpenseResolution, BudgetProfile, ResolutionFormState, ApprovalStatus } from "./expense-resolution-types";
import type { ReimbursementMember } from "./reimbursement-domain";
import { type ExpenseApprovalPolicy, createExpenseApprovalPolicy } from "@/features/approval/approval-effective-policy";

type SaveContext = {
  formEditingResolution?: ManagedExpenseResolution;
  viewer?: ReimbursementMember;
  initialBudgetProfiles: Record<string, BudgetProfile>;
  formBankTransactionCandidates: BankTransactionResolutionCandidate[];
  resolutions: (ExpenseAdvanceSource & { id: string })[];
  setSaveError: (message: string) => void;
  checkOnly?: boolean;
};

export function prepareResolutionForSave(
  { formEditingResolution, viewer, initialBudgetProfiles, formBankTransactionCandidates, resolutions, setSaveError, checkOnly }: SaveContext,
  mode: "preview" | "draft" | "approval-request", formState: ResolutionFormState, formOptions: ExpenseResolutionFormOptions,
  source?: BankTransactionResolutionCandidate,
) {
  const editingResolution = source ? undefined : formEditingResolution;
  const isPreview = mode === "preview";
  const subject = cleanExpenseSubject(formState.subject)
    || (formState.subject.trim() ? getAllocationSubject(formState.accountAllocations) : "");
  if (subject !== formState.subject) formState = { ...formState, subject };
  const { formSingleSummary, formTotalAmount, accountTitle, formBudgetSnapshot, accountAllocationTotal, settlementDifference } =
    getFormAmounts(formState, initialBudgetProfiles, editingResolution);
  if (viewer && editingResolution && mode === "approval-request") {
    const binding = editingResolution.authorization;
    const canLinkOnSave = canAutoLinkExpenseAccounts(editingResolution, viewer);
    if ((!binding?.author_user_id || !binding.steps.length) && !canLinkOnSave) { setSaveError("먼저 초안을 저장하고 작성자·결재선 계정 연결을 확인한 뒤 승인요청해주세요."); return; }
  }
  const batchSummary = summarizeBatchItems(formState.batchItems);
  const isBatch = formState.resolutionType === "BATCH";
  const totalPaymentAmount = isBatch ? batchSummary.totalAmount : formTotalAmount;
  if (!isPreview && !isBatch && formSingleSummary.items.some(i => i.supplyAmount < 0 || i.vatAmount < 0 ||
    (i.vatMode === "MANUAL" && i.vatAmount > Math.ceil(i.totalAmount / 11)+1))) {
    setSaveError("품목별 공급가액과 부가세를 확인해 주세요."); return false;
  }
  const linkedBank = source ?? formBankTransactionCandidates.find(bank => bank.id === formState.bankTransactionId);
  const bankGross = formState.bankTransactions.reduce((sum, entry) => sum + entry.amount, 0) || linkedBank?.withdrawalAmount;
  if (!isPreview && !isBatch && bankGross && bankGross !== totalPaymentAmount) {
    setSaveError("결의금액이 통장 출금액과 다릅니다. 부가세 포함 여부를 확인해 주세요."); return false;
  }
  if (mode === "approval-request" && formState.expenseKind === "BANK_POST_APPROVAL" && !isBatch
    && !formState.bankTransactions.length && linkedBank
    && (linkedBank.sourceTransactionDate ?? linkedBank.transactedAt.slice(0, 10)) !== formState.actualExpenseDate) {
    setSaveError("실제 출금일이 통장 원본과 다릅니다. 연결된 출금거래를 확인해 주세요."); return false;
  }
  const itemBudgetProfiles = isBatch
    ? batchSummary.items.map((item) => resolveBudgetProfile(item.budgetItem, formState.budgetPeriod, initialBudgetProfiles))
    : [];
  const resolutionBudgetProfile = isBatch
    ? itemBudgetProfiles.length > 0
      && itemBudgetProfiles.every((profile) => profile?.budgetId && profile.budgetId === itemBudgetProfiles[0]?.budgetId)
      ? itemBudgetProfiles[0]
      : undefined
    : resolveBudgetProfile(formState.budgetItem, formState.budgetPeriod, initialBudgetProfiles);
  const linkedApproval = formOptions.approvalDocuments.find((document) => document.id === formState.approvalDocumentId);
  let approvalPolicy: ExpenseApprovalPolicy | undefined;
  try { approvalPolicy = createExpenseApprovalPolicy(formState.approvalRecordKind, formState.originalApprovalDate, undefined, formState.originalApprovalReference); }
  catch (error) {
    if (!isPreview) { setSaveError(error instanceof Error ? error.message : "결재 기준일을 확인해주세요."); return false; }
  }
  const route = formState.expenseKind === "BANK_POST_APPROVAL"
    ? resolveBankPostApprovalRoute(formState.approvalRoute, formState.author) : formState.approvalRoute;
  const approvalRoute = approvalPolicy
    ? buildExpenseApprovalRoute(route, approvalPolicy.referenceDate)
    : { approvalLine: [], participants: [], error: "" };
  if (!isPreview && approvalRoute.error) { setSaveError(approvalRoute.error); return false; }
  const directPolicy = evaluateDirectExpensePolicy({ approvalLine: approvalRoute.approvalLine, amount: totalPaymentAmount, budgetItem: formState.budgetItem, budgetOverReason: formState.budgetOverReason, expenseKind: formState.expenseKind, relatedContract: formState.relatedContract, relatedMeeting: formState.relatedMeeting, subject: formState.subject, reason: formState.reason, memo: formState.memo, source: formState.creationSource }, formOptions.directExpenseSettings);
  if (mode === "approval-request") {
    if (formState.expenseTiming === "SETTLEMENT") {
      const saved = editingResolution;
      const changed = !saved || saved.originalResolutionId !== formState.originalResolutionId || saved.advancePaidAmount !== toNumber(formState.advancePaidAmount) || saved.advancePaidAt !== formState.advancePaidAt;
      if (changed) {
        const error = validateEmployeeAdvanceSelection(resolutions.find(resolution => resolution.id === formState.originalResolutionId), { advancePaidAmount: toNumber(formState.advancePaidAmount), advancePaidAt: formState.advancePaidAt });
        if (error) { setSaveError(error); return; }
      }
    }
    if (directPolicy.decision === "REQUIRED" && (!linkedApproval || linkedApproval.approvalStatus !== "APPROVED")) { setSaveError(`승인된 기안을 연결해야 합니다. ${directPolicy.reasons.join(" ")}`); return; }
    if (formState.creationSource === "APPROVAL_LINKED" && !linkedApproval) { setSaveError("승인 완료된 기안을 선택해주세요."); return; }
    if (linkedApproval && totalPaymentAmount > linkedApproval.amount) { setSaveError(`지출금액이 기안 승인금액 ${linkedApproval.amount.toLocaleString("ko-KR")}원을 초과했습니다.`); return; }
    if (formState.creationSource === "DIRECT" && (!formState.approvalSkipReason.trim() || (formState.approvalSkipReason === "기타" && !formState.approvalSkipReasonDetail.trim()))) { setSaveError("기안 생략 사유를 입력해주세요."); return; }
    if (isBatch && formState.expenseTiming === "SETTLEMENT" && formState.inputMethod === "EVIDENCE_OCR") {
      const evidenceSettlement = calculateBatchEvidenceSettlement({ advancePaidAmount: toNumber(formState.advancePaidAmount), evidenceFiles: formState.evidenceFiles });
      const settlementErrors = [...evidenceSettlement.errors];
      if (Math.abs(batchSummary.totalAmount - evidenceSettlement.confirmedReceiptTotal) > 0.5) settlementErrors.push("일괄 지출내역 합계와 확정 영수증 합계가 일치하지 않습니다.");
      if (Math.abs(toNumber(formState.actualUsedAmount) - evidenceSettlement.confirmedReceiptTotal) > 0.5) settlementErrors.push("실제 사용액과 확정 영수증 합계가 일치하지 않습니다.");
      if (settlementErrors.length) {
        setSaveError(settlementErrors.join(" "));
        return;
      }
    }
    const validation = validateExpenseResolutionWorkflow({
      ...formState,
      actualUsedAmount: toNumber(formState.actualUsedAmount),
      advancePaidAmount: toNumber(formState.advancePaidAmount),
      accountAllocationTotal: isBatch ? undefined : accountAllocationTotal,
      evidenceCount: formState.evidenceFiles.length,
      invalidItemCount: isBatch ? undefined : formState.singleItems.filter((item) => !item.itemName.trim() || toNumber(item.quantity) <= 0 || toNumber(item.unitPrice) < 0).length,
      itemCount: isBatch ? batchSummary.itemCount : formState.singleItems.length,
      totalPaymentAmount,
    });
    if (validation.errors.length) {
      setSaveError(validation.errors.join(" "));
      return;
    }
  }
  const approvalStatus: ApprovalStatus = mode === "approval-request" && !viewer ? "승인대기" : "작성중";
  const firstApprover = approvalRoute.approvalLine[0];
  const isAlreadyPaid = formState.expenseTiming === "REIMBURSEMENT" && (formState.expenseBurdenType === "CORPORATE_CARD" || formState.expenseBurdenType === "ORGANIZATION_PAID");
  const usesAdvanceFields = formState.expenseTiming === "SETTLEMENT" || (formState.expenseTiming === "ADVANCE" && formState.executionMethod === "EMPLOYEE_ADVANCE");
  const approvalLine = approvalRoute.approvalLine.map((step, index) =>
    mode === "approval-request" && !viewer && index === 0 ? { ...step, status: "결재대기" as const } : step,
  );
  const pettyCashTransactions = formState.expenseKind === "PETTY_CASH_BATCH" || formState.expenseKind === "RECURRING_BATCH" ? formState.batchItems.map((item) => ({ accountTitle: item.accountTitle, amount: item.totalAmount, businessPurpose: item.businessPurpose || formState.reason || item.description, evidenceKind: item.evidenceKind, evidenceStatus: item.evidenceStatus, factConfirmationId: item.factConfirmationId, id: item.id, item: item.itemTitle, overrideReason: item.overBudgetReason, spender: item.actualSpender || formState.advancePayer || formState.author, transactionDate: item.expenseDate, vendor: item.vendorName })) : undefined;
  const compliance = validateExpenseCompliance({ beforeExpense: formState.expenseTiming === "ADVANCE", actualExpenseDate: formState.actualExpenseDate, bankTransactionId: formState.bankTransactionId || undefined, bankTransactionCount: formState.bankTransactions.length, evidenceKind: formState.evidenceKind, evidenceStatus: formState.evidenceStatus, expenseKind: formState.expenseKind, missingEvidenceReason: formState.missingEvidenceReason, pettyCashItems: pettyCashTransactions, postApprovalReason: formState.postApprovalReason, settings: formOptions.directExpenseSettings });
  if (mode === "approval-request" && compliance.errors.length) { setSaveError(compliance.errors.join(" ")); return; }
  if (checkOnly) return;
  const nextResolution: ManagedExpenseResolution = {
    creationSource: formState.creationSource,
    approvalDocumentId: linkedApproval?.id,
    approvalDocumentNo: linkedApproval?.documentNo,
    approvalSkipReason: formState.creationSource === "DIRECT" ? (formState.approvalSkipReason === "기타" ? formState.approvalSkipReasonDetail.trim() : formState.approvalSkipReason) : undefined,
    directExpenseDecision: directPolicy.decision,
    directExpenseReasons: directPolicy.reasons,
    expenseKind: formState.expenseKind,
    accountingDate: formState.accountingDate,
    actualExpenseDate: formState.actualExpenseDate,
    draftedAt: isPreview ? editingResolution?.draftedAt : new Date().toISOString(),
    isPostApproval: formState.expenseKind === "BANK_POST_APPROVAL" || formState.expenseTiming !== "ADVANCE",
    evidenceKind: formState.evidenceKind,
    evidenceStatus: formState.evidenceStatus,
    missingEvidenceReason: formState.missingEvidenceReason || undefined,
    bankTransactionId: formState.bankTransactionId || undefined,
    bankTransactions: formState.bankTransactions.length ? formState.bankTransactions : undefined,
    cardTransactionId: formState.cardTransactionId || undefined,
    cardLastFour: formState.cardLastFour || undefined,
    cardReconciliationStatus: formState.cardTransactionId || formState.cardSettlementMode === "BANK_DIRECT" && formState.bankTransactions.length
      ? "MATCHED"
      : formState.quickEntryMode === "BUDGET_DIRECT" && formState.quickPaymentMethod === "CORPORATE_CARD" ? "PENDING" : undefined,
    cardSettlementMode: formState.quickPaymentMethod === "CORPORATE_CARD" ? formState.cardSettlementMode : undefined,
    cardVerificationSource: formState.quickPaymentMethod === "CORPORATE_CARD" ? formState.cardVerificationSource : undefined,
    settlementRecipient: formState.expenseKind === "PERSONAL_REIMBURSEMENT" ? formState.settlementRecipient || formState.advancePayer : undefined,
    settlementCompletedAt: formState.expenseKind === "PERSONAL_REIMBURSEMENT" ? formState.settlementCompletedAt || undefined : undefined,
    settlementAmount: formState.expenseKind === "PERSONAL_REIMBURSEMENT" ? totalPaymentAmount : undefined,
    pettyCashTransactions,
    complianceWarnings: compliance.warnings,
    id: createExpenseResolutionInternalId(formState.resolutionNo),
    resolutionNo: formState.resolutionNo,
    subject,
    resolutionMode: formState.resolutionMode,
    resolutionType: formState.resolutionType,
    projectName: formState.projectName,
    createdAt: formState.createdAt,
    author: formState.author,
    plannedPaymentDate: formState.plannedPaymentDate,
    paymentFlowType: formState.paymentFlowType,
    expenseTiming: formState.expenseTiming,
    executionMethod: formState.executionMethod,
    expenseBurdenType: formState.expenseBurdenType,
    inputMethod: formState.inputMethod,
    expenseType: isBatch ? batchSummary.representativeExpenseType : formState.expenseType,
    operationExpenseDetail: formState.operationExpenseDetail,
    expenseDetailId: formState.expenseDetailId || undefined,
    budgetId: resolutionBudgetProfile?.budgetId,
    budgetMonth: resolutionBudgetProfile?.budgetId ? `${formState.budgetPeriod}-01` : undefined,
    budgetItem: isBatch ? "프로젝트 일괄 예산" : formState.budgetItem,
    budgetOverReason: formState.budgetOverReason,
    vendorName: isBatch ? batchSummary.representativeVendorName : formState.vendorName || "거래처 미입력",
    vendorId: formState.vendorId || undefined,
    representativeVendorName: isBatch ? batchSummary.representativeVendorName : formState.vendorName || "거래처 미입력",
    vendorAddress: formState.vendorAddress,
    vendorBusinessCategory: formState.vendorBusinessCategory,
    vendorBusinessNumber: formState.vendorBusinessNumber,
    vendorBusinessType: formState.vendorBusinessType,
    vendorContact: formState.vendorContact,
    vendorRepresentative: formState.vendorRepresentative,
    representativeAccountTitle: isBatch ? batchSummary.representativeAccountTitle : accountTitle,
    itemCount: isBatch ? batchSummary.itemCount : formSingleSummary.items.length,
    overBudgetItemCount: isBatch ? batchSummary.overBudgetItemCount : (formBudgetSnapshot.annualRemainingAmount ?? formBudgetSnapshot.remainingBudgetAmount) < 0 ? 1 : 0,
    totalOverBudgetAmount: isBatch ? batchSummary.totalOverBudgetAmount : getBudgetOverageAmount(formBudgetSnapshot.annualRemainingAmount ?? formBudgetSnapshot.remainingBudgetAmount),
    batchPaymentMode: formState.batchPaymentMode,
    voucherCreationMode: formState.voucherCreationMode,
    expenseItems: isBatch ? batchSummary.items : [],
    singleItems: isBatch ? [] : formSingleSummary.items,
    paymentMethod: formState.expenseKind === "BANK_POST_APPROVAL" ? formState.bankPaymentLabel : undefined,
    accountAllocations: isBatch ? [] : formState.accountAllocations,
    paymentBank: isAlreadyPaid ? "" : formState.paymentBank,
    paymentAccountNo: isAlreadyPaid ? "" : formState.paymentAccountNo,
    accountHolder: isAlreadyPaid ? "" : formState.accountHolder,
    paymentTargetId: isAlreadyPaid ? undefined : formState.paymentTargetId,
    supplyAmount: isBatch ? batchSummary.totalSupplyAmount : formSingleSummary.supplyAmount,
    vat: isBatch ? batchSummary.totalVatAmount : formSingleSummary.vatAmount,
    totalPaymentAmount: isBatch ? batchSummary.totalAmount : formTotalAmount,
    reason: formState.reason,
    relatedContract: formState.relatedContract,
    relatedMeeting: formState.relatedMeeting,
    usageDetails: formState.usageDetails,
    evidenceFiles: formState.evidenceFiles,
    evidenceMaterials: formState.evidenceFiles.map((file) => file.fileName),
    evidenceAttached: formState.evidenceFiles.length > 0,
    evidenceType: formState.evidenceType,
    approvalLine,
    approvalPolicy,
    approvalParticipants: approvalRoute.participants,
    approvalRoute: approvalPolicy ? route : undefined,
    approvalStatus,
    currentApprover: mode === "approval-request" && !viewer ? getApproverLabel(firstApprover) : undefined,
    paymentStatus: isAlreadyPaid && !viewer && !source ? "지급완료" : "지급전",
    settlementStatus: formState.expenseKind === "PERSONAL_REIMBURSEMENT" ? (formState.settlementCompletedAt ? "정산완료" : "정산대기") : formState.expenseTiming === "SETTLEMENT" ? "정산대기" : "정산없음",
    advancePaidAt: usesAdvanceFields ? formState.advancePaidAt : undefined,
    advancePayer: usesAdvanceFields || formState.expenseTiming === "REIMBURSEMENT" ? formState.advancePayer : undefined,
    advancePaymentMethod: usesAdvanceFields ? formState.advancePaymentMethod : undefined,
    advancePaidAmount: usesAdvanceFields ? toNumber(formState.advancePaidAmount) : undefined,
    actualUsedAmount: formState.expenseTiming !== "ADVANCE" ? toNumber(formState.actualUsedAmount || String(formTotalAmount)) : undefined,
    settlementDifference: formState.expenseTiming === "SETTLEMENT" ? settlementDifference : undefined,
    settlementDifferenceAction: formState.expenseTiming === "SETTLEMENT" ? formState.settlementDifferenceAction : "차액없음",
    postApprovalReason: formState.expenseTiming !== "ADVANCE" ? formState.postApprovalReason : undefined,
    originalResolutionId: formState.expenseTiming === "SETTLEMENT" ? formState.originalResolutionId : undefined,
    settlementDueDate: formState.executionMethod === "EMPLOYEE_ADVANCE" ? formState.settlementDueDate : undefined,
    settlementManager: formState.executionMethod === "EMPLOYEE_ADVANCE" ? formState.settlementManager : undefined,
    budgetSnapshot: isBatch ? createBudgetSnapshot(formState.budgetItem, batchSummary.totalAmount, formState.budgetPeriod, initialBudgetProfiles, editingResolution?.budgetId, editingResolution?.budgetMonth, editingResolution?.approvalStatus, editingResolution?.totalPaymentAmount, editingResolution?.id) : formBudgetSnapshot,
    printRecords: [],
    memo: formState.memo,
    history: isPreview ? [] : [
      createHistoryItem({
        actionAt: getCurrentDateTime(),
        actionLabel: "지출결의서 작성",
        actionType: "CREATED",
        actorLabel: formState.author,
      }),
      createHistoryItem({
        actionAt: getCurrentDateTime(),
        actionLabel: approvalStatus === "작성중" ? "임시저장" : "승인요청",
        actionType: approvalStatus === "작성중" ? "SAVED_DRAFT" : "REQUESTED_APPROVAL",
        actorLabel: formState.author,
      }),
    ],
  };

  const resolutionToSave: ManagedExpenseResolution = editingResolution
    ? {
              ...editingResolution,
              ...nextResolution,
              id: editingResolution.id,
              approvalStatus,
              currentApprover: mode === "approval-request" && !viewer ? getApproverLabel(firstApprover) : undefined,
              evidenceAttached: formState.evidenceFiles.length > 0,
              evidenceFiles: formState.evidenceFiles,
              evidenceMaterials: formState.evidenceFiles.map((file) => file.fileName),
              history: isPreview ? editingResolution.history : [
                ...editingResolution.history,
                createHistoryItem({
                  actionAt: getCurrentDateTime(),
                  actionLabel: approvalStatus === "작성중" ? "지출결의서 수정" : "수정 후 승인요청",
                  actionType: approvalStatus === "작성중" ? "SAVED_DRAFT" : "REQUESTED_APPROVAL",
                  actorLabel: viewer?.display_name ?? formState.author,
                }),
              ],
              printRecords: editingResolution.printRecords,
            }
    : nextResolution;
  return resolutionToSave;
}
