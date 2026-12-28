"use client";

import { calculateTax, changeTaxMode, type VatMode, type Treatment } from "./expense-tax";

import { ArrowDownUp, ChevronDown, FilePlus2, FileSpreadsheet, Search, SlidersHorizontal, Upload } from "lucide-react";
import { usePendingWithdrawals, type LoadPendingWithdrawals } from "./use-pending-withdrawals";
import type { createWithdrawalDraftAction } from "@/app/finance/expense-resolutions/actions";
import type { FormEvent } from "react";
import { useResolutionDetail } from "./use-resolution-detail";
import { PaymentProcessModal, PrintValidationWarningModal, RejectionReasonModal, type PaymentFormState, type RejectionFormState } from "./expense-resolution-dialogs";
import { BudgetProfilesContext, ExpenseBudgetLinkPanel, toNumber } from "./expense-resolution-fields";
export * from "./expense-resolution-fields";
import { ResolutionRows } from "./expense-resolution-rows";
export { Badge } from "./expense-resolution-rows";
import { lazy, Suspense, useDeferredValue, useEffectEvent, useEffect, useMemo, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { canPrepareBankDraftSubmissions } from "./bank-draft-submission";
import { useRouter } from "next/navigation";
import { createExpenseApprovalPolicy, isDirector, type ExpenseApprovalPolicy, type ApprovalRecordKind } from "@/features/approval/approval-effective-policy";
import { canAmendExpenseAccountingReview, canApproveExpense, canDeleteExpense, canEditExpense } from "./expense-access-model";
import { ExpenseAccountSubjectGuide, type ExpenseAccountSubject } from "./expense-account-subject-guide";
import { authorDebitPreview } from "./expense-author-debit";
import type { previewDraftDebit } from "@/app/finance/expense-resolutions/debit-preview";
import { canAutoLinkExpenseAccounts, type ExpenseAccountLinkResult } from "./expense-account-auto-link";
import { notifyExpenseApprovalChanged } from "./expense-approval-notifications";
import { canShowExpenseApprovalParticipant, getExpenseApprovalPreviewRoute } from "./expense-approval-period";
import { canCorrectExpense, type ExpenseCorrectionInput, type ExpenseCorrectionOptions } from "./expense-resolution-correction";
import { getBudgetOverageAmount, getResolutionAccountTitle } from "./expense-resolution-display";
import type { ReimbursementMember } from "./reimbursement-domain";
import type { ExpenseEntryStart } from "./expense-entry";
import { expenseResolutionHref } from "./expense-entry";
import { defaultExpenseResolutionSort, expenseResolutionListHref, formatFinanceMonth, normalizeFinanceMonth, type ExpenseResolutionListPage, type ExpenseResolutionSort } from "./expense-resolution-list";
import type { BudgetMappingStatus, OperatingExpenseDetail } from "./operating-budget-classification";
import type { QuickExpenseConversionDraft } from "./quick-expense-conversion-repository";
import type { ExpenseBudgetDecisionSnapshot } from "./expense-resolution-budget-view";
import { createExpenseResolutionInternalId, getEditBankTransactionCandidates, linkedBankIds, withdrawalDraftSubject, type ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
export { createExpenseResolutionInternalId } from "./expense-resolution-form-options";

import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import { buildDocumentPdfFileName } from "@/features/shared/document-print-filename";
import { getOrganizationApproverDisplayRole, getOrganizationExpenseApprovalLine } from "@/features/approval/organization-approval-line";
import type { ApprovalDocumentCandidate } from "@/features/approval/approval-domain";
import type { ExpenseComplianceSettings } from "./expense-compliance";
import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { evaluateDirectExpensePolicy, type DirectExpenseDecision, type ExpenseCreationSource } from "./direct-expense-policy";
import { validateExpenseCompliance, type EvidenceKind, type EvidenceStatus, type ExpenseKind, type PettyCashTransaction } from "./expense-compliance";
import type { BankTransactionResolutionCandidate, ExpenseFactConfirmation, ExpenseFactConfirmationInput } from "./expense-compliance-repository";
import { isBankVerifiedCorporateCard, isTaxiCardTransaction, type CorporateCardReconciliationStatus, type CorporateCardSettlementMode, type CorporateCardTransactionCandidate, type CorporateCardVerificationSource } from "./corporate-card-transaction";
import type { BusinessPartnerOcrInput, BusinessPartnerRegistrationResult } from "@/features/basic-info/business-partner-data";
import { recommendExpenseBudget, recommendOperatingExpenseDetail, type ExpenseBudgetRecommendation } from "./expense-budget-recommendation";
import { resolveBudgetProfile, resolveBudgetProfileById } from "./budget-profile-lookup";
import { expenseBudgetLinkMessage, getExpenseBudgetPeriod, getExpenseResolutionBudgetLinkError } from "./expense-resolution-budget-link";
import { calculateBatchEvidenceSettlement } from "./expense-batch-settlement";
import { getEmployeeAdvanceSourceFacts, isEmployeeAdvanceSettlementSource, validateEmployeeAdvanceSelection } from "./expense-advance-source";
import {
  expenseResolutionTypeOptions,
} from "./expense-resolution-data";
import type { ExpenseResolution, ExpenseResolutionType, ResolutionHistory } from "./expense-resolution-data";
import { getNextDocumentNo } from "./finance-numbering";
import { projectAnnualExpenseBudget } from "./expense-resolution-budget-refresh";
import { hasExtractedEvidenceData, normalizeEvidenceVendorFields, normalizeVendorName, type EvidenceOcrData, type EvidenceOcrJobProgress, type ExpenseEvidenceAttachment, type ExpenseEvidenceUploadResult } from "./expense-evidence";
import type { ApprovalTransitionRequest, ApprovalTransitionResult, ApprovalWorkflowCommand } from "./expense-approval-workflow";
import {
  buildExpenseApprovalRoute,
  expenseApprovalRouteRefreshMessage,
  hasExpenseApprovalRouteDrift,
  resolveBankPostApprovalRoute,
  resolveExpenseApprovalRoute,
  type ExpenseApprovalParticipant,
  type ExpenseApprovalRoute,
} from "./expense-approval-routing";
import type { DisbursementTransitionRequest, DisbursementTransitionResult } from "./expense-disbursement-workflow";
import type { ExpenseResolutionFilters } from "./expense-resolution-insights";
import { ResolutionFilters } from "./expense-resolution-filters";
import { tabItems, useExpenseResolutionList, type ResolutionTabKey } from "./use-expense-resolution-list";
export { sortExpenseResolutionsByExpenseDate } from "./use-expense-resolution-list";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";
import type { ExpenseResolutionImportResult } from "./expense-resolution-import";
import {
  normalizeExpenseTiming,
  normalizeInputMethod,
  normalizeResolutionMode,
  validateExpenseResolutionWorkflow,
  type ExpenseInputMethod,
  type ExecutionMethod,
  type ExpenseBurdenType,
  type ExpenseTiming,
  type ResolutionMode,
} from "./expense-resolution-domain";

export type ApprovalStepStatus = "대기" | "결재대기" | "승인완료" | "반려";
export type ApprovalStatus = "작성중" | "승인대기" | "승인완료" | "반려";
const expenseResolutionLocalStorageKey = "dbapt-erp:finance:expense-resolutions";
export type PaymentStatus = "지급전" | "지급대기" | "부분지급" | "지급완료" | "보류";
export type ResolutionDocumentType = "SINGLE" | "BATCH";
export type BatchPaymentMode = "GROUP" | "ITEM";
export type VoucherCreationMode = "GROUP_VOUCHER" | "ITEM_VOUCHER";
export type VoucherStatus = "전표초안" | "전표확정" | "전표취소";
export type PaymentFlowType = "사전결의" | "선지급" | "사후정산";
export type SettlementStatus = "정산없음" | "정산대기" | "정산완료" | "추가지급" | "환급필요" | "보류";
export type BudgetCheckStatus = "정상" | "주의" | "예산초과" | "예산항목 선택 필요";
export type ExpenseResolutionHistoryActionType =
  | "CREATED"
  | "SAVED_DRAFT"
  | "REQUESTED_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "PAYMENT_PENDING"
  | "PAYMENT_COMPLETED"
  | "PAYMENT_HOLD"
  | "VOUCHER_CREATED"
  | "EVIDENCE_ATTACHED"
  | "PRINTED"
  | "ARCHIVED"
  | "UPDATED";

export type ApprovalStep = {
  approver: string;
  order: number;
  processedAt?: string;
  role: string;
  status: ApprovalStepStatus;
};

export type ExpenseResolutionHistoryItem = {
  actionAt: string;
  actionLabel: string;
  actionType: ExpenseResolutionHistoryActionType;
  actorName: string;
  actorTitle: string;
  comment?: string;
  changes?: { label: string; before: string; after: string }[];
  budgetDecision?: ExpenseBudgetDecisionSnapshot;
  id: string;
};

export type BudgetSnapshot = {
  annualUsedAmount?: number;
  annualReservedAmount?: number;
  annualPendingAmount?: number;
  annualRemainingAmount?: number;
  budgetId?: string;
  reservedAmount?: number;
  unresolvedCount?: number;
  budgetCheckStatus: BudgetCheckStatus;
  calculationBasis: string;
  budgetPeriod: string;
  budgetUsageRate: number;
  currentRequestAmount: number;
  currentAnnualBudgetAmount: number;
  expectedUsedAmount: number;
  monthlyBudgetAmount: number;
  paymentWaitingAmount: number;
  pendingApprovalAmount: number;
  previousAnnualBudgetAmount: number;
  remainingBudgetAmount: number;
  usedAmount: number;
};

export type BatchBudgetStatus = "NORMAL" | "OVER_BUDGET";
export type BatchExpenseItem = {
  vatMode?: VatMode;
  taxCategory?: Treatment;
  accountTitle: string;
  allocatedBudget: number;
  budgetItem: string;
  budgetStatus: BatchBudgetStatus;
  bankTransactionId?: string;
  currentRequestAmount: number;
  description: string;
  actualSpender: string;
  businessPurpose: string;
  evidenceFileName: string;
  evidenceId?: string;
  evidenceKind: EvidenceKind;
  evidenceStatus: EvidenceStatus;
  evidenceType: string;
  factConfirmationId?: string;
  executedAmount: number;
  expenseDate: string;
  expenseType: ExpenseResolutionType;
  id: string;
  itemNo: number;
  itemTitle: string;
  memo: string;
  overBudgetAmount: number;
  overBudgetReason: string;
  actualPaidAmount?: number;
  paidAt?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  remainingBudget: number;
  supplyAmount: string;
  totalAmount: number;
  vatAmount: string;
  vendorName: string;
  vendorId?: string;
  vendorAddress?: string;
  vendorBusinessCategory?: string;
  vendorBusinessNumber?: string;
  vendorBusinessType?: string;
  vendorContact?: string;
  vendorRepresentative?: string;
  voucherNo?: string;
  voucherStatus?: VoucherStatus;
};

export type SingleExpenseTaxCategory = Treatment;

export type SingleExpenseItem = {
  vatMode?: VatMode;
  id: string;
  itemName: string;
  quantity: string;
  unitPrice: string;
  supplyAmount: number;
  taxCategory?: SingleExpenseTaxCategory;
  vatAmount: number;
  totalAmount: number;
  memo: string;
};

export type AccountAllocation = {
  id: string;
  accountTitle: string;
  amount: string;
  description: string;
  budgetItem: string;
};

export type PrintRecordItem = {
  copyKind: "원본" | "사본" | "재출력";
  id: string;
  memo?: string;
  printedAt: string;
  printedBy: string;
  printNo: string;
  printPurpose: "미리보기" | "보관용" | "감사대응" | "재출력";
  storageLocation?: string;
};

export type ManagedExpenseResolution = {
  vatReviewedAt?: string;
  vatReviewedBy?: string;
  authorization?: import("./expense-authorization").ExpenseAuthorization | null;
  creationSource?: ExpenseCreationSource;
  approvalDocumentId?: string;
  approvalDocumentNo?: string;
  approvalSkipReason?: string;
  directExpenseDecision?: DirectExpenseDecision;
  directExpenseReasons?: string[];
  actualPaidAmount?: number;
  accountHolder: string;
  approvalLine: ApprovalStep[];
  approvalParticipants?: ExpenseApprovalParticipant[];
  approvalPolicy?: ExpenseApprovalPolicy;
  approvalRoute?: ExpenseApprovalRoute;
  approvalStatus: ApprovalStatus;
  author: string;
  budgetItem: string;
  budgetId?: string;
  budgetMonth?: string;
  createdAt: string;
  currentApprover?: string;
  evidenceAttached: boolean;
  evidenceMaterials: string[];
  evidenceFiles?: ExpenseEvidenceAttachment[];
  evidenceType?: EvidenceType;
  expenseItems: BatchExpenseItem[];
  singleItems?: SingleExpenseItem[];
  accountAllocations?: AccountAllocation[];
  expenseType: ExpenseResolutionType;
  expenseTiming?: ExpenseTiming;
  executionMethod?: ExecutionMethod;
  expenseBurdenType?: ExpenseBurdenType;
  holdReason?: string;
  id: string;
  memo: string;
  inputMethod?: ExpenseInputMethod;
  operationExpenseDetail: string;
  expenseDetailId?: string;
  paymentMemo?: string;
  paymentMethod?: string;
  paymentFlowType: PaymentFlowType;
  paidAt?: string;
  paymentAccountNo: string;
  paymentBank: string;
  paymentTargetId?: string;
  paymentStatus: PaymentStatus;
  settlementStatus: SettlementStatus;
  advancePaidAt?: string;
  advancePayer?: string;
  advancePaymentMethod?: string;
  advancePaidAmount?: number;
  actualUsedAmount?: number;
  settlementDifference?: number;
  settlementDifferenceAction?: "차액없음" | "추가지급" | "환급필요";
  advanceReason?: string;
  postApprovalReason?: string;
  originalResolutionId?: string;
  settlementDueDate?: string;
  settlementManager?: string;
  budgetSnapshot: BudgetSnapshot;
  budgetOverReason: string;
  batchPaymentMode: BatchPaymentMode;
  itemCount: number;
  overBudgetItemCount: number;
  plannedPaymentDate: string;
  projectName: string;
  printRecords: PrintRecordItem[];
  reason: string;
  representativeAccountTitle: string;
  operatingAccount?: string;
  representativeVendorName: string;
  rejectionReason?: string;
  history: ExpenseResolutionHistoryItem[];
  correctionRevision?: number;
  correctedAccountSubjectId?: string;
  relatedContract: string;
  relatedMeeting: string;
  resolutionNo: string;
  resolutionMode?: ResolutionMode;
  subject: string;
  supplyAmount: number;
  totalPaymentAmount: number;
  totalOverBudgetAmount: number;
  resolutionType: ResolutionDocumentType;
  voucherCreationMode: VoucherCreationMode;
  transferReceiptStatus?: string;
  vat: number;
  vendorName: string;
  vendorId?: string;
  vendorAddress?: string;
  vendorBusinessCategory?: string;
  vendorBusinessNumber?: string;
  vendorBusinessType?: string;
  vendorContact?: string;
  vendorRepresentative?: string;
  voucherNo?: string;
  voucherGenerated?: boolean;
  voucherStatus?: VoucherStatus;
  voucherConfirmedAt?: string;
  voucherConfirmedBy?: string;
  expenseKind?: ExpenseKind;
  accountingDate?: string;
  actualExpenseDate?: string;
  draftedAt?: string;
  approvedAt?: string;
  disbursedAt?: string;
  isPostApproval?: boolean;
  evidenceKind?: EvidenceKind;
  evidenceStatus?: EvidenceStatus;
  missingEvidenceReason?: string;
  bankTransactionId?: string;
  bankTransactions?: Array<{
    amount: number;
    description: string;
    id: string;
    itemId: string;
    transactionDate: string;
  }>;
  cardTransactionId?: string;
  cardLastFour?: string;
  cardReconciliationStatus?: CorporateCardReconciliationStatus;
  cardSettlementMode?: CorporateCardSettlementMode;
  cardVerificationSource?: CorporateCardVerificationSource;
  bankTransactionUid?: string;
  settlementRecipient?: string;
  settlementCompletedAt?: string;
  settlementAmount?: number;
  pettyCashTransactions?: PettyCashTransaction[];
  complianceWarnings?: string[];
  workflowTransactionId?: string;
};

export function getExpenseAuthorizationReadiness(resolution: ManagedExpenseResolution) {
  const routeCurrent = !hasExpenseApprovalRouteDrift(resolution);
  const expectedApproverCount = resolution.approvalLine.length;
  const linkedOrders = new Set(
    (resolution.authorization?.steps ?? [])
      .filter((step) => {
        const expectedStep = resolution.approvalLine[step.order - 1];
        return step.approver_user_id
          && (resolution.expenseKind !== "BANK_POST_APPROVAL" || step.approver_user_id !== resolution.authorization?.author_user_id)
          && expectedStep
          && step.legacy_step?.approver === expectedStep.approver
          && step.legacy_step?.role === expectedStep.role;
      })
      .map((step) => step.order),
  );
  const linkedApproverCount = linkedOrders.size;
  const authorLinked = Boolean(resolution.authorization?.author_user_id);

  return {
    authorLinked,
    expectedApproverCount,
    linkedApproverCount,
    routeCurrent,
    ready: authorLinked && expectedApproverCount > 0 && linkedApproverCount === expectedApproverCount,
  };
}

export function getApprovalTransitionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/Minified React error|Server Components render|digest property/i.test(message)) {
    return "승인처리 중 서버 오류가 발생했습니다. 새로고침 후 계정 연결 상태를 확인해 주세요.";
  }
  return message || "결재 상태를 변경하지 못했습니다.";
}

export type EvidenceType = "세금계산서" | "계산서" | "영수증" | "현금영수증" | "이체확인증" | "계약서" | "견적서" | "의결서" | "기타";

function mapEvidenceTypeToComplianceKind(value: string): EvidenceKind {
  if (value.includes("세금계산서")) return "E_TAX_INVOICE";
  if (value.includes("계산서")) return "INVOICE";
  if (value.includes("카드")) return "CARD_RECEIPT";
  if (value.includes("현금영수증")) return "CASH_RECEIPT";
  if (value.includes("영수증")) return "SIMPLE_RECEIPT";
  if (value.includes("이체")) return "BANK_TRANSFER";
  return "OTHER_ALTERNATIVE";
}

function getDefaultEvidenceStatus(kind: EvidenceKind): EvidenceStatus {
  if (["E_TAX_INVOICE", "INVOICE", "CARD_RECEIPT", "CASH_RECEIPT"].includes(kind)) return "QUALIFIED";
  if (["EXPENSE_FACT_CONFIRMATION", "OTHER_ALTERNATIVE"].includes(kind)) return "ALTERNATIVE";
  if (kind === "NONE") return "NONE";
  return "GENERAL";
}

function currentDateLabel(value: string) {
  const [, month, day] = value.split("-");
  return month && day ? `${Number(month)}월 ${Number(day)}일` : "당일";
}

export type ResolutionFormState = {
  approvalRecordKind?: ApprovalRecordKind;
  originalApprovalDate?: string;
  originalApprovalReference?: string;
  creationSource: ExpenseCreationSource;
  approvalDocumentId: string;
  approvalDocumentNo: string;
  approvalSkipReason: string;
  approvalSkipReasonDetail: string;
  approvalRoute: ExpenseApprovalRoute;
  expenseKind: ExpenseKind;
  accountingDate: string;
  actualExpenseDate: string;
  evidenceKind: EvidenceKind;
  evidenceStatus: EvidenceStatus;
  missingEvidenceReason: string;
  bankTransactionId: string;
  bankTransactions: NonNullable<ManagedExpenseResolution["bankTransactions"]>;
  cardTransactionId: string;
  cardLastFour: string;
  cardReconciliationStatus: CorporateCardReconciliationStatus;
  cardSettlementMode: CorporateCardSettlementMode;
  cardVerificationSource?: CorporateCardVerificationSource;
  settlementRecipient: string;
  settlementCompletedAt: string;
  accountHolder: string;
  author: string;
  advancePaidAmount: string;
  advancePaidAt: string;
  advancePayer: string;
  advancePaymentMethod: PaymentMethod;
  actualUsedAmount: string;
  budgetItem: string;
  budgetRecommendation: ExpenseBudgetRecommendation | null;
  budgetOverReason: string;
  budgetPeriod: string;
  batchItems: BatchExpenseItem[];
  singleItems: SingleExpenseItem[];
  accountAllocations: AccountAllocation[];
  batchPaymentMode: BatchPaymentMode;
  createdAt: string;
  evidenceType: EvidenceType;
  evidenceFiles: ExpenseEvidenceAttachment[];
  expenseType: ExpenseResolutionType;
  expenseTiming: ExpenseTiming;
  executionMethod: ExecutionMethod;
  expenseBurdenType: ExpenseBurdenType;
  inputMethod: ExpenseInputMethod;
  quickEntryMode: "NONE" | "BUDGET_DIRECT";
  quickPaymentMethod: "CORPORATE_CARD" | "BANK_TRANSFER" | "AUTO_DEBIT" | "CASH" | "PERSONAL_PREPAID";
  quickExpenseCategory: "택시" | "주차" | "통행료" | "식대" | "소모품" | "기타";
  memo: string;
  operationExpenseDetail: string;
  expenseDetailId: string;
  paymentTargetId: string;
  paymentAccountNo: string;
  paymentBank: string;
  paymentFlowType: PaymentFlowType;
  plannedPaymentDate: string;
  postApprovalReason: string;
  bankPaymentLabel?: string;
  originalResolutionId: string;
  settlementDueDate: string;
  settlementManager: string;
  reason: string;
  relatedContract: string;
  relatedMeeting: string;
  resolutionNo: string;
  resolutionMode: ResolutionMode;
  subject: string;
  resolutionType: ResolutionDocumentType;
  projectName: string;
  voucherCreationMode: VoucherCreationMode;
  settlementDifferenceAction: "차액없음" | "추가지급" | "환급필요";
  supplyAmount: string;
  vat: string;
  vendorName: string;
  vendorId: string;
  vendorAddress: string;
  vendorBusinessCategory: string;
  vendorBusinessNumber: string;
  vendorBusinessType: string;
  vendorContact: string;
  vendorRepresentative: string;
};

const currentUser = {
  name: "오학동",
  title: "사무국장",
};
const currentUserName = `${currentUser.name} ${currentUser.title}`;
type PaymentTarget = {
  accountHolder: string;
  accountNumber: string;
  bankName: string;
  id: string;
  label: string;
  sourceLabel: string;
};
export const paymentTargets: PaymentTarget[] = [
  {
    accountHolder: "오학동",
    accountNumber: "110-123-456789",
    bankName: "국민은행",
    id: "staff-oh",
    label: "오학동 사무국장",
    sourceLabel: "직원 기본정보",
  },
  {
    accountHolder: "대방사무용품",
    accountNumber: "1002-333-444555",
    bankName: "우리은행",
    id: "vendor-office",
    label: "대방사무용품",
    sourceLabel: "업체 기본정보",
  },
  {
    accountHolder: "박서연",
    accountNumber: "110-987-654321",
    bankName: "신한은행",
    id: "member-refund",
    label: "박서연 조합원",
    sourceLabel: "조합원 환불계좌",
  },
  {
    accountHolder: "",
    accountNumber: "",
    bankName: "",
    id: "manual",
    label: "직접 입력",
    sourceLabel: "이번 결의서 직접 입력",
  },
];
const resolutionNoPrefix = "지결";
const evidenceTypeOptions: EvidenceType[] = ["세금계산서", "계산서", "영수증", "현금영수증", "이체확인증", "계약서", "견적서", "의결서", "기타"];
export const transactionEvidenceTypeOptions: EvidenceType[] = ["세금계산서", "계산서", "영수증", "현금영수증", "이체확인증", "기타"];
export const projectNameOptions = [
  "사무국 비품 구입",
  "사무국 운영관리",
  "2026년 정기총회 준비",
  "이사회 운영",
  "동작구청 실태조사 대응",
  "업무대행계약 해지 대응",
  "조합원 현행화 작업",
  "탈퇴·자격상실 환불관리",
  "제3차 사업부지 매입 추진",
  "홈페이지·ERP 구축",
  "세무·회계 정비",
  "기타",
];
export const batchEvidenceTypeOptions = ["세금계산서", "계산서", "카드영수증", "현금영수증", "계좌이체확인증", "견적서", "계약서", "의결서", "기타"];
export const legacyOperatingExpenseDetailOptions = [
  "조합장 급여",
  "사무장 급여",
  "사무직원 급여",
  "상여금",
  "보험료",
  "퇴직예치금",
  "감사비",
  "회의비",
  "업무추진비",
  "임대료",
  "도서인쇄비",
  "사무등록비",
  "사무용품비",
  "소모품비",
  "복리후생비",
  "수선비",
  "광고비",
  "수도광열비",
  "통신비",
  "여비교통비",
  "지급수수료",
  "예비비",
  "기타",
];

export type BudgetProfile = Omit<BudgetSnapshot, "budgetCheckStatus" | "budgetUsageRate" | "currentRequestAmount" | "expectedUsedAmount" | "remainingBudgetAmount"> & { mappingStatus?: BudgetMappingStatus };



const OperatingBudgetPrintModal = dynamic(
  () => import("./operating-budget-print-modal").then((module) => module.OperatingBudgetPrintModal),
  {
    loading: () => <p aria-live="polite" className="sr-only">운영비 예산표 출력 화면을 준비하고 있습니다.</p>,
    ssr: false,
  },
);

const ExpenseWithdrawals = lazy(() => import("./expense-withdrawals").then(module => ({ default: module.ExpenseWithdrawals })));

const ExpenseResolutionCreateModal = dynamic(
  () => import("./expense-resolution-create-modal").then((module) => module.ExpenseResolutionCreateModal),
  {
    loading: () => <p aria-live="polite" className="sr-only">지출결의 작성 화면을 준비하고 있습니다.</p>,
    ssr: false,
  },
);

const ExpenseResolutionPrintPreviewModal = dynamic(
  () => import("./expense-resolution-print-preview").then((module) => module.ExpenseResolutionPrintPreviewModal),
  {
    loading: () => <p aria-live="polite" className="sr-only">지출결의 출력 화면을 준비하고 있습니다.</p>,
    ssr: false,
  },
);

const ExpenseResolutionDetailModal = dynamic(
  () => import("./expense-resolution-detail-modal").then((module) => module.ExpenseResolutionDetailModal),
  {
    loading: () => <p aria-live="polite" className="sr-only">지출결의 상세 화면을 준비하고 있습니다.</p>,
    ssr: false,
  },
);

const ExpenseFactConfirmationModal = dynamic(
  () => import("./expense-resolution-detail-modal").then((module) => module.ExpenseFactConfirmationModal),
  { ssr: false },
);

export type PaymentMethod = "계좌이체" | "카드결제" | "현금" | "기타";

export function buildApprovalLine(): ApprovalStep[] {
  return getOrganizationExpenseApprovalLine();
}

export function getApproverLabel(step?: ApprovalStep) {
  return step ? `${step.approver} ${step.role}` : "";
}

function splitActorLabel(actorLabel: string) {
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

function getBudgetCheckStatus(remainingBudgetAmount: number, budgetUsageRate: number): BudgetCheckStatus {
  if (remainingBudgetAmount < 0) {
    return "예산초과";
  }
  if (budgetUsageRate >= 80) {
    return "주의";
  }
  return "정상";
}

function createBudgetSnapshot(
  budgetItem: string,
  requestAmount: number,
  requestedBudgetPeriod: string | undefined,
  budgetProfiles: Record<string, BudgetProfile>,
  currentBudgetId?: string,
  currentBudgetMonth?: string,
  currentApprovalStatus?: ApprovalStatus,
  currentResolutionAmount = 0,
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
  const currentIncludedAmount = selectedProfile?.budgetId
    && currentBudgetId === selectedProfile.budgetId
    && currentBudgetMonth === `${requestedBudgetPeriod}-01`
    && (currentApprovalStatus === "작성중" || currentApprovalStatus === "승인대기")
    ? currentResolutionAmount
    : 0;
  const expectedUsedAmount = profile.usedAmount + (profile.reservedAmount ?? profile.paymentWaitingAmount) + profile.pendingApprovalAmount - currentIncludedAmount + currentRequestAmount;
  const remainingBudgetAmount = selectedProfile ? profile.monthlyBudgetAmount - expectedUsedAmount : 0;
  const annual = selectedProfile && projectAnnualExpenseBudget(selectedProfile, currentRequestAmount - (currentApprovalStatus === "승인대기" ? currentIncludedAmount : 0));
  const budgetUsageRate = annual ? annual.usageRate : selectedProfile && profile.monthlyBudgetAmount > 0 ? Number(((expectedUsedAmount / profile.monthlyBudgetAmount) * 100).toFixed(1)) : 0;

  return {
    ...profile,
    budgetCheckStatus: selectedProfile ? getBudgetCheckStatus(annual ? annual.remaining : remainingBudgetAmount, budgetUsageRate) : "예산항목 선택 필요",
    budgetPeriod: requestedBudgetPeriod ?? profile.budgetPeriod,
    budgetUsageRate,
    currentRequestAmount,
    expectedUsedAmount,
    remainingBudgetAmount,
    annualRemainingAmount: annual ? annual.remaining : undefined,
  };
}

function createBatchExpenseItem(itemNo: number, overrides: Partial<BatchExpenseItem> = {}): BatchExpenseItem {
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

function getResolutionPaymentTargetId(resolution: Pick<ManagedExpenseResolution, "accountHolder" | "paymentAccountNo" | "paymentBank" | "paymentTargetId">) {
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

function applyPaymentTarget(formState: ResolutionFormState, paymentTargetId: string): ResolutionFormState {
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

function calculateSingleExpenseItem(item: SingleExpenseItem, recalculateVat = false): SingleExpenseItem {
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

function summarizeSingleExpenseItems(items: SingleExpenseItem[]) {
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

function getExpenseDetailForBudgetSelection(budgetItem: string, expenseDetailId: string, expenseDetails: OperatingExpenseDetail[]) {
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

function getSingleExpenseTaxCategory(item: { supplyAmount: number | string; taxCategory?: SingleExpenseTaxCategory; vatAmount: number | string }): SingleExpenseTaxCategory {
  return item.taxCategory ?? (toNumber(String(item.supplyAmount)) > 0 && toNumber(String(item.vatAmount)) === 0 ? "NO_VAT" : "TAXABLE");
}

function createBatchExpenseItemFromEvidence(evidence: ExpenseEvidenceAttachment, itemNo: number, reason: string) {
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

function buildSingleExpenseItemsFromOcr(ocr: EvidenceOcrData, fallback: SingleExpenseItem[]) {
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

function getSingleExpenseTaxCategoryLabel(item: { supplyAmount: number | string; taxCategory?: SingleExpenseTaxCategory; vatAmount: number | string }) {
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

function calculateBatchExpenseItem(item: BatchExpenseItem): BatchExpenseItem {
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

function reindexBatchItems(items: BatchExpenseItem[]) {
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

function toPaymentFlowType(value?: ExpenseResolution["paymentFlowType"]): PaymentFlowType {
  const labels: Record<NonNullable<ExpenseResolution["paymentFlowType"]>, PaymentFlowType> = {
    ADVANCE_PAYMENT: "선지급",
    POST_SETTLEMENT: "사후정산",
    PRE_APPROVAL: "사전결의",
  };

  return value ? labels[value] : "사전결의";
}

function toSettlementStatus(value?: ExpenseResolution["settlementStatus"]): SettlementStatus {
  const labels: Record<NonNullable<ExpenseResolution["settlementStatus"]>, SettlementStatus> = {
    ADDITIONAL_PAYMENT: "추가지급",
    HOLD: "보류",
    NOT_REQUIRED: "정산없음",
    REFUND_REQUIRED: "환급필요",
    SETTLED: "정산완료",
    SETTLEMENT_PENDING: "정산대기",
  };

  return value ? labels[value] : "정산없음";
}

function toBudgetCheckStatus(value?: ExpenseResolution["budgetCheckStatus"]): BudgetCheckStatus {
  const labels: Record<NonNullable<ExpenseResolution["budgetCheckStatus"]>, BudgetCheckStatus> = {
    EXCEEDED: "예산초과",
    NORMAL: "정상",
    WARNING: "주의",
  };

  return value ? labels[value] : "정상";
}

function toPrintRecords(records?: NonNullable<ExpenseResolution["printRecords"]>): PrintRecordItem[] {
  return (records ?? []).map((record) => ({
    copyKind: record.copyKind,
    id: record.id,
    memo: record.memo,
    printedAt: record.printedAt,
    printedBy: record.printedBy,
    printNo: record.printNo,
    printPurpose: record.printPurpose,
    storageLocation: record.storageLocation,
  }));
}

export function createHistoryItem({
  actionAt,
  actionLabel,
  actionType,
  actorLabel,
  comment,
}: {
  actionAt: string;
  actionLabel: string;
  actionType: ExpenseResolutionHistoryActionType;
  actorLabel: string;
  comment?: string;
}): ExpenseResolutionHistoryItem {
  const actor = splitActorLabel(actorLabel);
  const key = [actionType, actionAt, actor.actorName, actor.actorTitle, comment ?? actionLabel].join("-");

  return {
    ...actor,
    actionAt,
    actionLabel,
    actionType,
    comment,
    id: key.replace(/[^\dA-Za-z가-힣-]/g, ""),
  };
}

function getSeedActorLabel(resolution: Pick<ManagedExpenseResolution, "id" | "author">) {
  return resolution.id.startsWith("expense-resolution-") ? "오학동 사무국장" : resolution.author;
}

function getApprovalActionAt(order: number) {
  if (order === 1) {
    return "2026-07-02 11:10";
  }
  if (order === 2) {
    return "2026-07-02 14:20";
  }

  return "2026-07-03 09:30";
}

export function buildExpenseResolutionHistory(
  resolution: Pick<
    ManagedExpenseResolution,
    | "approvalLine"
    | "approvalStatus"
    | "author"
    | "evidenceAttached"
    | "evidenceMaterials"
    | "holdReason"
    | "id"
    | "paidAt"
    | "paymentMemo"
    | "paymentStatus"
    | "printRecords"
    | "rejectionReason"
    | "voucherNo"
  >,
) {
  const actorLabel = getSeedActorLabel(resolution);
  const approvalStatus = resolution.approvalStatus;
  const paymentStatus = resolution.paymentStatus;
  const approvalLine = resolution.approvalLine;
  const history: ExpenseResolutionHistoryItem[] = [
    createHistoryItem({
      actionAt: "2026-07-02 10:30",
      actionLabel: "지출결의서 작성",
      actionType: "CREATED",
      actorLabel,
    }),
  ];

  if (approvalStatus !== "작성중") {
    history.push(
      createHistoryItem({
        actionAt: "2026-07-02 10:35",
        actionLabel: "승인요청",
        actionType: "REQUESTED_APPROVAL",
        actorLabel,
      }),
    );
  }

  const approvedSteps = approvalLine.filter((step) => step.status === "승인완료");
  const approvalSteps = approvedSteps.length > 0 || approvalStatus !== "승인완료" ? approvedSteps : buildApprovalLine();
  approvalSteps.forEach((step) => {
    const approverLabel = getApproverLabel(step);
    history.push(
      createHistoryItem({
        actionAt: step.processedAt ? `${step.processedAt} 11:10` : getApprovalActionAt(step.order),
        actionLabel: "결재승인",
        actionType: "APPROVED",
        actorLabel: approverLabel,
        comment: `${approverLabel} 승인`,
      }),
    );
  });

  if (approvalStatus === "반려" && resolution.rejectionReason) {
    const rejectedStep = approvalLine.find((step) => step.status === "반려");
    history.push(
      createHistoryItem({
        actionAt: "2026-07-02 16:20",
        actionLabel: "반려",
        actionType: "REJECTED",
        actorLabel: rejectedStep ? getApproverLabel(rejectedStep) : actorLabel,
        comment: resolution.rejectionReason,
      }),
    );
  }

  if (approvalStatus === "승인완료") {
    history.push(
      createHistoryItem({
        actionAt: "2026-07-03 09:31",
        actionLabel: "지급대기 전환",
        actionType: "PAYMENT_PENDING",
        actorLabel: "시스템",
      }),
    );
  }

  if (resolution.evidenceAttached) {
    history.push(
      createHistoryItem({
        actionAt: "2026-07-02 10:40",
        actionLabel: "증빙자료 첨부",
        actionType: "EVIDENCE_ATTACHED",
        actorLabel,
        comment: resolution.evidenceMaterials.join(", "),
      }),
    );
  }

  if (paymentStatus === "보류" && resolution.holdReason) {
    history.push(
      createHistoryItem({
        actionAt: "2026-07-02 16:30",
        actionLabel: "지급보류",
        actionType: "PAYMENT_HOLD",
        actorLabel: "사무국 관리자",
        comment: resolution.holdReason,
      }),
    );
  }

  if (paymentStatus === "지급완료") {
    history.push(
      createHistoryItem({
        actionAt: `${resolution.paidAt ?? "2026-07-03"} 15:00`,
        actionLabel: "지급완료",
        actionType: "PAYMENT_COMPLETED",
        actorLabel: "시스템",
        comment: resolution.paymentMemo,
      }),
    );
  }

  if (resolution.voucherNo) {
    history.push(
      createHistoryItem({
        actionAt: "2026-07-03 16:50",
        actionLabel: "지출전표 생성",
        actionType: "VOUCHER_CREATED",
        actorLabel: "시스템",
        comment: `전표번호 ${resolution.voucherNo} 생성`,
      }),
    );
  }

  for (const record of resolution.printRecords) {
    history.push(
      createHistoryItem({
        actionAt: record.printedAt,
        actionLabel: record.printPurpose === "미리보기" ? "출력 미리보기" : "보관용 PDF 생성",
        actionType: record.printPurpose === "미리보기" ? "PRINTED" : "ARCHIVED",
        actorLabel: record.printedBy,
        comment: `${record.printNo} · ${record.storageLocation ?? "보관위치 미등록"}`,
      }),
    );
  }

  return history;
}

export function appendExpenseResolutionHistory(resolution: ManagedExpenseResolution, item: ExpenseResolutionHistoryItem) {
  return {
    ...resolution,
    history: [...resolution.history, item],
  };
}

function getInitialCurrentApprover(resolution: ExpenseResolution) {
  if (resolution.currentApprover) {
    return `${resolution.currentApprover} ${resolution.currentApproverTitle ?? ""}`.trim();
  }

  return resolution.approvalStatus === "PENDING" ? getApproverLabel(buildApprovalLine()[0]) : undefined;
}

export function toApprovalStatus(status: ExpenseResolution["approvalStatus"]): ApprovalStatus {
  const labels: Record<ExpenseResolution["approvalStatus"], ApprovalStatus> = {
    APPROVED: "승인완료",
    DRAFT: "작성중",
    PENDING: "승인대기",
    REJECTED: "반려",
  };

  return labels[status];
}

export function toPaymentStatus(status: ExpenseResolution["paymentStatus"]): PaymentStatus {
  const labels: Record<ExpenseResolution["paymentStatus"], PaymentStatus> = {
    BEFORE_PAYMENT: "지급전",
    HOLD: "보류",
    PARTIAL_PAID: "부분지급",
    PAID: "지급완료",
    PAYMENT_PENDING: "지급대기",
  };

  return labels[status];
}

function toApprovalLineStatus(status: ExpenseResolution["approvalLines"][number]["status"]): ApprovalStepStatus {
  const labels: Record<ExpenseResolution["approvalLines"][number]["status"], ApprovalStepStatus> = {
    APPROVED: "승인완료",
    CURRENT: "결재대기",
    REJECTED: "반려",
    WAITING: "대기",
  };

  return labels[status];
}

function toHistoryItem(history: ResolutionHistory): ExpenseResolutionHistoryItem {
  return {
    actionAt: history.actionAt,
    actionLabel: history.actionLabel,
    actionType: history.actionType,
    actorName: history.actorName,
    actorTitle: history.actorTitle ?? "",
    comment: history.comment,
    id: history.id,
  };
}

function toPaymentMethodLabel(method: NonNullable<ExpenseResolution["paymentMethod"]>): PaymentMethod {
  const labels: Record<NonNullable<ExpenseResolution["paymentMethod"]>, PaymentMethod> = {
    BANK_TRANSFER: "계좌이체",
    CARD: "카드결제",
    CASH: "현금",
    OTHER: "기타",
  };

  return labels[method];
}

export function toManagedExpenseResolution(resolution: ExpenseResolution, budgetProfiles: Record<string, BudgetProfile> = {}): ManagedExpenseResolution {
  const expenseItems = reindexBatchItems(
    (resolution.expenseItems ?? []).map((item) =>
      createBatchExpenseItem(item.itemNo, {
        accountTitle: item.accountTitle,
        budgetItem: item.budgetItem,
        description: item.description ?? "",
        evidenceFileName: item.evidenceFileName ?? "",
        evidenceType: item.evidenceType ?? "기타",
        expenseDate: item.expenseDate ?? resolution.plannedPaymentDate,
        expenseType: item.expenseType as ExpenseResolutionType,
        id: item.id,
        itemTitle: item.itemTitle,
        memo: item.memo ?? "",
        overBudgetReason: item.overBudgetReason ?? "",
        actualPaidAmount: item.actualPaidAmount,
        paidAt: item.paidAt,
        paymentMethod: item.paymentMethod ? toPaymentMethodLabel(item.paymentMethod) : "계좌이체",
        paymentStatus: toPaymentStatus(item.paymentStatus),
        supplyAmount: String(item.supplyAmount),
        vatAmount: String(item.vatAmount),
        vendorName: item.vendorName,
        voucherNo: item.voucherNo,
      }),
    ),
  );
  const batchSummary = summarizeBatchItems(expenseItems);
  const resolutionType = resolution.resolutionType ?? "SINGLE";
  const initialVoucherNo = resolution.voucherNo ?? (resolution.paymentStatus === "PAID" ? "지출-2026-0001" : undefined);
  const liveBudgetProfile = resolveBudgetProfile(resolution.budgetItem, resolution.budgetPeriod, budgetProfiles);
  const liveBudgetSnapshot = createBudgetSnapshot(resolution.budgetItem, resolution.totalAmount, resolution.budgetPeriod, budgetProfiles);
  const shouldRefreshEmptyBudgetSnapshot = Boolean(
    liveBudgetProfile
    && (resolution.monthlyBudgetAmount ?? 0) <= 0
    && liveBudgetProfile.monthlyBudgetAmount > 0,
  );
  const managedResolution: ManagedExpenseResolution = {
    id: resolution.id,
    resolutionNo: resolution.resolutionNo,
    subject: resolution.subject ?? "",
    resolutionType,
    projectName: resolution.projectName ?? "",
    createdAt: resolution.createdAt,
    author: `${resolution.createdBy} ${resolution.createdByTitle}`.trim(),
    plannedPaymentDate: resolution.plannedPaymentDate,
    expenseType: resolutionType === "BATCH" ? batchSummary.representativeExpenseType : (resolution.expenseType as ExpenseResolutionType),
    budgetItem: resolution.budgetItem,
    budgetOverReason: resolution.budgetOverReason ?? "",
    batchPaymentMode: resolution.batchPaymentMode ?? "GROUP",
    vendorName: resolutionType === "BATCH" ? batchSummary.representativeVendorName : resolution.vendorName,
    representativeVendorName: resolution.representativeVendorName ?? (resolutionType === "BATCH" ? batchSummary.representativeVendorName : resolution.vendorName),
    representativeAccountTitle: resolution.representativeAccountTitle ?? (resolutionType === "BATCH" ? batchSummary.representativeAccountTitle : resolution.expenseType),
    itemCount: resolution.itemCount ?? (resolutionType === "BATCH" ? batchSummary.itemCount : 1),
    overBudgetItemCount: resolution.overBudgetItemCount ?? batchSummary.overBudgetItemCount,
    totalOverBudgetAmount: resolutionType === "BATCH"
      ? resolution.totalOverBudgetAmount ?? batchSummary.totalOverBudgetAmount
      : getBudgetOverageAmount(resolution.remainingBudgetAmount ?? 0),
    expenseItems,
    voucherCreationMode: resolution.voucherCreationMode ?? (batchSummary.representativeAccountTitle === "복합계정" || batchSummary.representativeVendorName === "다수 거래처" ? "ITEM_VOUCHER" : "GROUP_VOUCHER"),
    paymentBank: resolution.bankName,
    paymentAccountNo: resolution.accountNumber,
    accountHolder: resolution.accountHolder,
    supplyAmount: resolutionType === "BATCH" ? batchSummary.totalSupplyAmount : resolution.supplyAmount,
    vat: resolutionType === "BATCH" ? batchSummary.totalVatAmount : resolution.vatAmount,
    totalPaymentAmount: resolutionType === "BATCH" ? batchSummary.totalAmount : resolution.totalAmount,
    reason: resolution.reason,
    relatedContract: resolution.relatedContract ?? "",
    relatedMeeting: resolution.relatedMeeting ?? "",
    evidenceMaterials: resolution.evidenceFiles.map((file) => file.evidenceTypeLabel),
    evidenceAttached: resolution.evidenceFiles.length > 0,
    approvalLine: resolution.approvalLines.map((line) => ({
      approver: line.approverName,
      order: line.order,
      processedAt: line.approvedAt,
      role: line.approverTitle,
      status: toApprovalLineStatus(line.status),
    })),
    approvalStatus: toApprovalStatus(resolution.approvalStatus),
    currentApprover: getInitialCurrentApprover(resolution),
    paymentStatus: toPaymentStatus(resolution.paymentStatus),
    paidAt: resolution.paidAt,
    paymentMethod: resolution.paymentMethod ? toPaymentMethodLabel(resolution.paymentMethod) : undefined,
    actualPaidAmount: resolution.actualPaidAmount,
    paymentFlowType: toPaymentFlowType(resolution.paymentFlowType),
    settlementStatus: toSettlementStatus(resolution.settlementStatus),
    operationExpenseDetail: resolution.operationExpenseDetail ?? "",
    advancePaidAt: resolution.advancePaidAt,
    advancePayer: resolution.advancePayer,
    advancePaymentMethod: resolution.advancePaymentMethod ? toPaymentMethodLabel(resolution.advancePaymentMethod) : undefined,
    advancePaidAmount: resolution.advancePaidAmount,
    actualUsedAmount: resolution.actualUsedAmount,
    settlementDifference: resolution.settlementDifference,
    settlementDifferenceAction:
      resolution.settlementDifferenceAction === "ADDITIONAL_PAYMENT" ? "추가지급" : resolution.settlementDifferenceAction === "REFUND_REQUIRED" ? "환급필요" : "차액없음",
    advanceReason: resolution.advanceReason,
    postApprovalReason: resolution.postApprovalReason,
    budgetSnapshot:
      resolution.monthlyBudgetAmount !== undefined && !shouldRefreshEmptyBudgetSnapshot
        ? {
            budgetCheckStatus: toBudgetCheckStatus(resolution.budgetCheckStatus),
            calculationBasis: resolution.calculationBasis ?? liveBudgetProfile?.calculationBasis ?? "-",
            budgetPeriod: resolution.budgetPeriod ?? "2026-07",
            budgetUsageRate: resolution.budgetUsageRate ?? 0,
            currentRequestAmount: resolution.currentRequestAmount ?? resolution.totalAmount,
            currentAnnualBudgetAmount:
              resolution.currentAnnualBudgetAmount ?? liveBudgetProfile?.currentAnnualBudgetAmount ?? resolution.monthlyBudgetAmount * 12,
            expectedUsedAmount: resolution.expectedUsedAmount ?? resolution.totalAmount,
            monthlyBudgetAmount: resolution.monthlyBudgetAmount,
            paymentWaitingAmount: resolution.paymentWaitingAmount ?? 0,
            pendingApprovalAmount: resolution.pendingApprovalAmount ?? 0,
            previousAnnualBudgetAmount:
              resolution.previousAnnualBudgetAmount ?? liveBudgetProfile?.previousAnnualBudgetAmount ?? resolution.monthlyBudgetAmount * 12,
            remainingBudgetAmount: resolution.remainingBudgetAmount ?? 0,
            usedAmount: resolution.usedAmount ?? 0,
          }
        : liveBudgetSnapshot,
    printRecords: toPrintRecords(resolution.printRecords),
    rejectionReason: resolution.rejectionReason,
    history: resolution.history.map(toHistoryItem),
    memo: resolution.memo ?? "",
    voucherNo: initialVoucherNo,
    voucherGenerated: Boolean(initialVoucherNo),
    voucherStatus: initialVoucherNo ? "전표초안" : undefined,
  };

  return {
    ...managedResolution,
    history: managedResolution.history.length > 0 ? managedResolution.history : buildExpenseResolutionHistory(managedResolution),
  };
}

function createEditFormState(resolution: ManagedExpenseResolution): ResolutionFormState {
  const bankPost = resolution.expenseKind === "BANK_POST_APPROVAL";
  return {
    creationSource: resolution.creationSource ?? (resolution.approvalDocumentId ? "APPROVAL_LINKED" : "DIRECT"),
    approvalDocumentId: resolution.approvalDocumentId ?? "",
    approvalDocumentNo: resolution.approvalDocumentNo ?? "",
    approvalSkipReason: resolution.approvalSkipReason ?? "",
    approvalSkipReasonDetail: resolution.approvalSkipReason && !["승인 예산 내 일상 지출", "정기·반복 지출", "기존 계약에 따른 지급", "소액경비 일괄결의"].includes(resolution.approvalSkipReason) ? resolution.approvalSkipReason : "",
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
    resolutionNo: resolution.resolutionNo,
    resolutionMode: normalizeResolutionMode(resolution),
    subject: resolution.subject ?? "",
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

function createQuickExpenseConversionFormState(source: QuickExpenseConversionDraft, nextNo: string, authorLabel: string): ResolutionFormState {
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
    subject: source.usageDescription,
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


function getCurrentDateIso() {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Seoul",
    year: "numeric",
  }).format(new Date());
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getNextResolutionNo(resolutions: ManagedExpenseResolution[], currentDate = getCurrentDateIso(), prefix = resolutionNoPrefix) {
  const year = currentDate.slice(0, 4);
  const resolutionNoPattern = new RegExp(`^${escapeRegExp(prefix)}-${year}-(\\d+)$`);
  const maxSequence = resolutions.reduce((max, resolution) => {
    const match = resolution.resolutionNo.match(resolutionNoPattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  return `${prefix}-${year}-${String(maxSequence + 1).padStart(4, "0")}`;
}

function getNextResolutionNoForLoadedPage(resolutions: ManagedExpenseResolution[], serverSuggestion?: string) {
  const localSuggestion = getNextResolutionNo(resolutions);
  return serverSuggestion && serverSuggestion > localSuggestion ? serverSuggestion : localSuggestion;
}

export function getDisplayApprovalLine(resolution: ManagedExpenseResolution) {
  const useCurrentOrganizationRole = ["작성중", "승인대기", "반려"].includes(resolution.approvalStatus);
  const steps = resolution.approvalLine.filter((step) => !useCurrentOrganizationRole || canShowExpenseApprovalParticipant(step.approver, resolution.approvalPolicy?.referenceDate));
  return steps.map((step) => {
    const currentApprover = getApproverLabel(step) === resolution.currentApprover;
    const role = useCurrentOrganizationRole
      ? getOrganizationApproverDisplayRole(step.approver, step.role)
      : step.role;
    return {
      ...step,
      role,
      status: currentApprover && step.status === "대기" ? "결재대기" as const : step.status,
    };
  });
}

type DocumentApprovalParticipant = ExpenseApprovalParticipant & {
  processedAt?: string;
  statusLabel: string;
};

export function getDocumentApprovalParticipants(resolution: ManagedExpenseResolution): DocumentApprovalParticipant[] {
  const previewRoute = getExpenseApprovalPreviewRoute(resolution);
  const approvalLine = previewRoute?.approvalLine ?? getDisplayApprovalLine(resolution);
  const approvalParticipants = previewRoute?.participants ?? resolution.approvalParticipants;

  if (!approvalParticipants?.length) {
    return approvalLine.map((step) => ({
      action: step.role as ExpenseApprovalParticipant["action"],
      approvalOrder: step.order,
      name: step.approver,
      processedAt: getApprovalProcessedAt(resolution, step),
      statusLabel: getDocumentApprovalStatus(step),
      title: step.role,
    }));
  }

  const participants = approvalParticipants.filter((participant) => previewRoute || resolution.approvalStatus === "승인완료"
    || canShowExpenseApprovalParticipant(participant.name, resolution.approvalPolicy?.referenceDate));
  return participants.map((participant) => {
    const approvalStep = participant.approvalOrder
      ? approvalLine.find((step) => step.order === participant.approvalOrder && step.approver === participant.name)
      : undefined;
    const statusLabel = approvalStep
      ? getDocumentApprovalStatus(approvalStep)
      : (participant.action === "작성" ? "작성완료"
        : participant.action === "규정상 생략" ? "생략"
          : participant.action === "후열·보고" ? "후열대상" : "대기");
    return {
      ...participant,
      processedAt: approvalStep ? getApprovalProcessedAt(resolution, approvalStep) : participant.action === "작성" ? resolution.draftedAt ?? resolution.createdAt : undefined,
      statusLabel,
    };
  });
}

export function getExpenseApprovalTimeline(resolution: ManagedExpenseResolution, approvalLine: ApprovalStep[]) {
  const participants = getDocumentApprovalParticipants(resolution);
  const author = participants.find(person => person.action === "작성");
  const approvals = approvalLine.map((step, index) => {
    const person = participants.find(person => person.approvalOrder === step.order && person.name === step.approver);
    const current = step.status === "결재대기" && resolution.approvalStatus === "승인대기";
    const upcoming = !current && (step.status === "대기" || step.status === "결재대기");
    return {
      number: index + 2, name: step.approver, title: person?.title, action: person?.action ?? step.role,
      status: step.status, current, upcoming,
    };
  });
  const steps = [
    ...approvals.filter(step => step.current),
    ...approvals.filter(step => !step.current && !step.upcoming).reverse(),
    ...approvals.filter(step => step.upcoming),
    {
      number: 1, name: author?.name ?? resolution.author, title: author?.title, action: "작성",
      status: resolution.approvalStatus === "작성중" ? "초안" : "작성완료", current: false, upcoming: false,
    },
  ];
  const completed = steps.filter(step => step.status === "승인완료" || step.status === "작성완료").length;
  const notes = participants.filter(person => person.action === "규정상 생략" || person.action === "후열·보고");
  return { steps, completed, notes };
}

function getDocumentApprovalStatus(step: ApprovalStep) {
  return ["대기", "결재대기"].includes(step.status) ? "서명란" : step.status;
}

export function getRelatedVoucherNo(resolution: ManagedExpenseResolution) {
  if (resolution.voucherNo) {
    return resolution.voucherNo;
  }

  const itemVoucherNos = resolution.expenseItems.map((item) => item.voucherNo).filter(Boolean);
  return itemVoucherNos.length > 0 ? itemVoucherNos.join(", ") : "-";
}

function getResolutionVoucherNos(resolution: ManagedExpenseResolution) {
  return [resolution.voucherNo, ...resolution.expenseItems.map((item) => item.voucherNo)].filter(Boolean) as string[];
}

export function getNextExpenseVoucherNo(resolutions: ManagedExpenseResolution[], currentDate = getCurrentDateIso()) {
  return getNextDocumentNo("EXPENSE_VOUCHER", resolutions.flatMap(getResolutionVoucherNos), Number(currentDate.slice(0, 4)));
}

export function getVoucherStatusLabel(resolution: ManagedExpenseResolution) {
  if (!resolution.voucherNo) {
    return "미생성";
  }

  return resolution.voucherStatus ?? "전표초안";
}

export function applyVoucherDraft(resolution: ManagedExpenseResolution, voucherNo: string, actionAt = "2026-07-03 09:32") {
  if (resolution.voucherNo) {
    return resolution;
  }

  if (resolution.resolutionType === "BATCH" && resolution.voucherCreationMode === "ITEM_VOUCHER") {
    const expenseItems = resolution.expenseItems.map((item) => ({
      ...item,
      voucherNo: `${voucherNo}-${String(item.itemNo).padStart(2, "0")}`,
      voucherStatus: "전표초안" as const,
    }));
    const itemVoucherNos = expenseItems.map((item) => item.voucherNo).filter(Boolean).join(", ");

    return {
      ...resolution,
      expenseItems,
      history: [
        ...resolution.history,
        createHistoryItem({
          actionAt,
          actionLabel: "지출전표 초안 생성",
          actionType: "VOUCHER_CREATED",
          actorLabel: "시스템",
          comment: `항목별 전표초안 ${itemVoucherNos} 생성`,
        }),
      ],
      voucherGenerated: true,
      voucherNo: expenseItems[0]?.voucherNo,
      voucherStatus: "전표초안" as const,
    };
  }

  return {
    ...resolution,
    history: [
      ...resolution.history,
      createHistoryItem({
        actionAt,
        actionLabel: "지출전표 초안 생성",
        actionType: "VOUCHER_CREATED",
        actorLabel: "시스템",
        comment: `전표번호 ${voucherNo} 초안 생성`,
      }),
    ],
    voucherGenerated: true,
    voucherNo,
    voucherStatus: "전표초안" as const,
  };
}

export function applyVoucherConfirmation(resolution: ManagedExpenseResolution, confirmedAt = "2026-07-03 16:50") {
  if (!resolution.voucherNo || resolution.voucherStatus !== "전표초안") {
    return resolution;
  }

  return {
    ...resolution,
    expenseItems: resolution.expenseItems.map((item) => (item.voucherNo ? { ...item, voucherStatus: "전표확정" as const } : item)),
    history: [
      ...resolution.history,
      createHistoryItem({
        actionAt: confirmedAt,
        actionLabel: "지출전표 확정",
        actionType: "VOUCHER_CREATED",
        actorLabel: currentUserName,
        comment: `전표번호 ${getRelatedVoucherNo(resolution)} 확정`,
      }),
    ],
    voucherConfirmedAt: confirmedAt,
    voucherConfirmedBy: currentUserName,
    voucherGenerated: true,
    voucherStatus: "전표확정" as const,
  };
}

function getArchiveStorageLocation(resolution: ManagedExpenseResolution, sequence: number) {
  const dateSource = resolution.plannedPaymentDate || resolution.createdAt || getCurrentDateIso();
  const [year = "2026", month = "07"] = dateSource.split("-");
  return `${year}년 ${resolution.expenseType} 지출결의서 / ${Number(month)}월 / ${String(sequence).padStart(3, "0")}`;
}

export function formatFileSize(size: number) {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
}

function unwrapEvidenceUploadResult(result: ExpenseEvidenceAttachment | ExpenseEvidenceUploadResult) {
  if ("ok" in result) {
    if (!result.ok) throw new Error(result.message);
    return result.attachment;
  }
  return result;
}

export function getEvidenceUploadErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "업로드 실패");
  if (/Server Components render|Server Action.*not found|Failed to find Server Action|digest property/i.test(message)) {
    return "화면이 새 버전으로 업데이트되었습니다. 새로고침한 후 증빙파일을 다시 선택해 주세요.";
  }
  return message;
}

export async function uploadExpenseEvidenceViaRoute(formData: FormData): Promise<ExpenseEvidenceUploadResult> {
  const response = await fetch("/api/finance/expense-evidence", { body: formData, method: "POST" });
  const result = await response.json().catch(() => null) as ExpenseEvidenceUploadResult | null;
  if (result && typeof result === "object" && "ok" in result) return result;
  throw new Error(response.ok
    ? "증빙자료 처리 결과를 확인하지 못했습니다. 다시 시도해 주세요."
    : "증빙자료를 전송하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export function OcrValue({ confirmed = false, label, value }: { confirmed?: boolean; label: string; value: string }) {
  const missing = value === "-";
  const status = missing ? "인식 안 됨" : confirmed ? "사용자 확인" : "자동입력 · 확인 필요";
  return (
    <div>
      <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-[var(--color-stone)]">{label}</p><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${missing ? "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]" : confirmed ? "bg-[var(--color-sprout)] text-[var(--color-green-ink)]" : "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]"}`}>{status}</span></div>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}

function getFormAmounts(form: ResolutionFormState, profiles: Record<string, BudgetProfile>, editing?: ManagedExpenseResolution,
  formSingleSummary = summarizeSingleExpenseItems(form.singleItems)) {
  const formTotalAmount = formSingleSummary.totalAmount;
  const accountTitle = new Set(form.accountAllocations.map(item => item.accountTitle)).size > 1
    ? "복합계정" : form.accountAllocations[0]?.accountTitle ?? form.expenseType;
  const formBudgetSnapshot = createBudgetSnapshot(form.budgetItem, formTotalAmount, form.budgetPeriod,
    profiles, editing?.budgetId, editing?.budgetMonth, editing?.approvalStatus, editing?.totalPaymentAmount);
  return {
    formSingleSummary, formTotalAmount, accountTitle, formBudgetSnapshot,
    accountAllocationTotal: form.accountAllocations.reduce((sum, item) => sum + toNumber(item.amount), 0),
    settlementDifference: toNumber(form.advancePaidAmount) - toNumber(form.actualUsedAmount || String(formTotalAmount)),
  };
}

function createBankTransactionDraftFormState(transaction: BankTransactionResolutionCandidate, nextNo: string, author: string): ResolutionFormState {
  const amount = transaction.withdrawalAmount;
  const sourceDate = transaction.sourceTransactionDate ?? transaction.transactedAt.slice(0, 10);
  return {
    ...createFormState(nextNo, undefined, author),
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

function getApprovalProcessedAt(resolution: ManagedExpenseResolution, step: ApprovalStep) {
  if (["대기", "결재대기"].includes(step.status)) return undefined;
  if (step.processedAt && /[ T]\d{2}:\d{2}/.test(step.processedAt)) return step.processedAt;
  const approvalHistory = resolution.history.find(
    (item) => item.actionType === "APPROVED" && `${item.actorName} ${item.actorTitle}`.trim() === getApproverLabel(step),
  );
  return approvalHistory?.actionAt ?? step.processedAt;
}

function getCurrentDateTime() {
  const now = new Date();
  const date = getCurrentDateIso();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${date} ${hours}:${minutes}`;
}

function downloadTextFile({ content, fileName, mimeType }: { content: string; fileName: string; mimeType: string }) {
  const blob = new Blob(["\ufeff", content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function getPrintValidationWarnings(resolution: ManagedExpenseResolution) {
  const warnings: string[] = [];

  if (!resolution.vendorName.trim() || resolution.vendorName === "거래처 미입력") {
    warnings.push("거래처가 입력되지 않았습니다. 보관용 출력 전 거래처 정보를 확인해주세요.");
  }

  if (resolution.reason.trim().length < 10) {
    warnings.push("지출사유가 너무 짧습니다. 보관용 문서에는 구체적인 지출사유를 입력해주세요.");
  }

  if (resolution.totalPaymentAmount <= 0) {
    warnings.push("총지급액이 0원 이하입니다. 금액 정보를 확인해주세요.");
  }

  if (!resolution.budgetItem.trim()) {
    warnings.push("예산항목이 선택되지 않았습니다. 예산항목을 확인해주세요.");
  }

  if ((resolution.budgetSnapshot.annualRemainingAmount ?? resolution.budgetSnapshot.remainingBudgetAmount) < 0 && !resolution.budgetOverReason.trim()) {
    warnings.push("예산을 초과한 지출결의입니다. 초과사유를 입력한 후 보관용 출력하는 것을 권장합니다.");
  }

  if (resolution.approvalLine.length === 0) {
    warnings.push("결재선이 없습니다. 결재선을 확인해주세요.");
  }

  return warnings;
}

export function getEvidenceRows(resolution: ManagedExpenseResolution) {
  return (resolution.evidenceFiles ?? []).map((file) => ({
    amount: resolution.totalPaymentAmount,
    attachedAt: file.uploadedAt,
    evidenceType: file.evidenceType,
    fileName: file.fileName,
    issuer: resolution.vendorName,
  }));
}

export function getHistoryTone(actionType: ExpenseResolutionHistoryActionType) {
  const tones: Record<ExpenseResolutionHistoryActionType, string> = {
    APPROVED: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
    ARCHIVED: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
    CREATED: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
    EVIDENCE_ATTACHED: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    PAYMENT_COMPLETED: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
    PAYMENT_HOLD: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
    PAYMENT_PENDING: "bg-[var(--color-lilac-mist)] text-[var(--color-amethyst)]",
    PRINTED: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    REJECTED: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
    REQUESTED_APPROVAL: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
    SAVED_DRAFT: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    UPDATED: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    VOUCHER_CREATED: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  };

  return tones[actionType];
}

function isCurrentUserApprover(resolution: ManagedExpenseResolution, viewer?: ReimbursementMember) {
  return viewer ? canApproveExpense(resolution, viewer) : resolution.currentApprover === currentUserName;
}

function scopeButtonClass(active: boolean) {
  return `rounded-full border border-[var(--color-soft-border)] px-3 py-1.5 text-sm font-bold ${active ? "bg-[var(--color-pressed-charcoal)] text-white" : "bg-white text-[var(--color-stone)] hover:bg-[var(--color-cloud-veil)]"}`;
}

export function ExpenseResolutionPage({
  loadOperatingPrint,
  viewer,
  previewDebit,
  createEvidenceDownloadUrl,
  dataLoadError,
  deleteEvidence,
  deleteResolution,
  ensureBusinessPartnerFromOcr,
  getEvidenceOcrJob,
  initialResolutions,
  initialListPage,
  initialNextResolutionNo,
  initialFormOptions,
  loadAccountSubjects,
  loadFormOptions,
  loadPendingWithdrawals,
  createWithdrawalDraft,
  refreshWithdrawalDrafts,
  initialWithdrawalsOpen = false,
  loadResolutionDetail,
  initialBankTransactions = [],
  initialCardTransactions = [],
  initialApprovalDocuments = [],
  initialBudgetProfiles = {},
  budgetDataError,
  initialExpenseDetails = [],
  directExpenseSettings = defaultExpenseComplianceSettings,
  initialBankTransactionId,
  initialEditResolutionId,
  initialEntryStart,
  initialQuickExpense,
  initialResolutionId,
  convertQuickExpense,
  correctApprovedResolution,
  amendAccountingReview,
  loadAccountingReviewOptions,
  loadCorrectionOptions,
  persistResolution,
  autoLinkAccounts,
  saveFactConfirmation,
  listFactConfirmations,
  deleteFactConfirmation,
  uploadFactSupportingFile,
  retryEvidenceOcrJob,
  transitionApproval,
  transitionDisbursement,
  uploadEvidence,
}: {
  viewer?: ReimbursementMember;
  previewDebit?: typeof previewDraftDebit;
  createEvidenceDownloadUrl?: (storagePath: string) => Promise<string>;
  dataLoadError?: string;
  deleteEvidence?: (storagePath: string) => Promise<void>;
  deleteResolution?: (resolutionId: string, actorLabel: string) => Promise<void>;
  ensureBusinessPartnerFromOcr?: (input: BusinessPartnerOcrInput) => Promise<BusinessPartnerRegistrationResult>;
  getEvidenceOcrJob?: (id: string) => Promise<EvidenceOcrJobProgress>;
  initialResolutions?: ManagedExpenseResolution[];
  initialListPage?: ExpenseResolutionListPage;
  initialNextResolutionNo?: string;
  initialFormOptions?: ExpenseResolutionFormOptions;
  loadAccountSubjects?: () => Promise<ExpenseAccountSubject[]>;
  loadFormOptions?: (bankTransactionId?: string, linkedIds?: string[] | "bulk") => Promise<ExpenseResolutionFormOptions>;
  loadPendingWithdrawals?: LoadPendingWithdrawals;
  createWithdrawalDraft?: typeof createWithdrawalDraftAction;
  refreshWithdrawalDrafts?: () => Promise<void>;
  initialWithdrawalsOpen?: boolean;
  loadResolutionDetail?: (id: string) => Promise<ManagedExpenseResolution>;
  initialBankTransactions?: BankTransactionResolutionCandidate[];
  initialCardTransactions?: CorporateCardTransactionCandidate[];
  initialApprovalDocuments?: ApprovalDocumentCandidate[];
  initialBudgetProfiles?: Record<string, BudgetProfile>;
  loadOperatingPrint?: typeof import("@/app/basic-info/operating-2026/actions").readOperatingPrint;
  budgetDataError?: string;
  initialExpenseDetails?: OperatingExpenseDetail[];
  directExpenseSettings?: ExpenseComplianceSettings;
  initialBankTransactionId?: string;
  initialEditResolutionId?: string;
  initialEntryStart?: ExpenseEntryStart;
  initialQuickExpense?: QuickExpenseConversionDraft;
  initialResolutionId?: string;
  convertQuickExpense?: (sourceId: string, resolution: ManagedExpenseResolution) => Promise<ManagedExpenseResolution>;
  correctApprovedResolution?: (input: ExpenseCorrectionInput) => Promise<ManagedExpenseResolution>;
  amendAccountingReview?: (input: ExpenseCorrectionInput) => Promise<ManagedExpenseResolution>;
  loadAccountingReviewOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  loadCorrectionOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  persistResolution?: (resolution: ManagedExpenseResolution) => Promise<ManagedExpenseResolution>;
  autoLinkAccounts?: (id: string) => Promise<ExpenseAccountLinkResult>;
  saveFactConfirmation?: (input: ExpenseFactConfirmationInput) => Promise<string>;
  listFactConfirmations?: (resolutionId: string) => Promise<ExpenseFactConfirmation[]>;
  deleteFactConfirmation?: (id: string, resolutionId: string, actorLabel: string) => Promise<void>;
  uploadFactSupportingFile?: (formData: FormData) => Promise<{ fileName: string; id: string }>;
  retryEvidenceOcrJob?: (id: string) => Promise<void>;
  transitionApproval?: (input: ApprovalTransitionRequest) => Promise<ApprovalTransitionResult>;
  transitionDisbursement?: (input: DisbursementTransitionRequest) => Promise<DisbursementTransitionResult>;
  uploadEvidence?: (formData: FormData) => Promise<ExpenseEvidenceAttachment | ExpenseEvidenceUploadResult>;
} = {}) {
  const router = useRouter();
  const currentUserName = viewer?.display_name ?? `${currentUser.name} ${currentUser.title}`;
  const uploadEvidenceRequest = uploadEvidence ?? uploadExpenseEvidenceViaRoute;
  const [resolutions, setResolutions] = useState<ManagedExpenseResolution[]>(() =>
    initialResolutions ?? [],
  );
  const initialEditCandidate = initialEditResolutionId
    ? initialResolutions?.find((resolution) => resolution.id === initialEditResolutionId)
    : undefined;
  const initialEditResolution = initialEditCandidate && !isLegacySmallExpenseResolution(initialEditCandidate) && (viewer
    ? canEditExpense(initialEditCandidate, viewer)
    : initialEditCandidate.author === currentUserName && ["작성중", "승인대기", "반려"].includes(initialEditCandidate.approvalStatus))
    ? initialEditCandidate
    : undefined;
  const initialEditDenied = Boolean(initialEditCandidate && !initialEditResolution);
  const [formOptions, setFormOptions] = useState<ExpenseResolutionFormOptions>(() => initialFormOptions ?? {
    approvalDocuments: initialApprovalDocuments,
    bankTransactions: initialBankTransactions,
    cardTransactions: initialCardTransactions,
    directExpenseSettings,
    expenseDetails: initialExpenseDetails,
  });
  const [formOptionsLoaded, setFormOptionsLoaded] = useState(!loadFormOptions || Boolean(initialFormOptions && !initialEditResolutionId));
  const [isFormOptionsLoading, setIsFormOptionsLoading] = useState(false);
  const formOptionsRequest = useRef<Promise<ExpenseResolutionFormOptions> | null>(null);
  const bulkOptions = useRef<Promise<ExpenseResolutionFormOptions> | null>(null);
  const initialBankDraft = formOptions.bankTransactions.find((item) => item.id === initialBankTransactionId && !item.linkedResolutionId);
  const [isLocalStorageHydrated, setIsLocalStorageHydrated] = useState(false);
  const [saveError, setSaveError] = useState("");
  const savingResolution = useRef(false);
  const [isSavingResolution, setIsSavingResolution] = useState(false);
  const [batchImportResult, setBatchImportResult] = useState<ExpenseResolutionImportResult | null>(null);
  const [batchImportFileName, setBatchImportFileName] = useState("");
  const [batchImportError, setBatchImportError] = useState("");
  const [evidenceUploadError, setEvidenceUploadError] = useState("");
  const [vendorRegistrationNotice, setVendorRegistrationNotice] = useState("");
  const [isEvidenceUploading, setIsEvidenceUploading] = useState(false);
  const [evidenceOcrProgress, setEvidenceOcrProgress] = useState<Record<string, EvidenceOcrJobProgress>>({});
  const [activeTab, setActiveTab] = useState<ResolutionTabKey>(initialListPage?.scope ?? "all");
  const [localSubmittedOnly, setLocalSubmittedOnly] = useState(false);
  const withdrawals = usePendingWithdrawals(loadPendingWithdrawals, formOptions.bankTransactions, initialWithdrawalsOpen);
  const [savingWithdrawals, setSavingWithdrawals] = useState(false);
  const listScope = withdrawals.open ? "withdrawals" : initialListPage ? initialListPage.scope ?? "all" : activeTab;
  const mineScope = listScope === "mine";
  const submittedOnly = mineScope && (initialListPage ? initialListPage.submittedOnly === true : localSubmittedOnly);
  const [searchQuery, setSearchQuery] = useState(initialListPage?.query ?? "");
  const [monthFilter, setMonthFilter] = useState(initialListPage?.month ?? "");
  const [sortOrder, setSortOrder] = useState<ExpenseResolutionSort>(initialListPage?.sort ?? defaultExpenseResolutionSort);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [isListNavigationPending, startListNavigation] = useTransition();
  const [filters, setFilters] = useState<ExpenseResolutionFilters>({});
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(!initialEditResolution && !initialResolutionId && Boolean(initialBankDraft || initialEntryStart || initialQuickExpense));
  const [editingResolutionId, setEditingResolutionId] = useState<string | null>(initialEditResolution?.id ?? null);
  const [editingBudgetLink, setEditingBudgetLink] = useState(false);
  const isEditingInWorkspace = Boolean(editingResolutionId && !isCreateModalOpen);
  const isFormOpen = isCreateModalOpen || isEditingInWorkspace;
  const [offPageResolutionId, setOffPageResolutionId] = useState<string>();
  const [isOperatingBudgetPrintOpen, setIsOperatingBudgetPrintOpen] = useState(false);
  const [paymentTargetId, setPaymentTargetId] = useState<string | null>(null);
  const [factConfirmationTarget, setFactConfirmationTarget] = useState<{ detailItem?: BatchExpenseItem; resolution: ManagedExpenseResolution } | null>(null);
  const [printWarning, setPrintWarning] = useState<{ resolutionId: string; warnings: string[] } | null>(null);
  const [printPreviewTargetId, setPrintPreviewTargetId] = useState<string | null>(null);
  const {
    selectedDetailId, setSelectedDetailId, pendingDetailId, openDetailModal,
    retainedId: getRetainedId, retainDetail, currentRequest, cancelPendingDetail,
  } = useResolutionDetail(initialEditResolution?.id ?? initialResolutionId ?? null, loadResolutionDetail, setResolutions, setSaveError);
  const [actionSuccess, setActionSuccess] = useState<{ id: string; label: string; href?: string }>();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const workspaceHeaderRef = useRef<HTMLDivElement>(null);
  const [linkingAccountId, setLinkingAccountId] = useState<string>();
  const [rejectionForm, setRejectionForm] = useState<RejectionFormState | null>(null);
  const [formState, setFormState] = useState<ResolutionFormState>(() => {
    const nextResolutionNo = initialNextResolutionNo ?? formOptions.nextResolutionNo;
    if (initialEditResolution) return createEditFormState(initialEditResolution);
    if (initialBankDraft) return createBankTransactionDraftFormState(initialBankDraft, getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), currentUserName);
    if (initialQuickExpense) return createQuickExpenseConversionFormState(initialQuickExpense, getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), currentUserName);
    const form = createFormState(getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), undefined, currentUserName);
    return initialEntryStart === "reimbursement" ? { ...form, expenseTiming: "REIMBURSEMENT", paymentFlowType: "사후정산" } : form;
  });
  const [quickConversionSourceId, setQuickConversionSourceId] = useState<string | null>(initialQuickExpense?.sourceId ?? null);
  const expenseDetailSelectionRef = useRef<"AUTO" | "MANUAL">(initialEditResolution ? "MANUAL" : "AUTO");
  const [paymentForm, setPaymentForm] = useState<PaymentFormState>({
    actualPaidAmount: "",
    accountHolder: "",
    batchPaymentMode: "GROUP",
    paidAt: getCurrentDateIso(),
    paymentBank: "",
    paymentAccountNo: "",
    paymentMemo: "",
    paymentMethod: "계좌이체",
  });
  const selectedDetail = selectedDetailId ? resolutions.find((resolution) => resolution.id === selectedDetailId) : undefined;
  const paymentTarget = paymentTargetId ? resolutions.find((resolution) => resolution.id === paymentTargetId) : undefined;
  const printPreviewTarget = printPreviewTargetId ? resolutions.find((resolution) => resolution.id === printPreviewTargetId) : undefined;
  const printWarningResolution = printWarning ? resolutions.find((resolution) => resolution.id === printWarning.resolutionId) : undefined;
  const legacySmallExpenseCount = useMemo(() => resolutions.filter(isLegacySmallExpenseResolution).length, [resolutions]);

  const formEditingResolution = editingResolutionId ? resolutions.find((resolution) => resolution.id === editingResolutionId) : undefined;
  const singleSummary = useMemo(() => summarizeSingleExpenseItems(formState.singleItems), [formState.singleItems]);
  const formAmounts = getFormAmounts(formState, initialBudgetProfiles, formEditingResolution, singleSummary);
  const { formTotalAmount, accountAllocationTotal, accountTitle, formBudgetSnapshot, settlementDifference } = formAmounts;
  const formBatchSummary = useMemo(() => summarizeBatchItems(formState.batchItems), [formState.batchItems]);
  const effectiveFormTotalAmount = formState.resolutionType === "BATCH" ? formBatchSummary.totalAmount : formTotalAmount;
  const bankIds = new Set([formState.bankTransactionId, ...formState.bankTransactions.map(t => t.id)].filter(Boolean));
  function getBudgetLinkProblem(resolution: ManagedExpenseResolution) {
    const profile = resolveBudgetProfileById(resolution.budgetId, getExpenseBudgetPeriod(resolution), initialBudgetProfiles);
    const linked = profile && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0);
    return getExpenseResolutionBudgetLinkError(resolution, linked ? "LINKED" : undefined);
  }
  const showBudgetLinkPanel = formState.resolutionType === "SINGLE" && formEditingResolution && (editingBudgetLink || getBudgetLinkProblem(formEditingResolution));
  const selectedBudgetLinkProblem = selectedDetail && ["작성중", "반려"].includes(selectedDetail.approvalStatus)
    ? getBudgetLinkProblem(selectedDetail) || (saveError.includes(expenseBudgetLinkMessage) ? expenseBudgetLinkMessage : undefined)
    : undefined;
  const selectedPreparationHref = selectedDetail?.expenseKind === "BANK_POST_APPROVAL"
    && selectedDetail.approvalStatus === "작성중" && selectedDetail.actualExpenseDate && canPrepareBankDraftSubmissions(viewer)
    ? `/finance/expense-authorizations?month=${encodeURIComponent(selectedDetail.actualExpenseDate.slice(0, 7))}#bank-draft-preparation-title`
    : undefined;
  const processedScope = listScope === "processed";
  const activeTabItem = tabItems.find(item => item.key === activeTab) ?? tabItems[0];
  const visibleResolutions = useExpenseResolutionList({
    resolutions, activeTab, viewer, initialListPage, initialResolutions, offPageResolutionId,
    monthFilter, mineScope, submittedOnly, sortOrder, filters, query: initialListPage ? "" : deferredSearchQuery,
    fallbackApprover: currentUserName,
  });
  const selectedIndex = visibleResolutions.findIndex((resolution) => resolution.id === selectedDetailId);
  const previousResolution = selectedIndex > 0 ? visibleResolutions[selectedIndex - 1] : undefined;
  const nextResolution = selectedIndex >= 0 ? visibleResolutions[selectedIndex + 1] : undefined;
  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const settlementCandidates = useMemo(() => resolutions.filter(isEmployeeAdvanceSettlementSource), [resolutions]);
  const formBankTransactionCandidates = useMemo(
    () => getEditBankTransactionCandidates(formOptions.bankTransactions, editingResolutionId, {
      bankTransactionId: formState.bankTransactionId,
      bankTransactions: formState.bankTransactions,
    }),
    [editingResolutionId, formOptions.bankTransactions, formState.bankTransactionId, formState.bankTransactions],
  );
  const pendingEvidenceJobIds = formState.evidenceFiles
    .filter((file) => file.ocrJobId && file.ocrStatus === "REVIEW_REQUIRED")
    .map((file) => file.ocrJobId)
    .join(",");

  async function ensureFormOptions(bankTransactionId?: string, linkedIds?: string[]) {
    if (!loadFormOptions) return formOptions;
    if (formOptionsLoaded && !bankTransactionId && !linkedIds?.some(id => !formOptions.bankTransactions.some(row => row.id === id))) return formOptions;
    setIsFormOptionsLoading(true);
    setSaveError("");
    try {
      const options = linkedIds?.length
        ? await loadFormOptions(undefined, linkedIds)
        : bankTransactionId ? await loadFormOptions(bankTransactionId)
          : await (formOptionsRequest.current ??= loadFormOptions());
      setFormOptions(options);
      // A narrowed edit result must never replace the general creation options.
      setFormOptionsLoaded(!linkedIds?.length);
      return options;
    } catch (error) {
      formOptionsRequest.current = null;
      setSaveError(error instanceof Error ? error.message : "작성용 기준정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
      return null;
    } finally {
      setIsFormOptionsLoading(false);
    }
  }

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;

    const updateWorkspaceTop = () => {
      workspace.style.setProperty("--expense-resolution-workspace-top", `${workspace.getBoundingClientRect().top + window.scrollY}px`);
    };
    updateWorkspaceTop();
    window.addEventListener("resize", updateWorkspaceTop);

    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateWorkspaceTop);
    const headers = [
      workspaceHeaderRef.current,
      workspace.closest("main")?.parentElement?.querySelector(":scope > header"),
      document.querySelector("[data-erp-global-favorites]"),
    ];
    for (const header of headers) {
      if (header) observer?.observe(header);
    }

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateWorkspaceTop);
    };
  }, []);

  useEffect(() => {
    let storedResolutions: ManagedExpenseResolution[] | undefined;
    if (initialResolutions === undefined && !persistResolution && !dataLoadError) {
      const stored = localStorage.getItem(expenseResolutionLocalStorageKey);
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as ManagedExpenseResolution[];
          if (Array.isArray(parsed)) storedResolutions = parsed;
        } catch {
          localStorage.removeItem(expenseResolutionLocalStorageKey);
        }
      }
    }
    const restoreTimer = window.setTimeout(() => {
      if (initialResolutions !== undefined) {
        const retainedId = getRetainedId();
        const outsidePageId = retainedId && !initialResolutions.some((resolution) => resolution.id === retainedId) ? retainedId : undefined;
        setOffPageResolutionId(outsidePageId);
        setResolutions((current) => {
          const retained = outsidePageId && current.find((resolution) => resolution.id === outsidePageId);
          return retained ? [...initialResolutions, retained] : initialResolutions;
        });
      }
      else if (storedResolutions) setResolutions(storedResolutions);
      setIsLocalStorageHydrated(true);
    }, 0);
    return () => {
      window.clearTimeout(restoreTimer);
    };
  }, [initialResolutions, persistResolution, dataLoadError, getRetainedId]);

  useEffect(() => {
    if (isLocalStorageHydrated && initialResolutions === undefined && !persistResolution && !dataLoadError) {
      localStorage.setItem(expenseResolutionLocalStorageKey, JSON.stringify(resolutions));
    }
  }, [isLocalStorageHydrated, resolutions, initialResolutions, persistResolution, dataLoadError]);

  function withAutomaticExpenseDetail(formState: ResolutionFormState, formOptions: ExpenseResolutionFormOptions): ResolutionFormState {
    const evidenceText = formState.evidenceFiles.map((file) => [
      file.ocrData.itemName,
      file.ocrData.recognizedText,
      file.ocrData.items?.map((item) => item.itemName).join(" "),
    ].filter(Boolean).join(" ")).join(" ");
    const result = recommendOperatingExpenseDetail(formOptions.expenseDetails, {
      evidenceText,
      itemName: formState.singleItems.map((item) => item.itemName).join(" "),
      memo: formState.memo,
      reason: formState.reason,
      subject: formState.subject,
      vendorBusinessCategory: formState.vendorBusinessCategory,
      vendorBusinessType: formState.vendorBusinessType,
      vendorName: formState.vendorName,
    });
    if (!result || result.detail.id === formState.expenseDetailId) return formState;
    return {
      ...formState,
      budgetItem: result.detail.budgetItem,
      budgetRecommendation: result.recommendation,
      expenseDetailId: result.detail.id,
      operationExpenseDetail: result.detail.name,
      accountAllocations: formState.accountAllocations.length === 1
        ? formState.accountAllocations.map((allocation) => ({ ...allocation, accountTitle: result.recommendation.accountTitle, budgetItem: result.detail.budgetItem }))
        : formState.accountAllocations,
    };
  }

  const applyAutomaticExpenseDetail = useEffectEvent(() => {
    if (!isFormOpen || formState.resolutionType === "BATCH" || expenseDetailSelectionRef.current === "MANUAL") return;
    setFormState(current => withAutomaticExpenseDetail(current, formOptions));
  });

  useEffect(() => {
    if (!isFormOpen || formState.resolutionType === "BATCH" || expenseDetailSelectionRef.current === "MANUAL") return;
    const timer = window.setTimeout(applyAutomaticExpenseDetail, 0);
    return () => window.clearTimeout(timer);
  }, [formState.evidenceFiles, formState.expenseDetailId, formState.memo, formState.reason, formState.resolutionType, formState.singleItems, formState.subject, formState.vendorBusinessCategory, formState.vendorBusinessType, formState.vendorName, formOptions.expenseDetails, isFormOpen]);

  async function openCreateModal(bankTransactionId?: string) {
    if (isEditingInWorkspace || savingWithdrawals) return;
    const options = await ensureFormOptions(bankTransactionId);
    if (!options) return;
    const selected = bankTransactionId && options.bankTransactions.find(row =>
      row.id === bankTransactionId && !row.linkedResolutionId && row.withdrawalAmount > 0);
    if (bankTransactionId && !selected) {
      setSaveError("이미 연결되었거나 결의 대상에서 제외된 출금입니다. 목록을 다시 확인해 주세요.");
      withdrawals.refresh();
      return;
    }
    setQuickConversionSourceId(null);
    setBatchImportResult(null);
    setBatchImportFileName("");
    setBatchImportError("");
    setEvidenceUploadError("");
    setVendorRegistrationNotice("");
    setEditingResolutionId(null);
    expenseDetailSelectionRef.current = "AUTO";
    const nextNo = getNextResolutionNoForLoadedPage(resolutions, initialNextResolutionNo ?? options.nextResolutionNo);
    setFormState(selected ? createBankTransactionDraftFormState(selected, nextNo, currentUserName) : createFormState(nextNo, undefined, currentUserName));
    setIsCreateModalOpen(true);
  }

  async function openExcelImportModal() {
    if (isEditingInWorkspace) return;
    const options = await ensureFormOptions();
    if (!options) return;
    setQuickConversionSourceId(null);
    setEditingResolutionId(null);
    expenseDetailSelectionRef.current = "AUTO";
    setBatchImportResult(null);
    setBatchImportFileName("");
    setBatchImportError("");
    setEvidenceUploadError("");
    setFormState({
      ...createFormState(getNextResolutionNoForLoadedPage(resolutions, initialNextResolutionNo ?? options.nextResolutionNo), undefined, currentUserName),
      inputMethod: "EXCEL",
      resolutionMode: "PROJECT_BULK",
      resolutionType: "BATCH",
    });
    setIsCreateModalOpen(true);
  }

  function closeResolutionForm() {
    if (savingResolution.current) return;
    setIsCreateModalOpen(false);
    setEditingResolutionId(null);
    setEditingBudgetLink(false);
    setQuickConversionSourceId(null);
    setSaveError("");
    if (isEditingInWorkspace) {
      const url = new URL(window.location.href);
      if (url.searchParams.get("mode") === "edit" && url.searchParams.get("resolutionId") === editingResolutionId) {
        url.searchParams.delete("mode");
        window.history.replaceState(null, "", url);
      }
      requestAnimationFrame(() => {
        document.getElementById("expense-resolution-edit-action")?.focus({ preventScroll: true });
      });
    }
  }

  function canEditResolution(resolution: ManagedExpenseResolution) {
    return !isLegacySmallExpenseResolution(resolution) && (viewer
      ? canEditExpense(resolution, viewer)
      : resolution.author === currentUserName && ["작성중", "승인대기", "반려"].includes(resolution.approvalStatus));
  }

  async function openEditWorkspace(resolution: ManagedExpenseResolution, budgetLink = false) {
    if (!canEditResolution(resolution)) {
      setSaveError("작성중·승인대기·반려 문서는 연결된 작성자, 지출결의 수정 담당자 또는 관리자만 수정할 수 있습니다.");
      setSelectedDetailId(resolution.id);
      return;
    }
    const request = cancelPendingDetail();
    setSaveError("");
    setPrintWarning(null);
    if (!(await ensureFormOptions(undefined, linkedBankIds(resolution))) || request !== currentRequest()) return;
    setQuickConversionSourceId(null);
    setBatchImportResult(null);
    setBatchImportFileName("");
    setBatchImportError("");
    setEvidenceUploadError("");
    setVendorRegistrationNotice("");
    setSelectedDetailId(resolution.id);
    setEditingResolutionId(resolution.id);
    setEditingBudgetLink(budgetLink);
    expenseDetailSelectionRef.current = "MANUAL";
    setFormState(createEditFormState(resolution));
  }

  function editPrintWarningResolution() {
    if (!printWarning) return;
    const resolution = resolutions.find((item) => item.id === printWarning.resolutionId);
    if (resolution) void openEditWorkspace(resolution);
  }

  function closeDetailModal() {
    cancelPendingDetail();
    const selectedId = selectedDetailId;
    retainDetail(null);
    setSelectedDetailId(null);
    setActionSuccess(undefined);
    setSaveError("");
    requestAnimationFrame(() => {
      document.getElementById(`expense-row-${selectedId}`)?.focus({ preventScroll: true });
    });
  }

  async function openDetailEvidence(storagePath: string) {
    if (!createEvidenceDownloadUrl) return;
    setSaveError("");
    try {
      const url = await createEvidenceDownloadUrl(storagePath);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "증빙 원본을 열지 못했습니다.");
    }
  }

  async function exportVisibleExpenseResolutions() {
    try {
      const { buildExpenseResolutionExportCsv } = await import("./expense-resolution-export");
      downloadTextFile({
        content: buildExpenseResolutionExportCsv(visibleResolutions),
        fileName: `지출결의서_${getCurrentDateIso()}.csv`,
        mimeType: "text/csv;charset=utf-8",
      });
    } catch {
      setSaveError("결의서 내보내기에 실패했습니다. 다시 시도해 주세요.");
    }
  }

  function updateFormValue<K extends keyof ResolutionFormState>(key: K, value: ResolutionFormState[K]) {
    if (key === "expenseDetailId") expenseDetailSelectionRef.current = value ? "MANUAL" : "AUTO";
    if (key === "budgetItem") expenseDetailSelectionRef.current = "MANUAL";
    setFormState((current) => {
      const normalizedValue = key === "vendorName" && typeof value === "string" ? normalizeVendorName(value) : value;
      const nextState = { ...current, [key]: normalizedValue } as ResolutionFormState;
      if (key === "expenseKind" && value === "BANK_POST_APPROVAL") {
        return {
          ...nextState,
          expenseTiming: "REIMBURSEMENT",
          expenseBurdenType: "ORGANIZATION_PAID",
          executionMethod: "AUTHORIZATION_ONLY",
          paymentFlowType: "사후정산",
          quickEntryMode: "NONE",
          cardTransactionId: "",
          cardLastFour: "",
          cardVerificationSource: undefined,
        };
      }
      if (key === "expenseKind" && current.expenseKind === "BANK_POST_APPROVAL") {
        return {
          ...nextState,
          bankTransactionId: "",
          bankTransactions: [],
          expenseTiming: value === "PERSONAL_REIMBURSEMENT" ? "REIMBURSEMENT" : "ADVANCE",
          expenseBurdenType: "EMPLOYEE_PREPAID",
          executionMethod: "VENDOR_DIRECT",
          paymentFlowType: value === "PERSONAL_REIMBURSEMENT" ? "사후정산" : "사전결의",
        };
      }
      if (key === "createdAt" && typeof value === "string" && (!current.plannedPaymentDate || current.plannedPaymentDate === current.createdAt)) {
        nextState.plannedPaymentDate = value;
      }

      if (key === "paymentTargetId" && typeof value === "string") {
        return applyPaymentTarget(nextState, value);
      }

      if (key === "quickEntryMode" && value === "BUDGET_DIRECT") {
        const category = current.quickExpenseCategory || "택시";
        const subject = current.subject.trim() || `${currentDateLabel(current.actualExpenseDate)} 업무용 ${category}비`;
        return {
          ...nextState,
          accountAllocations: current.accountAllocations.map((allocation, index) => index === 0 ? { ...allocation, accountTitle: category === "택시" || category === "주차" || category === "통행료" ? "여비교통비" : allocation.accountTitle, budgetItem: category === "택시" || category === "주차" || category === "통행료" ? "운영비 > 여비교통비" : allocation.budgetItem } : allocation),
          approvalSkipReason: "승인 예산 내 일상 지출",
          accountHolder: "",
          cardReconciliationStatus: current.cardTransactionId || isBankVerifiedCorporateCard(current) ? "MATCHED" : "PENDING",
          creationSource: "DIRECT",
          evidenceKind: "CARD_RECEIPT",
          evidenceStatus: "QUALIFIED",
          expenseBurdenType: "CORPORATE_CARD",
          expenseTiming: "REIMBURSEMENT",
          executionMethod: "CORPORATE_CARD",
          inputMethod: "MANUAL",
          missingEvidenceReason: "",
          operationExpenseDetail: category === "택시" || category === "주차" || category === "통행료" ? "여비교통비" : current.operationExpenseDetail,
          paymentAccountNo: "",
          paymentBank: "",
          paymentFlowType: "사후정산",
          paymentTargetId: "manual",
          reason: current.reason.trim() || `업무 목적 ${category} 비용 · 공용 법인카드 결제`,
          subject,
          vendorName: current.vendorName.trim() || "법인카드 사용처 미확인",
        };
      }

      if (key === "quickPaymentMethod" && typeof value === "string") {
        const keepsBankVerifiedCard = value === "CORPORATE_CARD" && current.cardSettlementMode === "BANK_DIRECT";
        const common = {
          ...nextState,
          approvalSkipReason: value === "AUTO_DEBIT" ? "정기·반복 지출" : "승인 예산 내 일상 지출",
          bankTransactionId: value === "BANK_TRANSFER" || value === "AUTO_DEBIT" ? current.bankTransactionId : "",
          bankTransactions: keepsBankVerifiedCard ? current.bankTransactions : [],
          cardReconciliationStatus: value === "CORPORATE_CARD" ? (current.cardTransactionId || keepsBankVerifiedCard && current.bankTransactions.length ? "MATCHED" as const : "PENDING" as const) : "PENDING" as const,
          cardTransactionId: value === "CORPORATE_CARD" ? current.cardTransactionId : "",
          cardVerificationSource: value === "CORPORATE_CARD"
            ? current.cardTransactionId ? "CARD_TRANSACTION" as const : keepsBankVerifiedCard && current.bankTransactions.length ? "BANK_TRANSACTION" as const : undefined
            : undefined,
          creationSource: "DIRECT" as const,
          expenseTiming: "REIMBURSEMENT" as const,
          inputMethod: "MANUAL" as const,
          paymentFlowType: "사후정산" as const,
          quickEntryMode: "BUDGET_DIRECT" as const,
        };
        if (value === "CORPORATE_CARD") return { ...common, evidenceKind: "CARD_RECEIPT", evidenceStatus: "QUALIFIED", executionMethod: "CORPORATE_CARD", expenseBurdenType: "CORPORATE_CARD", expenseKind: "GENERAL" };
        if (value === "BANK_TRANSFER" || value === "AUTO_DEBIT") return { ...common, evidenceKind: "BANK_TRANSFER", evidenceStatus: "GENERAL", executionMethod: "AUTHORIZATION_ONLY", expenseBurdenType: "ORGANIZATION_PAID", expenseKind: "BANK_POST_APPROVAL", reason: current.reason.trim() || (value === "AUTO_DEBIT" ? "승인 예산 내 정기 자동이체 지출" : "승인 예산 내 계좌이체 지출") };
        if (value === "PERSONAL_PREPAID") return { ...common, evidenceKind: "SIMPLE_RECEIPT", evidenceStatus: "GENERAL", executionMethod: "EMPLOYEE_ADVANCE", expenseBurdenType: "EMPLOYEE_PREPAID", expenseKind: "PERSONAL_REIMBURSEMENT", reason: current.reason.trim() || "승인 예산 내 개인 선결제 비용 정산" };
        return { ...common, evidenceKind: "CASH_RECEIPT", evidenceStatus: "QUALIFIED", executionMethod: "AUTHORIZATION_ONLY", expenseBurdenType: "CASH", expenseKind: "GENERAL", reason: current.reason.trim() || "승인 예산 내 현금 지출" };
      }

      if (key === "cardSettlementMode" && typeof value === "string") {
        if (value === "BANK_DIRECT") {
          return {
            ...nextState,
            bankTransactionId: "",
            cardTransactionId: "",
            cardLastFour: current.cardLastFour,
            cardReconciliationStatus: current.bankTransactions.length ? "MATCHED" : "PENDING",
            cardSettlementMode: "BANK_DIRECT",
            cardVerificationSource: current.bankTransactions.length ? "BANK_TRANSACTION" : undefined,
            evidenceKind: "BANK_TRANSFER",
            evidenceStatus: current.evidenceFiles.length ? current.evidenceStatus : "ALTERNATIVE",
            missingEvidenceReason: current.evidenceFiles.length ? current.missingEvidenceReason : "법인 체크카드 통장 건별출금 내역으로 결제 확인",
          };
        }
        return {
          ...nextState,
          bankTransactionId: "",
          bankTransactions: [],
          cardReconciliationStatus: current.cardTransactionId ? "MATCHED" : "PENDING",
          cardSettlementMode: "CARD_BILLING",
          cardVerificationSource: current.cardTransactionId ? "CARD_TRANSACTION" : undefined,
          evidenceKind: current.cardTransactionId ? current.evidenceKind : "CARD_RECEIPT",
          evidenceStatus: current.cardTransactionId ? current.evidenceStatus : "QUALIFIED",
        };
      }

      if (key === "bankTransactions" && Array.isArray(value)) {
        const bankTransactions = value as ResolutionFormState["bankTransactions"];
        const hasBankLinks = bankTransactions.length > 0;
        return {
          ...nextState,
          bankTransactionId: "",
          bankTransactions,
          cardReconciliationStatus: hasBankLinks ? "MATCHED" : "PENDING",
          cardSettlementMode: "BANK_DIRECT",
          cardVerificationSource: hasBankLinks ? "BANK_TRANSACTION" : undefined,
        };
      }

      if (key === "cardTransactionId" && typeof value === "string") {
        const transaction = formOptions.cardTransactions.find((candidate) => candidate.id === value);
        if (!transaction) return { ...nextState, cardLastFour: "", cardReconciliationStatus: "PENDING", cardVerificationSource: undefined };
        const expenseDate = transaction.approvedAt.slice(0, 10);
        const category = isTaxiCardTransaction(transaction) ? "택시" : current.quickExpenseCategory;
        const isTransport = category === "택시" || category === "주차" || category === "통행료";
        const amount = String(transaction.amount);
        return {
          ...nextState,
          accountAllocations: [createAccountAllocation({ accountTitle: isTransport ? "여비교통비" : "운영비", amount, budgetItem: isTransport ? "운영비 > 여비교통비" : "", description: `${transaction.merchantName} 법인카드 사용` })],
          accountingDate: expenseDate,
          actualExpenseDate: expenseDate,
          actualUsedAmount: amount,
          cardTransactionId: transaction.id,
          cardLastFour: transaction.cardLastFour,
          cardReconciliationStatus: "MATCHED",
          cardSettlementMode: "CARD_BILLING",
          cardVerificationSource: "CARD_TRANSACTION",
          evidenceKind: "OTHER_ALTERNATIVE",
          evidenceStatus: "ALTERNATIVE",
          expenseBurdenType: "CORPORATE_CARD",
          expenseTiming: "REIMBURSEMENT",
          missingEvidenceReason: `공용 법인카드 승인내역으로 대체${transaction.approvalNo ? ` · 승인번호 ${transaction.approvalNo}` : ""}`,
          operationExpenseDetail: isTransport ? "여비교통비" : current.operationExpenseDetail,
          plannedPaymentDate: expenseDate,
          quickEntryMode: "BUDGET_DIRECT",
          quickPaymentMethod: "CORPORATE_CARD",
          quickExpenseCategory: category,
          reason: current.reason.trim() || `업무 목적 ${category} 비용 · ${transaction.cardName} 승인내역`,
          singleItems: [createSingleExpenseItem({ itemName: `${transaction.merchantName} ${category}비`, vatMode: "UNKNOWN", taxCategory: "PENDING", unitPrice: amount })],
          subject: `${currentDateLabel(expenseDate)} 업무용 ${category}비`,
          vendorName: transaction.merchantName || "법인카드 사용처 미확인",
        };
      }

      if (key === "quickExpenseCategory" && typeof value === "string" && current.quickEntryMode === "BUDGET_DIRECT" && current.quickPaymentMethod === "CORPORATE_CARD") {
        const isTransport = value === "택시" || value === "주차" || value === "통행료";
        return {
          ...nextState,
          accountAllocations: current.accountAllocations.map((allocation, index) => index === 0 && isTransport ? { ...allocation, accountTitle: "여비교통비", budgetItem: "운영비 > 여비교통비" } : allocation),
          operationExpenseDetail: isTransport ? "여비교통비" : current.operationExpenseDetail,
          reason: `업무 목적 ${value} 비용 · 공용 법인카드 결제`,
          subject: `${currentDateLabel(current.actualExpenseDate)} 업무용 ${value}비`,
        };
      }

      if (["accountHolder", "paymentAccountNo", "paymentBank"].includes(key)) {
        nextState.paymentTargetId = "manual";
      }

      if (key === "evidenceType" && typeof value === "string") {
        nextState.evidenceFiles = current.evidenceFiles.map((file) => ({
          ...file,
          evidenceType: value,
          ocrStatus: file.ocrData.normalizedEvidenceType ? "CONFIRMED" : file.ocrStatus,
        }));
      }

      if (key === "resolutionMode") {
        nextState.resolutionType = value === "PROJECT_BULK" ? "BATCH" : "SINGLE";
        if (value === "SINGLE" && nextState.inputMethod === "EXCEL") nextState.inputMethod = "MANUAL";
      }

      if (key === "expenseTiming") {
        nextState.paymentFlowType = value === "ADVANCE" ? "사전결의" : value === "REIMBURSEMENT" ? "사후정산" : "선지급";
      }

      if (key === "originalResolutionId" && typeof value === "string") {
        const original = resolutions.find((resolution) => resolution.id === value);
        const facts = getEmployeeAdvanceSourceFacts(original);
        nextState.advancePaidAt = facts.advancePaidAt;
        nextState.advancePaidAmount = facts.advancePaidAmount;
        if (original) {
          nextState.projectName = original.projectName;
        }
      }

      if (key === "projectName" && typeof value === "string" && (!current.subject.trim() || current.subject === current.projectName)) {
        nextState.subject = value;
      }

      if (key === "inputMethod" && value === "EVIDENCE_OCR" && current.resolutionType === "BATCH" && !current.evidenceFiles.length) {
        nextState.batchItems = [];
      }

      if (key === "budgetItem" && typeof value === "string") {
        if (current.accountAllocations.length === 1) {
          nextState.accountAllocations = current.accountAllocations.map((allocation) => ({
            ...allocation,
            accountTitle: formOptions.expenseDetails.find(d => d.id === current.expenseDetailId && d.budgetItem === value)?.accountTitle
              ?? (value.split(" > ")[0] || allocation.accountTitle),
            budgetItem: value,
          }));
        }
        nextState.budgetRecommendation = null;
        if (value !== current.budgetItem) {
          return { ...nextState, ...getExpenseDetailForBudgetSelection(value, current.expenseDetailId, formOptions.expenseDetails) };
        }
      }

      if (key === "resolutionMode") {
        if (nextState.resolutionType === "BATCH" && nextState.inputMethod === "EVIDENCE_OCR" && !nextState.evidenceFiles.length) {
          return { ...nextState, batchItems: [] };
        }
        return nextState;
      }
      return nextState;
    });
  }

  function updateBatchItem(itemNo: number, key: keyof BatchExpenseItem, value: string) {
    setFormState((current) => ({
      ...current,
      batchItems: reindexBatchItems(
        current.batchItems.map((item) => {
          if (item.itemNo !== itemNo) return item;
          const profile = key === "budgetItem" ? resolveBudgetProfile(value, current.budgetPeriod, initialBudgetProfiles) : undefined;
          const annual = profile && projectAnnualExpenseBudget(profile, 0);
          return calculateBatchExpenseItem({
                ...item,
                [key]: value,
                allocatedBudget: annual && profile ? profile.currentAnnualBudgetAmount : profile?.monthlyBudgetAmount ?? item.allocatedBudget,
                executedAmount: annual && profile ? profile.currentAnnualBudgetAmount - annual.remaining
                  : profile ? profile.usedAmount + (profile.reservedAmount ?? (profile.pendingApprovalAmount + profile.paymentWaitingAmount)) : item.executedAmount,
              });
        }),
      ),
    }));
  }

  function addBatchItem() {
    setFormState((current) => ({
      ...current,
      batchItems: reindexBatchItems([...current.batchItems, createBatchExpenseItem(current.batchItems.length + 1)]),
    }));
  }

  function updateSingleItem(id: string, key: keyof SingleExpenseItem, value: string) {
    setFormState((current) => {
      const items = current.singleItems.map((item) => {
        if (item.id !== id) return item;
        if (key === "vatMode") return calculateSingleExpenseItem(changeTaxMode(item, value as VatMode));
        const updated = { ...item, [key]: key === "vatAmount" ? toNumber(value) : value } as SingleExpenseItem;
        if (key === "taxCategory" && value === "NO_VAT" && item.vatMode) return calculateSingleExpenseItem(changeTaxMode(item, "EXEMPT"));
        return calculateSingleExpenseItem(updated, key === "quantity" || key === "unitPrice" || key === "taxCategory");
      });
      const summary = summarizeSingleExpenseItems(items);
      return {
        ...current,
        accountAllocations: current.accountAllocations.length === 1
          ? current.accountAllocations.map((allocation) => ({ ...allocation, amount: String(summary.totalAmount) }))
          : current.accountAllocations,
        singleItems: summary.items,
        supplyAmount: String(summary.supplyAmount),
        vat: String(summary.vatAmount),
      };
    });
  }

  function addSingleItem() {
    setFormState((current) => ({ ...current, singleItems: [...current.singleItems, createSingleExpenseItem()] }));
  }

  function deleteSingleItem(id: string) {
    setFormState((current) => {
      const items = current.singleItems.length > 1 ? current.singleItems.filter((item) => item.id !== id) : current.singleItems;
      const summary = summarizeSingleExpenseItems(items);
      return {
        ...current,
        accountAllocations: current.accountAllocations.length === 1
          ? current.accountAllocations.map((allocation) => ({ ...allocation, amount: String(summary.totalAmount) }))
          : current.accountAllocations,
        singleItems: summary.items,
        supplyAmount: String(summary.supplyAmount),
        vat: String(summary.vatAmount),
      };
    });
  }

  function updateAccountAllocation(id: string, key: keyof AccountAllocation, value: string) {
    if (key === "accountTitle" || key === "budgetItem") expenseDetailSelectionRef.current = "MANUAL";
    setFormState((current) => {
      const targetIndex = current.accountAllocations.findIndex((allocation) => allocation.id === id);
      const accountAllocations = current.accountAllocations.map((allocation) => {
        if (allocation.id !== id) return allocation;
        if (key === "accountTitle") {
          const keepsBudgetItem = allocation.budgetItem === value || allocation.budgetItem.startsWith(`${value} >`);
          return { ...allocation, accountTitle: value, budgetItem: keepsBudgetItem ? allocation.budgetItem : "" };
        }
        return { ...allocation, [key]: value };
      });
      const primaryAllocation = accountAllocations[0];
      const budgetItem = targetIndex === 0 && (key === "budgetItem" || key === "accountTitle") ? primaryAllocation.budgetItem : current.budgetItem;
      return {
        ...current,
        ...(budgetItem !== current.budgetItem ? getExpenseDetailForBudgetSelection(budgetItem, current.expenseDetailId, formOptions.expenseDetails) : {}),
        accountAllocations,
        budgetItem,
        budgetRecommendation: key === "budgetItem" || key === "accountTitle" ? null : current.budgetRecommendation,
      };
    });
  }

  function addAccountAllocation() {
    setFormState((current) => ({
      ...current,
      accountAllocations: [...current.accountAllocations, createAccountAllocation({ amount: "0" })],
    }));
  }

  function deleteAccountAllocation(id: string) {
    setFormState((current) => {
      if (current.accountAllocations.length <= 1) return current;
      const accountAllocations = current.accountAllocations.filter((allocation) => allocation.id !== id);
      if (current.accountAllocations[0]?.id !== id) return { ...current, accountAllocations };
      const budgetItem = accountAllocations[0].budgetItem;
      return {
        ...current,
        ...getExpenseDetailForBudgetSelection(budgetItem, current.expenseDetailId, formOptions.expenseDetails),
        accountAllocations,
        budgetItem,
        budgetRecommendation: null,
      };
    });
  }

  function deleteBatchItem(itemNo: number) {
    setFormState((current) => ({
      ...current,
      batchItems: reindexBatchItems(current.batchItems.filter((item) => item.itemNo !== itemNo)),
    }));
  }

  function copyBatchItem(itemNo: number) {
    setFormState((current) => {
      const target = current.batchItems.find((item) => item.itemNo === itemNo);
      if (!target) {
        return current;
      }

      return {
        ...current,
        batchItems: reindexBatchItems([
          ...current.batchItems,
          {
            ...target,
            evidenceFileName: "",
            id: `batch-item-copy-${Date.now()}`,
            itemTitle: `${target.itemTitle} 복사`,
          },
        ]),
      };
    });
  }

  async function attachBatchEvidence(itemNo: number, file: File) {
    const item = formState.batchItems.find((entry) => entry.itemNo === itemNo);
    if (!item) return;
    setIsEvidenceUploading(true);
    setEvidenceUploadError("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("resolutionNo", formState.resolutionNo);
      formData.set("evidenceType", item.evidenceType || formState.evidenceType);
      const uploaded = { ...unwrapEvidenceUploadResult(await uploadEvidenceRequest(formData)), itemId: item.id };
      setFormState((current) => ({
        ...current,
        batchItems: current.batchItems.map((entry) => entry.itemNo === itemNo ? {
          ...entry,
          evidenceFileName: uploaded.fileName,
          evidenceId: uploaded.id,
          evidenceKind: mapEvidenceTypeToComplianceKind(uploaded.evidenceType),
          evidenceStatus: "GENERAL",
        } : entry),
        evidenceFiles: [...current.evidenceFiles, uploaded],
      }));
    } catch (error) {
      setEvidenceUploadError(getEvidenceUploadErrorMessage(error));
    } finally {
      setIsEvidenceUploading(false);
    }
  }

  function reviewBatchBudget(itemNo: number) {
    setFormState((current) => ({
      ...current,
      batchItems: reindexBatchItems(current.batchItems.map((item) => (item.itemNo === itemNo ? calculateBatchExpenseItem(item) : item))),
    }));
  }

  async function downloadBatchImportTemplate() {
    try {
      const { buildExpenseResolutionImportTemplateCsv } = await import("./expense-resolution-import");
      downloadTextFile({
        content: buildExpenseResolutionImportTemplateCsv(),
        fileName: "프로젝트_일괄_지출결의_입력템플릿.csv",
        mimeType: "text/csv;charset=utf-8",
      });
    } catch {
      setBatchImportError("템플릿을 불러오지 못했습니다. 다시 시도해 주세요.");
    }
  }

  async function importBatchExpenseFile(file: File) {
    setBatchImportFileName(file.name);
    setBatchImportError("");
    try {
      const [{ readExpenseResolutionImportFile }, { parseExpenseResolutionImportRows }] = await Promise.all([
        import("./expense-resolution-file"), import("./expense-resolution-import"),
      ]);
      const result = parseExpenseResolutionImportRows(await readExpenseResolutionImportFile(file));
      setBatchImportResult(result);
      if (result.importedRows.length) {
        setFormState((current) => ({
          ...current,
          batchItems: result.importedRows.map((row, index) =>
            createBatchExpenseItem(index + 1, {
              accountTitle: row.accountTitle,
              allocatedBudget: row.allocatedBudget,
              budgetItem: row.budgetItem,
              evidenceType: row.evidenceType,
              executedAmount: row.executedAmount,
              expenseDate: row.expenseDate,
              expenseType: expenseResolutionTypeOptions.includes(row.expenseType as ExpenseResolutionType)
                ? (row.expenseType as ExpenseResolutionType)
                : "운영비",
              itemTitle: row.itemTitle,
              memo: row.memo,
              overBudgetReason: row.overBudgetReason,
              paymentMethod: row.paymentMethod as PaymentMethod,
              supplyAmount: String(row.supplyAmount),
              vatAmount: String(row.vatAmount),
              vendorName: row.vendorName,
            }),
          ),
        }));
      }
    } catch {
      setBatchImportResult(null);
      setBatchImportError("파일을 읽지 못했습니다. 첫 번째 시트와 템플릿 헤더를 확인해 주세요.");
    }
  }

  async function uploadEvidenceFiles(files: File[]) {
    setEvidenceUploadError("");
    const remainingSlots = Math.max(0, 10 - formState.evidenceFiles.length);
    if (files.length > remainingSlots) {
      setEvidenceUploadError(`증빙은 최대 10개까지 등록할 수 있습니다. 현재 ${formState.evidenceFiles.length}개가 등록되어 있습니다.`);
      return 0;
    }
    setIsEvidenceUploading(true);
    let uploadedCount = 0;
    let cursor = 0;
    const errors: string[] = [];
    try {
      async function worker() {
        while (cursor < files.length) {
          const file = files[cursor++];
          try {
            const formData = new FormData();
            formData.set("file", file);
            formData.set("resolutionNo", formState.resolutionNo);
            formData.set("evidenceType", formState.evidenceType);
            const attachment = unwrapEvidenceUploadResult(await uploadEvidenceRequest(formData));
            uploadedCount += 1;
            setFormState((current) => {
              const withAttachment = { ...current, evidenceFiles: [...current.evidenceFiles, attachment], evidenceType: attachment.evidenceType as EvidenceType };
              return current.inputMethod === "EVIDENCE_OCR" && !attachment.ocrJobId && hasExtractedEvidenceData(attachment.ocrData)
                ? applyEvidenceOcrToFormState(withAttachment, attachment.id)
                : withAttachment;
            });
          } catch (error) {
            errors.push(`${file.name}: ${getEvidenceUploadErrorMessage(error)}`);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, files.length) }, () => worker()));
      if (errors.length) setEvidenceUploadError(`${uploadedCount}개 업로드 완료, ${errors.length}개 실패 · ${errors.join(" / ")}`);
      return uploadedCount;
    } finally {
      setIsEvidenceUploading(false);
    }
  }

  async function removeEvidenceFile(id: string) {
    const attachment = formState.evidenceFiles.find((file) => file.id === id);
    if (!attachment) return;
    setEvidenceUploadError("");
    try {
      if (deleteEvidence) await deleteEvidence(attachment.storagePath);
      setFormState((current) => {
        const evidenceFiles = current.evidenceFiles.filter((file) => file.id !== id);
        const settlement = calculateBatchEvidenceSettlement({ advancePaidAmount: toNumber(current.advancePaidAmount), evidenceFiles });
        return {
          ...current,
          actualUsedAmount: current.resolutionType === "BATCH" && current.expenseTiming === "SETTLEMENT" ? String(settlement.confirmedReceiptTotal) : current.actualUsedAmount,
          batchItems: current.batchItems.filter((item) => item.evidenceId !== id),
          evidenceFiles,
          settlementDifferenceAction: settlement.action === "REFUND_REQUIRED" ? "환급필요" : settlement.action === "ADDITIONAL_PAYMENT" ? "추가지급" : "차액없음",
        };
      });
    } catch (error) {
      setEvidenceUploadError(error instanceof Error ? error.message : "증빙파일을 삭제하지 못했습니다.");
    }
  }

  async function applyEvidenceOcr(id: string) {
    const evidence = formState.evidenceFiles.find((file) => file.id === id);
    setFormState((current) => applyEvidenceOcrToFormState(current, id));
    if (evidence) await registerOcrBusinessPartner(evidence);
  }

  async function registerOcrBusinessPartner(evidence: ExpenseEvidenceAttachment) {
    const ocr = evidence.ocrData;
    if (!ensureBusinessPartnerFromOcr || !ocr.issuer || !ocr.issuerBusinessNumber) {
      if (ocr.issuer && !ocr.issuerBusinessNumber) setVendorRegistrationNotice("사업자등록번호를 확인하면 거래처를 자동등록할 수 있습니다.");
      return;
    }
    try {
      const result = await ensureBusinessPartnerFromOcr({
        address: ocr.issuerAddress,
        businessCategory: ocr.issuerBusinessType,
        businessItem: ocr.issuerBusinessCategory,
        evidenceId: evidence.id,
        firstTransactionDate: ocr.documentDate,
        name: ocr.issuer,
        phone: ocr.issuerContact,
        registrationNo: ocr.issuerBusinessNumber,
        representative: ocr.issuerRepresentative,
        resolutionNo: formState.resolutionNo,
      });
      setFormState((current) => ({ ...current, vendorId: result.partner.id }));
      setVendorRegistrationNotice(result.status === "CREATED"
        ? `신규 거래처 '${result.partner.name}'을 기준정보에 자동등록했습니다.`
        : `등록된 거래처 '${result.partner.name}'을 연결했습니다.`);
    } catch (error) {
      setVendorRegistrationNotice(error instanceof Error ? error.message : "거래처 자동등록에 실패했습니다.");
    }
  }
  const registerCompletedOcrPartner = useEffectEvent(registerOcrBusinessPartner);

  async function retryEvidenceFile(id: string) {
    const attachment = formState.evidenceFiles.find((file) => file.id === id);
    if (!attachment?.ocrJobId || !retryEvidenceOcrJob) return;
    setEvidenceUploadError("");
    try {
      await retryEvidenceOcrJob(attachment.ocrJobId);
      setEvidenceOcrProgress((current) => {
        const next = { ...current };
        delete next[attachment.ocrJobId!];
        return next;
      });
      setFormState((current) => ({
        ...current,
        evidenceFiles: current.evidenceFiles.map((file) => file.id === id ? { ...file, ocrData: {}, ocrStatus: "REVIEW_REQUIRED" as const } : file),
      }));
    } catch (error) {
      setEvidenceUploadError(error instanceof Error ? error.message : "OCR 재분석을 시작하지 못했습니다.");
    }
  }

  function applyEvidenceOcrToFormState(current: ResolutionFormState, id: string): ResolutionFormState {
    const evidence = current.evidenceFiles.find((file) => file.id === id);
    if (!evidence) return current;
    const ocr = normalizeEvidenceVendorFields(evidence.ocrData);
    const detectedEvidenceType = ocr.normalizedEvidenceType ?? evidence.evidenceType ?? current.evidenceType;
    const evidenceKind = current.evidenceKind === "NONE" ? mapEvidenceTypeToComplianceKind(detectedEvidenceType) : current.evidenceKind;
    const evidenceStatus = current.evidenceStatus === "NONE" ? getDefaultEvidenceStatus(evidenceKind) : current.evidenceStatus;
    const ocrItemNames = ocr.items?.map((item) => item.itemName).filter(Boolean) ?? [];
    const budgetRecommendation = recommendExpenseBudget({
      itemName: ocrItemNames.join(" ") || ocr.itemName,
      reason: current.reason,
      vendorBusinessCategory: ocr.issuerBusinessCategory,
      vendorBusinessType: ocr.issuerBusinessType,
      vendorName: ocr.issuer,
    });
    const expenseDetailRecommendation = recommendOperatingExpenseDetail(formOptions.expenseDetails, {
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
      budgetItem: expenseDetailSelectionRef.current === "AUTO" ? expenseDetailRecommendation?.detail.budgetItem ?? budgetRecommendation?.budgetItem ?? current.budgetItem : current.budgetItem,
      budgetRecommendation: expenseDetailSelectionRef.current === "AUTO" ? expenseDetailRecommendation?.recommendation ?? budgetRecommendation : current.budgetRecommendation,
      budgetPeriod: ocr.documentDate?.slice(0, 7) ?? current.budgetPeriod,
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
      expenseDetailId: expenseDetailSelectionRef.current === "AUTO" ? expenseDetailRecommendation?.detail.id ?? current.expenseDetailId : current.expenseDetailId,
      operationExpenseDetail: expenseDetailSelectionRef.current === "AUTO" ? expenseDetailRecommendation?.detail.name ?? current.operationExpenseDetail : current.operationExpenseDetail,
      accountAllocations: expenseDetailSelectionRef.current === "AUTO" && budgetRecommendation && current.accountAllocations.length === 1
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

    const linkedTotal = current.bankTransactions.reduce((sum,entry)=>sum+entry.amount,0)
      || formBankTransactionCandidates.find(bank=>bank.id===current.bankTransactionId)?.withdrawalAmount;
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
    const allocations = allocationGroups.size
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

  useEffect(() => {
    if (!isFormOpen || !getEvidenceOcrJob || !pendingEvidenceJobIds) return;
    const fetchOcrJob = getEvidenceOcrJob;
    let cancelled = false;
    const jobIds = pendingEvidenceJobIds.split(",");
    async function pollJobs() {
      await Promise.all(jobIds.map(async (id) => {
        try {
          const progress = await fetchOcrJob(id);
          if (cancelled) return;
          setEvidenceOcrProgress((current) => ({ ...current, [id]: progress }));
          if (progress.status === "COMPLETED") {
            setFormState((current) => {
              const hasResult = hasExtractedEvidenceData(progress.resultData);
              const classifiedType = evidenceTypeOptions.includes(progress.resultData.normalizedEvidenceType as EvidenceType)
                ? progress.resultData.normalizedEvidenceType as EvidenceType
                : current.evidenceType;
              const transactionEvidenceType = transactionEvidenceTypeOptions.includes(classifiedType)
                ? classifiedType
                : current.evidenceType;
              const updated = {
                ...current,
                evidenceType: transactionEvidenceType,
                evidenceFiles: current.evidenceFiles.map((file) => file.ocrJobId === id ? {
                  ...file,
                  evidenceType: classifiedType,
                  ocrData: progress.resultData,
                  ocrStatus: hasResult ? "EXTRACTED" as const : "FAILED" as const,
                } : file),
              };
              return hasResult && current.inputMethod === "EVIDENCE_OCR"
                ? applyEvidenceOcrToFormState(updated, id)
                : updated;
            });
            const completedEvidence = formState.evidenceFiles.find((file) => file.ocrJobId === id);
            if (completedEvidence && hasExtractedEvidenceData(progress.resultData)) {
              void registerCompletedOcrPartner({ ...completedEvidence, ocrData: progress.resultData });
            }
          } else if (progress.status === "FAILED") {
            setFormState((current) => ({
              ...current,
              evidenceFiles: current.evidenceFiles.map((file) => file.ocrJobId === id ? { ...file, ocrStatus: "FAILED" as const } : file),
            }));
          }
        } catch (error) {
          if (!cancelled) setEvidenceUploadError(error instanceof Error ? error.message : "OCR 진행 상태를 확인하지 못했습니다.");
        }
      }));
    }
    void pollJobs();
    const timer = window.setInterval(() => void pollJobs(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  // applyEvidenceOcrToFormState reads the current automatic/manual selection ref and must not restart OCR polling on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formState.evidenceFiles, getEvidenceOcrJob, isFormOpen, pendingEvidenceJobIds]);

  async function openEvidenceOriginal(storagePath: string) {
    if (!createEvidenceDownloadUrl) {
      setEvidenceUploadError("증빙 원본 열기 기능이 연결되지 않았습니다.");
      return;
    }
    try {
      const url = await createEvidenceDownloadUrl(storagePath);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setEvidenceUploadError(error instanceof Error ? error.message : "증빙 원본을 열지 못했습니다.");
    }
  }

  function updatePaymentForm<K extends keyof PaymentFormState>(key: K, value: PaymentFormState[K]) {
    setPaymentForm((current) => ({ ...current, [key]: value }));
  }

  function openPaymentModal(resolution: ManagedExpenseResolution) {
    setPaymentTargetId(resolution.id);
    setPaymentForm({
      actualPaidAmount: String(resolution.totalPaymentAmount),
      accountHolder: resolution.accountHolder,
      batchPaymentMode: resolution.batchPaymentMode,
      paidAt: getCurrentDateIso(),
      paymentBank: resolution.paymentBank,
      paymentAccountNo: resolution.paymentAccountNo,
      paymentMemo: "",
      paymentMethod: "계좌이체",
    });
  }

  function buildResolutionForSave(
    mode: "draft" | "approval-request", formState: ResolutionFormState, formOptions: ExpenseResolutionFormOptions,
    source?: BankTransactionResolutionCandidate,
  ) {
    const editingResolution = source ? undefined : formEditingResolution;
    const { formSingleSummary, formTotalAmount, accountTitle, formBudgetSnapshot, accountAllocationTotal, settlementDifference } =
      source ? getFormAmounts(formState, initialBudgetProfiles) : formAmounts;
    if (viewer && mode === "approval-request") {
      const binding = formEditingResolution?.authorization;
      const canLinkOnSave = formEditingResolution && canAutoLinkExpenseAccounts(formEditingResolution, viewer);
      if ((!binding?.author_user_id || !binding.steps.length) && !canLinkOnSave) { setSaveError("먼저 초안을 저장하고 작성자·결재선 계정 연결을 확인한 뒤 승인요청해주세요."); return; }
    }
    const batchSummary = summarizeBatchItems(formState.batchItems);
    const isBatch = formState.resolutionType === "BATCH";
    const totalPaymentAmount = isBatch ? batchSummary.totalAmount : formTotalAmount;
    if (!isBatch && formSingleSummary.items.some(i => i.supplyAmount < 0 || i.vatAmount < 0 ||
      (i.vatMode === "MANUAL" && i.vatAmount > Math.ceil(i.totalAmount / 11)+1))) {
      setSaveError("품목별 공급가액과 부가세를 확인해 주세요."); return false;
    }
    const bankGross = formState.bankTransactions.reduce((sum,entry)=>sum+entry.amount,0)
      || source?.withdrawalAmount || formBankTransactionCandidates.find(bank=>bank.id===formState.bankTransactionId)?.withdrawalAmount;
    if (!isBatch && bankGross && bankGross !== totalPaymentAmount) {
      setSaveError("결의금액이 통장 출금액과 다릅니다. 부가세 포함 여부를 확인해 주세요."); return false;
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
    let approvalPolicy: ExpenseApprovalPolicy;
    try { approvalPolicy = createExpenseApprovalPolicy(formState.approvalRecordKind, formState.originalApprovalDate, undefined, formState.originalApprovalReference); }
    catch (error) { setSaveError(error instanceof Error ? error.message : "결재 기준일을 확인해주세요."); return false; }
    const route = formState.expenseKind === "BANK_POST_APPROVAL"
      ? resolveBankPostApprovalRoute(formState.approvalRoute, formState.author) : formState.approvalRoute;
    const approvalRoute = buildExpenseApprovalRoute(route, approvalPolicy.referenceDate);
    if (approvalRoute.error) { setSaveError(approvalRoute.error); return false; }
    const directPolicy = evaluateDirectExpensePolicy({ approvalLine: approvalRoute.approvalLine, amount: totalPaymentAmount, budgetItem: formState.budgetItem, budgetOverReason: formState.budgetOverReason, expenseKind: formState.expenseKind, relatedContract: formState.relatedContract, relatedMeeting: formState.relatedMeeting, subject: formState.subject, reason: formState.reason, memo: formState.memo, source: formState.creationSource }, formOptions.directExpenseSettings);
    if (mode === "approval-request") {
      if (formState.expenseTiming === "SETTLEMENT") {
        const saved = resolutions.find(resolution => resolution.id === editingResolutionId);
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
    const approvalStatus: ApprovalStatus = mode === "draft" || viewer ? "작성중" : "승인대기";
    const firstApprover = approvalRoute.approvalLine[0];
    const isAlreadyPaid = formState.expenseTiming === "REIMBURSEMENT" && (formState.expenseBurdenType === "CORPORATE_CARD" || formState.expenseBurdenType === "ORGANIZATION_PAID");
    const usesAdvanceFields = formState.expenseTiming === "SETTLEMENT" || (formState.expenseTiming === "ADVANCE" && formState.executionMethod === "EMPLOYEE_ADVANCE");
    const approvalLine = approvalRoute.approvalLine.map((step, index) =>
      mode === "approval-request" && !viewer && index === 0 ? { ...step, status: "결재대기" as const } : step,
    );
    const pettyCashTransactions = formState.expenseKind === "PETTY_CASH_BATCH" || formState.expenseKind === "RECURRING_BATCH" ? formState.batchItems.map((item) => ({ accountTitle: item.accountTitle, amount: item.totalAmount, businessPurpose: item.businessPurpose || formState.reason || item.description, evidenceKind: item.evidenceKind, evidenceStatus: item.evidenceStatus, factConfirmationId: item.factConfirmationId, id: item.id, item: item.itemTitle, overrideReason: item.overBudgetReason, spender: item.actualSpender || formState.advancePayer || formState.author, transactionDate: item.expenseDate, vendor: item.vendorName })) : undefined;
    const compliance = validateExpenseCompliance({ beforeExpense: formState.expenseTiming === "ADVANCE", actualExpenseDate: formState.actualExpenseDate, bankTransactionId: formState.bankTransactionId || undefined, bankTransactionCount: formState.bankTransactions.length, evidenceKind: formState.evidenceKind, evidenceStatus: formState.evidenceStatus, expenseKind: formState.expenseKind, missingEvidenceReason: formState.missingEvidenceReason, pettyCashItems: pettyCashTransactions, postApprovalReason: formState.postApprovalReason, settings: formOptions.directExpenseSettings });
    if (mode === "approval-request" && compliance.errors.length) { setSaveError(compliance.errors.join(" ")); return; }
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
      draftedAt: new Date().toISOString(),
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
      subject: formState.subject.trim(),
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
      evidenceFiles: formState.evidenceFiles,
      evidenceMaterials: formState.evidenceFiles.map((file) => file.fileName),
      evidenceAttached: formState.evidenceFiles.length > 0,
      evidenceType: formState.evidenceType,
      approvalLine,
      approvalPolicy,
      approvalParticipants: approvalRoute.participants,
      approvalRoute: route,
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
      budgetSnapshot: isBatch ? createBudgetSnapshot(formState.budgetItem, batchSummary.totalAmount, formState.budgetPeriod, initialBudgetProfiles, editingResolution?.budgetId, editingResolution?.budgetMonth, editingResolution?.approvalStatus, editingResolution?.totalPaymentAmount) : formBudgetSnapshot,
      printRecords: [],
      memo: formState.memo,
      history: [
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
                history: [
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

  async function saveSelectedWithdrawal(source: BankTransactionResolutionCandidate, subject: string, saved: ManagedExpenseResolution[]) {
    const options = loadFormOptions && !formOptionsLoaded
      ? await (bulkOptions.current ??= loadFormOptions(undefined, "bulk"))
      : formOptions;
    const nextNo = getNextResolutionNoForLoadedPage([...resolutions, ...saved], initialNextResolutionNo ?? options.nextResolutionNo);
    const form = withAutomaticExpenseDetail({
      ...createBankTransactionDraftFormState(source, nextNo, currentUserName),
      subject: subject.trim(),
    }, options);
    const draft = buildResolutionForSave("draft", form, options, source);
    if (!draft) throw new Error("초안의 출금액과 결재선을 확인해 주세요.");
    if (createWithdrawalDraft) {
      const result = await createWithdrawalDraft(draft);
      if (!result.ok) throw new Error(result.error);
      return result.draft;
    }
    return persistResolution ? persistResolution(draft) : draft;
  }

  function finishWithdrawalDrafts(saved: ManagedExpenseResolution[]) {
    setSavingWithdrawals(false);
    bulkOptions.current = null;
    if (saved.length) {
      void refreshWithdrawalDrafts?.().catch(() => setSaveError("저장된 결의서 목록을 새로고침해 주세요."));
      const ids = new Set(saved.map(item => item.id));
      setResolutions(current => [...saved, ...current.filter(item => !ids.has(item.id))]);
      if (!loadPendingWithdrawals) {
        const linked = new Set(saved.map(item => item.bankTransactionId));
        setFormOptions(current => ({ ...current, bankTransactions: current.bankTransactions.filter(row => !linked.has(row.id)) }));
      }
    }
    refreshBankSources();
  }

  async function saveResolution(mode: "draft" | "approval-request") {
    if (savingResolution.current) return;
    const resolutionToSave = buildResolutionForSave(mode, formState, formOptions);
    if (!resolutionToSave) return false;

    try {
      savingResolution.current = true;
      setIsSavingResolution(true);
      setSaveError("");
      if (isEditingInWorkspace) retainDetail(editingResolutionId);
      const savedDraft = quickConversionSourceId && convertQuickExpense
        ? await convertQuickExpense(quickConversionSourceId, resolutionToSave)
        : persistResolution ? await persistResolution(resolutionToSave) : resolutionToSave;
      let savedResolution = savedDraft;
      if (linkedBankIds(savedDraft).join() !== linkedBankIds(formEditingResolution).join()) {
        refreshBankSources();
      }
      if (quickConversionSourceId) setQuickConversionSourceId(null);
      if (viewer && mode === "approval-request") {
        setResolutions(current => [savedDraft, ...current.filter(r => r.id !== savedDraft.id)]);
        setEditingResolutionId(savedDraft.id);
        if (!transitionApproval) throw new Error("승인요청 처리가 연결되지 않았습니다. 초안은 저장됐습니다.");
        if (savedDraft.expenseKind === "BANK_POST_APPROVAL" && !getExpenseAuthorizationReadiness(savedDraft).ready) {
          throw new Error("작성자·결재선 계정 연결에서 이 초안의 결재자 계정을 확인한 뒤 승인요청해줘.");
        }
        const result = await transitionApproval({
          command: "REQUEST", resolutionId: savedDraft.id,
          actorLabel: viewer.display_name, expectedStatus: savedDraft.approvalStatus,
          expectedCurrentApprover: savedDraft.currentApprover, expectedAuthorizationVersion: savedDraft.authorization?.version,
        });
        if (!result.ok) {
          setSaveError(`승인요청을 완료하지 못했습니다. 저장된 초안과 입력을 유지했습니다. ${result.error}`);
          return false;
        }
        savedResolution = result.data;
        notifyExpenseApprovalChanged();
      }
      withdrawals.setOpen(false);
      retainActionResult(savedResolution, mode === "draft" ? "임시저장했어." : "승인요청을 보냈어.");
      savingResolution.current = false;
      closeResolutionForm();
      return true;
    } catch (error) {
      setSaveError(`${viewer && mode === "approval-request" ? "승인요청을 완료하지 못했습니다. 저장된 초안과 입력을 유지했습니다." : "저장하지 못했습니다. 입력 내용을 유지했으니 확인 후 다시 저장해주세요."} ${getApprovalTransitionErrorMessage(error)}`);
    } finally {
      savingResolution.current = false;
      setIsSavingResolution(false);
    }
  }

  function retainActionResult(resolution: ManagedExpenseResolution, label: string, href?: string) {
    cancelPendingDetail();
    retainDetail(resolution.id);
    setResolutions((current) => current.some((item) => item.id === resolution.id)
      ? current.map((item) => item.id === resolution.id ? resolution : item)
      : [resolution, ...current]);
    setSelectedDetailId(resolution.id);
    setActionSuccess({ id: resolution.id, label, href });
  }

  async function runApprovalTransition(resolution: ManagedExpenseResolution, command: ApprovalWorkflowCommand, actorLabel: string, reason?: string) {
    setSaveError("");
    const authorization = getExpenseAuthorizationReadiness(resolution);
    if (command === "REQUEST" && !authorization.routeCurrent) {
      setSaveError(expenseApprovalRouteRefreshMessage);
      return false;
    }
    if (!authorization.ready) {
      setSaveError(
        `결재 계정 연결이 필요합니다. 작성자 ${authorization.authorLinked ? "연결됨" : "미연결"} · 결재자 ${authorization.linkedApproverCount}/${authorization.expectedApproverCount}명. 결재자 로그인 계정을 등록한 뒤 작성자·결재선 계정 연결을 완료해 주세요.`,
      );
      return false;
    }
    try {
      let result: ApprovalTransitionResult;
      if (transitionApproval) {
        result = await transitionApproval({
          actorLabel,
          command,
          expectedCurrentApprover: resolution.currentApprover,
          expectedStatus: resolution.approvalStatus,
          expectedAuthorizationVersion: resolution.authorization?.version,
          reason,
          resolutionId: resolution.id,
        });
      } else {
        const { transitionExpenseApproval } = await import("./expense-approval-workflow");
        result = { ok: true, data: transitionExpenseApproval({ actorLabel, command, reason, resolution, transitionedAt: getCurrentDateTime() }) };
      }
      if (!result.ok) {
        setSaveError(result.error);
        return false;
      }
      const labels = { REQUEST: "승인요청을 보냈어.", APPROVE: "승인했어.", REJECT: "반려했어.", CANCEL: "승인을 취소했어." };
      retainActionResult(result.data, labels[command], command === "APPROVE" || command === "REJECT"
        ? expenseResolutionHref({ scope: "processed", resolutionId: result.data.id })
        : undefined);
      if (transitionApproval) notifyExpenseApprovalChanged();
      return true;
    } catch (error) {
      setSaveError(getApprovalTransitionErrorMessage(error));
      return false;
    }
  }

  async function approveResolution(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (resolution?.currentApprover) return runApprovalTransition(resolution, "APPROVE", currentUserName);
    return false;
  }

  async function requestApproval(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (resolution) return runApprovalTransition(resolution, "REQUEST", resolution.author);
    return false;
  }

  async function linkExpenseAccounts(resolution: ManagedExpenseResolution) {
    if (!autoLinkAccounts || linkingAccountId) return;
    const request = currentRequest();
    setLinkingAccountId(resolution.id);
    setSaveError("");
    try {
      const result = await autoLinkAccounts(resolution.id);
      if (result.ok) {
        setResolutions((current) => current.map((item) => item.id === resolution.id ? { ...item, authorization: result.authorization } : item));
      } else if (currentRequest() === request) setSaveError(result.error);
    } catch {
      if (currentRequest() === request) setSaveError("계정 연결을 저장하지 못했어. 잠시 후 다시 시도해줘.");
    } finally {
      setLinkingAccountId(undefined);
    }
  }

  async function cancelApproval(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (!resolution) return;
    const reason = window.prompt("승인취소 사유를 입력해주세요.");
    if (reason) await runApprovalTransition(resolution, "CANCEL", currentUserName, reason);
  }

  async function removeResolution(id: string) {
    if (!deleteResolution || !window.confirm("지출결의서를 삭제할까요? 감사로그에는 이력이 보존됩니다.")) return;
    try {
      await deleteResolution(id, currentUserName);
      setResolutions((current) => current.filter((item) => item.id !== id));
      setSelectedDetailId(null);
      refreshBankSources();
    } catch (error) { setSaveError(error instanceof Error ? error.message : "지출결의서를 삭제하지 못했습니다."); }
  }

  function rejectResolution(id: string) {
    setRejectionForm({
      error: "",
      reason: "",
      resolutionId: id,
    });
  }

  async function submitRejection() {
    if (!rejectionForm) {
      return;
    }

    const reason = rejectionForm.reason.trim();
    if (!reason) {
      setRejectionForm((current) => (current ? { ...current, error: "반려사유를 입력해주세요." } : current));
      return;
    }

    const resolution = resolutions.find((item) => item.id === rejectionForm.resolutionId);
    if (!resolution) return;
    const changed = await runApprovalTransition(resolution, "REJECT", currentUserName, reason);
    if (changed) setRejectionForm(null);
  }

  async function runDisbursementTransition(resolution: ManagedExpenseResolution, command: DisbursementTransitionRequest["command"], extra: Partial<DisbursementTransitionRequest> = {}) {
    setSaveError("");
    if (resolution.workflowTransactionId) {
      setSaveError("통합 연결된 건의 실제 지급과 전표는 지급관리·수입지출 전표관리에서 처리해줘.");
      return null;
    }
    try {
      const request = {
        actorLabel: currentUserName,
        command,
        expectedPaymentStatus: resolution.paymentStatus,
        expectedVoucherStatus: resolution.voucherStatus,
        idempotencyKey: crypto.randomUUID(),
        resolutionId: resolution.id,
        ...extra,
      } as DisbursementTransitionRequest;
      let transitioned: ManagedExpenseResolution;
      if (transitionDisbursement) {
        const result = await transitionDisbursement(request);
        if (!result.ok) {
          setSaveError(result.error);
          return null;
        }
        transitioned = result.data;
        notifyExpenseApprovalChanged();
      } else {
        const { transitionExpenseDisbursement } = await import("./expense-disbursement-workflow");
        transitioned = transitionExpenseDisbursement({ ...request, resolution, voucherNo: command === "VOUCHER_CREATE" ? getNextExpenseVoucherNo(resolutions) : undefined });
      }
      setResolutions((current) => current.map((item) => item.id === transitioned.id ? transitioned : item));
      return transitioned;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "지급 처리에 실패했습니다.");
      return null;
    }
  }

  async function completePayment() {
    if (!paymentTargetId) {
      return;
    }

    const resolution = resolutions.find((item) => item.id === paymentTargetId);
    if (!resolution) return;
    const changed = await runDisbursementTransition(resolution, "PAYMENT_COMPLETE", {
      actualPaidAmount: Number(paymentForm.actualPaidAmount) || resolution.totalPaymentAmount,
      paidAt: paymentForm.paidAt,
      paymentAccountNo: paymentForm.paymentAccountNo,
      paymentBank: paymentForm.paymentBank,
      paymentMemo: paymentForm.paymentMemo,
      paymentMethod: paymentForm.paymentMethod,
    });
    if (!changed) return;
    setPaymentTargetId(null);
    setActiveTab("paid");
  }

  async function completeBatchItemPayment(itemNo: number) {
    if (!paymentTargetId) {
      return;
    }

    const resolution = resolutions.find((item) => item.id === paymentTargetId);
    if (!resolution) return;
    const changed = await runDisbursementTransition(resolution, "ITEM_PAYMENT_COMPLETE", {
      itemNo,
      paidAt: paymentForm.paidAt,
      paymentAccountNo: paymentForm.paymentAccountNo,
      paymentBank: paymentForm.paymentBank,
      paymentMemo: paymentForm.paymentMemo,
      paymentMethod: paymentForm.paymentMethod,
    });
    if (!changed) return;
    setPaymentTargetId(null);
    setActiveTab(changed.paymentStatus === "지급완료" ? "paid" : "partialPaid");
  }

  async function createVoucher(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (resolution) await runDisbursementTransition(resolution, "VOUCHER_CREATE");
  }

  async function confirmVoucher(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (resolution && await runDisbursementTransition(resolution, "VOUCHER_CONFIRM")) setActiveTab("voucherCreated");
  }

  async function cancelVoucher(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (!resolution) return;
    const reason = window.prompt("전표취소 사유를 입력해주세요.");
    if (reason) await runDisbursementTransition(resolution, "VOUCHER_CANCEL", { reason });
  }

  function createPrintRecord(id: string, printPurpose: PrintRecordItem["printPurpose"]) {
    setResolutions((current) => {
      const existingPrintCount = current.find((resolution) => resolution.id === id)?.printRecords.length ?? 0;
      const printNo = `PRINT-2026-${String(existingPrintCount + 1).padStart(4, "0")}`;
      const printedAt = "2026-07-03 10:10";
      const actionLabel = printPurpose === "미리보기" ? "출력 미리보기" : "보관용 PDF 생성";
      const actionType: ExpenseResolutionHistoryActionType = printPurpose === "미리보기" ? "PRINTED" : "ARCHIVED";

      return current.map((resolution) =>
        resolution.id === id
          ? (() => {
              const storageLocation = getArchiveStorageLocation(resolution, existingPrintCount + 1);

              return {
                ...resolution,
                history: [
                  ...resolution.history,
                  createHistoryItem({
                    actionAt: printedAt,
                    actionLabel,
                    actionType,
                    actorLabel: currentUserName,
                    comment: `${printNo} · ${storageLocation}`,
                  }),
                ],
                printRecords: [
                  ...resolution.printRecords,
                  {
                    copyKind: printPurpose === "미리보기" ? "사본" : "원본",
                    id: `print-${printNo}`,
                    printedAt,
                    printedBy: currentUserName,
                    printNo,
                    printPurpose,
                    storageLocation,
                  },
                ],
              };
            })()
          : resolution,
      );
    });
  }

  function openPrintPreview(resolutionId: string, printPurpose: PrintRecordItem["printPurpose"]) {
    createPrintRecord(resolutionId, printPurpose);
    setPrintPreviewTargetId(resolutionId);
  }

  function openArchivePrint(resolution: ManagedExpenseResolution) {
    const warnings = getPrintValidationWarnings(resolution);

    if (warnings.length > 0) {
      setPrintWarning({ resolutionId: resolution.id, warnings });
      return;
    }

    openPrintPreview(resolution.id, "보관용");
  }

  function continuePrintAfterWarning() {
    if (!printWarning) {
      return;
    }

    openPrintPreview(printWarning.resolutionId, "보관용");
    setPrintWarning(null);
  }

  function navigateList(page: number, query = initialListPage?.query ?? "", month = monthFilter, sort = sortOrder, onlySubmitted = submittedOnly) {
    if (!initialListPage) return;
    startListNavigation(() => router.push(expenseResolutionListHref(page, query, month, sort, initialListPage.scope, onlySubmitted)));
  }

  function refreshBankSources() {
    withdrawals.refresh();
    formOptionsRequest.current = null;
    setFormOptionsLoaded(false);
  }

  function changeListScope(tab: ResolutionTabKey) {
    withdrawals.setOpen(false);
    const scope = tab === "actionable" || tab === "mine" || tab === "processed" ? tab : undefined;
    if (initialListPage && scope !== initialListPage.scope) {
      const href = expenseResolutionListHref(1, searchQuery, monthFilter, sortOrder, scope);
      startListNavigation(() => router.push(href));
    } else {
      setActiveTab(tab);
      if (tab !== "mine") setLocalSubmittedOnly(false);
    }
  }

  function changeSubmissionFilter(checked: boolean) {
    if (initialListPage) navigateList(1, searchQuery, monthFilter, sortOrder, checked);
    else setLocalSubmittedOnly(checked);
  }

  function submitListSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (initialListPage) navigateList(1, searchQuery);
  }

  function changeResolutionMonth(value: string) {
    const month = normalizeFinanceMonth(value);
    setMonthFilter(month);
    if (initialListPage) navigateList(1, searchQuery, month, sortOrder);
  }

  function toggleExpenseDateSort() {
    const nextSort = sortOrder === "expense_date_asc" ? "expense_date_desc" : "expense_date_asc";
    setSortOrder(nextSort);
    if (initialListPage) navigateList(1, searchQuery, monthFilter, nextSort);
  }

  const editor = isFormOpen ? (
    <ExpenseResolutionCreateModal
      workspace={isEditingInWorkspace}
      batchImportError={batchImportError}
      batchImportFileName={batchImportFileName}
      batchImportResult={batchImportResult}
      evidenceUploadError={evidenceUploadError}
      vendorRegistrationNotice={vendorRegistrationNotice}
      evidenceOcrProgress={evidenceOcrProgress}
      batchSummary={formBatchSummary}
      budgetSnapshot={formBudgetSnapshot}
      debitPreview={formState.expenseKind === "BANK_POST_APPROVAL" && formState.resolutionType === "SINGLE"
        && bankIds.size === 1 && (!editingResolutionId || formEditingResolution)
        ? authorDebitPreview(previewDebit, viewer, formEditingResolution, {
          bankId: [...bankIds][0], amount: formTotalAmount, title: accountTitle, month: formState.budgetPeriod + "-01",
          budgetId: formBudgetSnapshot.budgetId, detailId: formState.expenseDetailId || undefined,
        }) : null}
      budgetLinkPanel={showBudgetLinkPanel ? <ExpenseBudgetLinkPanel budgetSnapshot={formBudgetSnapshot} form={formState} details={formOptions.expenseDetails} profiles={initialBudgetProfiles} onReasonChange={(value) => updateFormValue("budgetOverReason", value)} onLink={(detail) => {
        expenseDetailSelectionRef.current = "MANUAL";
        setFormState((current) => ({
          ...current,
          budgetItem: detail.budgetItem,
          budgetRecommendation: null,
          expenseDetailId: detail.id,
          operationExpenseDetail: detail.name,
          accountAllocations: current.accountAllocations.map((allocation) => ({ ...allocation, accountTitle: detail.accountTitle ?? allocation.accountTitle, budgetItem: detail.budgetItem })),
        }));
      }} /> : undefined}
      formState={formState}
      bankTransactionCandidates={formBankTransactionCandidates}
      cardTransactionCandidates={formOptions.cardTransactions}
      approvalDocuments={formOptions.approvalDocuments}
      directExpenseSettings={formOptions.directExpenseSettings}
      expenseDetails={formOptions.expenseDetails}
      primaryAccounts={formOptions.primaryAccounts}
      settlementCandidates={settlementCandidates}
      canRestoreHistorical={Boolean(viewer?.permissions.includes("ADMIN"))}
      editingApprovalStatus={formEditingResolution?.approvalStatus}
      isEditing={Boolean(editingResolutionId)}
      isQuickConversion={Boolean(quickConversionSourceId)}
      isEvidenceUploading={isEvidenceUploading}
      saveError={saveError}
      isSaving={isSavingResolution}
      onAddBatchItem={addBatchItem}
      onAddSingleItem={addSingleItem}
      onAddAccountAllocation={addAccountAllocation}
      onAttachBatchEvidence={attachBatchEvidence}
      onCancel={closeResolutionForm}
      onChange={updateFormValue}
      onCopyBatchItem={copyBatchItem}
      onDeleteBatchItem={deleteBatchItem}
      onDeleteSingleItem={deleteSingleItem}
      onDeleteAccountAllocation={deleteAccountAllocation}
      onDownloadBatchImportTemplate={downloadBatchImportTemplate}
      onImportBatchExpenseFile={importBatchExpenseFile}
      onApplyEvidenceOcr={applyEvidenceOcr}
      onOpenEvidenceOriginal={openEvidenceOriginal}
      onRemoveEvidenceFile={removeEvidenceFile}
      onRetryEvidenceFile={retryEvidenceFile}
      onReviewBatchBudget={reviewBatchBudget}
      onBatchItemChange={updateBatchItem}
      onSingleItemChange={updateSingleItem}
      onAccountAllocationChange={updateAccountAllocation}
      onRequestApproval={async () => { await saveResolution("approval-request"); }}
      onSaveDraft={() => saveResolution("draft")}
      onUploadEvidenceFiles={uploadEvidenceFiles}
      settlementDifference={settlementDifference}
      totalAmount={effectiveFormTotalAmount}
      accountAllocationTotal={accountAllocationTotal}
    />
  ) : null;

  const canAmendSelectedReview = Boolean(amendAccountingReview && selectedDetail && canAmendExpenseAccountingReview(selectedDetail, viewer));
  const saveSelectedCorrection = canAmendSelectedReview ? amendAccountingReview : correctApprovedResolution;
  const editSelectedResolution = selectedDetail && canEditResolution(selectedDetail)
    ? () => { void openEditWorkspace(selectedDetail); }
    : undefined;

  return (
    <BudgetProfilesContext.Provider value={initialBudgetProfiles}>
    <ErpShell
      userLabel={currentUserName}
      activeDetailLabel="지출결의서 관리"
      activeLabel="회계·자금"
      activeWorkspaceLabel="전표·증빙"
      fitDesktopViewport
      onQuickMenuSelect={(label) => {
        if (label === "지출결의 작성") {
          void openCreateModal();
        }
      }}
    >
      <div className="mx-auto flex max-w-[1560px] flex-col gap-3">
        <div className="flex flex-col gap-3" ref={workspaceHeaderRef}>
        {saveError && !isFormOpen && !selectedDetail ? <p role="alert" className="rounded-xl border border-orange-300 bg-orange-50 p-4">{saveError}</p> : null}
        {selectedDetailId && !selectedDetail && !dataLoadError ? <p role="alert" className="rounded-xl border p-4">해당 지출결의서를 열 수 없어요. 결의서번호와 조회 권한을 확인해줘.</p> : null}
        {initialEditResolutionId && initialResolutions !== undefined && !resolutions.some((resolution) => resolution.id === initialEditResolutionId) ? <p role="alert" className="rounded-xl border p-4">수정할 지출결의서를 찾을 수 없습니다. 조회 권한과 원본 상태를 확인해주세요.</p> : null}
        {initialEditDenied ? <p role="alert" className="rounded-xl border p-4">작성중·승인대기·반려 문서는 연결된 작성자, 지출결의 수정 담당자 또는 관리자만 수정할 수 있습니다.</p> : null}
        {dataLoadError ? (
          <div className="rounded-xl border border-[var(--color-tangerine)]/30 bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">
            {dataLoadError}
          </div>
        ) : null}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">지출결의서 관리</h1>
          <div className="flex flex-wrap items-center gap-2" inert={savingWithdrawals}>
            <Link className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold hover:bg-blue-50" href="/finance/bank-transactions/upload">
              <Upload aria-hidden="true" className="size-4" />은행 거래 업로드
            </Link>
            {canPrepareBankDraftSubmissions(viewer) ? <Link className="flex h-9 items-center rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold" href="/finance/expense-authorizations#bank-draft-preparation-title">상신 준비</Link> : null}
            <details className="group relative">
              <summary className="flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                더보기 <ChevronDown aria-hidden="true" className="size-4" />
              </summary>
              <div className="absolute right-0 z-20 mt-1 grid w-56 gap-1 rounded-xl border border-[var(--color-soft-border)] bg-white p-2 text-sm shadow-md">
                <Link className="rounded-md px-3 py-2 font-semibold hover:bg-blue-50" href="/finance/expense-resolutions/bank-draft-manifest">통장거래 작성 예정표</Link>
                <button className="rounded-md px-3 py-2 text-left font-semibold hover:bg-blue-50 disabled:opacity-50" disabled={isFormOptionsLoading || isEditingInWorkspace} onClick={openExcelImportModal} type="button">엑셀 가져오기</button>
                <button className="rounded-md px-3 py-2 text-left font-semibold hover:bg-blue-50" onClick={() => setIsOperatingBudgetPrintOpen(true)} type="button">운영비 예산표 출력</button>
                {viewer?.permissions.includes("ADMIN") ? <Link className="rounded-md px-3 py-2 font-semibold hover:bg-blue-50" href="/finance/expense-authorizations">작성자·결재선 계정 연결</Link> : null}
              </div>
            </details>
            <Button className="rounded-lg bg-[var(--color-pressed-charcoal)] text-white hover:bg-[var(--color-midnight-ink)]" disabled={isFormOptionsLoading || isEditingInWorkspace} onClick={() => void openCreateModal()}>
              <FilePlus2 className="size-4" />
              {isFormOptionsLoading ? "작성 정보 불러오는 중" : "지출결의 작성"}
            </Button>
          </div>
        </header>
        </div>

        <div ref={workspaceRef} className="grid min-w-0 gap-3 xl:h-[max(26rem,calc(100dvh_-_var(--expense-resolution-workspace-top,13rem)_-_1.5rem))] xl:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
          <section aria-label="지출결의서 검색 및 목록" className={`min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] ${withdrawals.open ? "flex xl:col-span-2" : selectedDetail ? "hidden xl:flex" : "flex"}`}>
            <fieldset className="flex min-h-0 min-w-0 flex-1 flex-col" disabled={isEditingInWorkspace}>
              <div aria-label="결의서 보기 범위" className="flex flex-wrap items-center gap-2 px-4 pt-4" role="group" inert={savingWithdrawals}>
                <button aria-pressed={listScope === "all"} className={scopeButtonClass(listScope === "all")} disabled={isListNavigationPending} onClick={() => changeListScope("all")} type="button">전체 결의서</button>
                <button aria-pressed={withdrawals.open} className={scopeButtonClass(withdrawals.open)} disabled={isListNavigationPending || isFormOptionsLoading} onClick={() => {
                  cancelPendingDetail();
                  setSelectedDetailId(null);
                  setSaveError("");
                  withdrawals.setOpen(true);
                }} type="button">미결의 출금내역 <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs tabular-nums text-amber-900">{withdrawals.failed ? "조회 실패" : withdrawals.total === undefined ? "…" : `${withdrawals.total.toLocaleString("ko-KR")}건`}</span></button>
                <button aria-pressed={mineScope} className={scopeButtonClass(mineScope)} disabled={isListNavigationPending} onClick={() => changeListScope("mine")} type="button">내 작성문서</button>
                <button aria-pressed={listScope === "actionable"} className={scopeButtonClass(listScope === "actionable")} disabled={isListNavigationPending} onClick={() => changeListScope("actionable")} type="button">내가 처리할 건</button>
                <button aria-pressed={processedScope} className={scopeButtonClass(processedScope)} disabled={isListNavigationPending} onClick={() => changeListScope("processed")} type="button">내가 처리한 건</button>
              </div>
            {withdrawals.open ? <Suspense fallback={<p role="status" className="p-6">출금내역을 준비하는 중…</p>}>
              <ExpenseWithdrawals pending={withdrawals} busy={isFormOptionsLoading || isListNavigationPending}
              onDraft={openCreateModal} onStart={() => setSavingWithdrawals(true)}
              onSave={saveSelectedWithdrawal} onFinish={finishWithdrawalDrafts} />
            </Suspense> : <>
            <div className="max-h-[55%] shrink-0 space-y-3 overflow-y-auto p-4">
              {mineScope ? <label className="inline-flex items-center gap-2 text-sm font-semibold">
                <input checked={submittedOnly} disabled={isListNavigationPending} onChange={event => changeSubmissionFilter(event.target.checked)} type="checkbox" />상신 이력 있음
              </label> : null}
              <form className="flex flex-wrap items-center gap-2" onSubmit={submitListSearch}>
                <label className="flex min-w-44 flex-1 items-center gap-2 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 text-[var(--color-stone)]">
                  <Search aria-hidden="true" className="size-4 shrink-0" />
                  <input aria-label="지출결의서 검색" className="min-w-0 flex-1 bg-transparent text-sm text-[var(--color-midnight-ink)] focus-visible:outline-2 focus-visible:outline-[var(--color-deep-cobalt)]" onChange={(event) => setSearchQuery(event.target.value)} placeholder="결의서번호, 건명, 거래처 검색" value={searchQuery} />
                </label>
                <input aria-label="지출결의 실제 지출월" className="max-w-36 rounded-lg border border-[var(--color-soft-border)] bg-white px-2 py-2 text-sm" onChange={(event) => changeResolutionMonth(event.target.value)} type="month" value={monthFilter} />
                <button className="rounded-lg bg-[var(--color-pressed-charcoal)] px-3 py-2 text-sm font-bold text-white disabled:opacity-60" disabled={isListNavigationPending} type="submit">검색</button>
              </form>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <details className="w-full">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-bold [&::-webkit-details-marker]:hidden"><SlidersHorizontal aria-hidden="true" className="size-3.5" /> 상세필터{activeFilterCount ? ` ${activeFilterCount}` : ""}</summary>
                  <ResolutionFilters filters={filters} onChange={setFilters} legacySmallExpenseCount={legacySmallExpenseCount} />
                  <label className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                    처리 상태
                    <select aria-label="처리 상태 탭" className="rounded-lg border bg-white px-2 py-1.5" onChange={(event) => {
                      const tab = event.target.value as ResolutionTabKey;
                      if (tab === "all" || tab === "mine" || tab === "actionable" || tab === "processed") changeListScope(tab);
                      else setActiveTab(tab);
                    }} value={activeTab}>
                      {tabItems.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                    </select>
                  </label>
                </details>
                {initialListPage?.query || searchQuery ? <button className="text-xs font-semibold text-[var(--color-deep-cobalt)] underline" disabled={isListNavigationPending} onClick={() => { setSearchQuery(""); navigateList(1, ""); }} type="button">검색 초기화</button> : null}
                {monthFilter ? <button className="text-xs font-semibold text-[var(--color-deep-cobalt)] underline" onClick={() => changeResolutionMonth("")} type="button">전체 기간</button> : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-stone)]">
                <p aria-live="polite">{formatFinanceMonth(monthFilter)} · {activeTabItem.label} 기준 {visibleResolutions.length}건{initialListPage ? ` · 전체 ${initialListPage.total}건 · ${initialListPage.page}/${initialListPage.totalPages} 페이지` : ""}</p>
                <button className="inline-flex items-center gap-1 font-semibold hover:underline" onClick={exportVisibleExpenseResolutions} type="button"><FileSpreadsheet aria-hidden="true" className="size-3.5" /> {initialListPage ? "현재 페이지 엑셀" : "엑셀"}</button>
                {initialListPage && ((activeTab !== listScope) || activeFilterCount > 0) ? <p className="w-full">상태와 상세필터는 현재 페이지에 적용돼.</p> : null}
                {monthFilter ? <p className="w-full">실제 지출일이 없는 결의서는 월 검색에서 제외돼.</p> : null}
              </div>
            </div>
            <div aria-busy={isListNavigationPending} className="max-h-[calc(100dvh-21rem)] min-h-36 flex-1 overflow-auto xl:max-h-none xl:min-h-0">
              <table aria-label="지출결의서 목록" className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="sticky top-0 z-[1] bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]">
                  <tr>
                    <th aria-sort={sortOrder === "expense_date_asc" ? "ascending" : sortOrder === "expense_date_desc" ? "descending" : "none"} className="w-[23%] px-2 py-2.5 sm:px-3" scope="col">
                      <button aria-label={sortOrder === "expense_date_asc" ? "실제 지출일 최신순으로 정렬" : "실제 지출일 오래된순으로 정렬"} className="inline-flex items-center gap-1 hover:underline" disabled={isListNavigationPending} onClick={toggleExpenseDateSort} type="button">지출일 <ArrowDownUp aria-hidden="true" className="size-3" /></button>
                    </th>
                    <th className="px-2 py-2.5 sm:px-3" scope="col">건명 / 거래처</th>
                    <th className="w-[24%] px-2 py-2.5 text-right sm:px-3" scope="col">지급금액</th>
                    <th className="w-[20%] px-2 py-2.5 text-center sm:px-3" scope="col">{processedScope ? "현재 문서 상태" : "상태"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-soft-border)]">
                  {visibleResolutions.length === 0 ? <tr><td className="p-8 text-center text-sm text-[var(--color-stone)]" colSpan={4}>{processedScope ? "조건에 맞는 내 승인·반려 이력이 없어." : mineScope ? "조건에 맞는 내 작성문서가 없어." : resolutions.length || initialListPage?.query || monthFilter || activeFilterCount ? "검색 조건에 맞는 지출결의서가 없어." : "등록된 지출결의서가 없습니다. 상단의 지출결의 작성 버튼으로 첫 결의서를 등록해주세요."}</td></tr> : null}
                  <ResolutionRows visibleResolutions={visibleResolutions} selectedDetailId={selectedDetailId}
                    processedScope={processedScope} decisions={initialListPage?.myDecisions} openDetailModal={openDetailModal} />
                </tbody>
              </table>
            </div>
            {initialListPage && initialListPage.totalPages > 1 ? (
              <nav aria-label="지출결의서 페이지" className="flex shrink-0 items-center justify-center gap-3 border-t border-[var(--color-soft-border)] p-3">
                <Button disabled={isListNavigationPending || initialListPage.page <= 1} onClick={() => navigateList(initialListPage.page - 1)} size="sm" variant="outline">이전</Button>
                <span className="text-sm tabular-nums">{initialListPage.page} / {initialListPage.totalPages}</span>
                <Button disabled={isListNavigationPending || initialListPage.page >= initialListPage.totalPages} onClick={() => navigateList(initialListPage.page + 1)} size="sm" variant="outline">다음</Button>
              </nav>
            ) : null}
            </>}
            </fieldset>
          </section>
          {!withdrawals.open && <div aria-label="선택한 지출결의서" className="min-h-0 min-w-0">
      {isEditingInWorkspace ? editor : selectedDetail ? (
        <ExpenseAccountSubjectGuide
          correctedId={selectedDetail.operatingAccount ? undefined : selectedDetail.correctedAccountSubjectId}
          key={selectedDetail.id}
          loadAccountSubjects={loadAccountSubjects}
          onEdit={editSelectedResolution}
          title={selectedDetail.operatingAccount ?? getResolutionAccountTitle(selectedDetail)}
        >
        {(accountSubjectGuide) => (
        <ExpenseResolutionDetailModal
          accountSubjectGuide={accountSubjectGuide}
          debitPreview={authorDebitPreview(previewDebit, viewer, selectedDetail)}
          accountingReview={canAmendSelectedReview}
          initiallyShowHistory={processedScope}
          workspace
          onPrevious={previousResolution ? () => { void openDetailModal(previousResolution.id); } : undefined}
          onNext={nextResolution ? () => { void openDetailModal(nextResolution.id); } : undefined}
          onOpenEvidence={createEvidenceDownloadUrl ? openDetailEvidence : undefined}
          canRequestApproval={!viewer || (viewer.active && selectedDetail.authorization?.author_user_id === viewer.user_id)}
          actionError={saveError || (selectedBudgetLinkProblem && selectedPreparationHref
            ? "상신 준비에서 공식 예산과 귀속월을 확인해. 예산이 부족하면 같은 화면에서 조정안을 만들 수 있어."
            : selectedBudgetLinkProblem && transitionApproval && selectedDetail.approvalStatus === "작성중" && !selectedDetail.budgetId
            ? "승인요청 시 결의서 내용에서 공식 예산 연결을 확인해. 직접 연결하거나 예산 외 집행 사유를 입력할 수도 있어."
            : selectedBudgetLinkProblem) || undefined}
          actionSuccess={actionSuccess?.id === selectedDetail.id ? actionSuccess : undefined}
          accountLinkAction={autoLinkAccounts && !getExpenseAuthorizationReadiness(selectedDetail).ready && canAutoLinkExpenseAccounts(selectedDetail, viewer) ? (
            <Button className="rounded-full" disabled={Boolean(linkingAccountId)} onClick={() => { void linkExpenseAccounts(selectedDetail); }} type="button">
              {linkingAccountId === selectedDetail.id ? "계정 연결 중…" : "계정 자동 연결"}
            </Button>
          ) : undefined}
          budgetLinkAction={selectedBudgetLinkProblem && canEditResolution(selectedDetail) ? <div className="mt-2 flex flex-wrap items-center gap-2">
            {selectedPreparationHref ? <Link
              className="rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-sm font-semibold text-slate-900"
              href={selectedPreparationHref}
            >상신 준비에서 확인</Link> : null}
            <Button onClick={() => { void openEditWorkspace(selectedDetail, true); }} size="sm" type="button" variant="outline">예산 연결·사유 입력</Button>
          </div> : undefined}
          budgetDataError={budgetDataError}
          canApprove={isCurrentUserApprover(selectedDetail, viewer)}
          loadCorrectionOptions={canAmendSelectedReview ? loadAccountingReviewOptions : viewer?.permissions.includes("ADMIN") ? loadCorrectionOptions : undefined}
          onCorrect={saveSelectedCorrection && (canAmendSelectedReview || canCorrectExpense(selectedDetail, viewer)) ? async (input) => {
            const saved = await saveSelectedCorrection(input);
            setResolutions((current) => current.map((item) => item.id === saved.id
              ? { ...saved, authorization: saved.authorization ?? item.authorization, workflowTransactionId: item.workflowTransactionId }
              : item));
            return saved;
          } : undefined}
          linkedApproval={formOptions.approvalDocuments.find((document) => document.id === selectedDetail.approvalDocumentId)}
          onApprove={() => approveResolution(selectedDetail.id)}
          onClose={closeDetailModal}
          onCancelApproval={() => cancelApproval(selectedDetail.id)}
          onCancelVoucher={() => cancelVoucher(selectedDetail.id)}
          onConfirmVoucher={selectedDetail.workflowTransactionId ? undefined : () => confirmVoucher(selectedDetail.id)}
          onCreateVoucher={selectedDetail.workflowTransactionId ? undefined : () => createVoucher(selectedDetail.id)}
          onCreateFactConfirmation={isLegacySmallExpenseResolution(selectedDetail) ? undefined : (detailItem) => { setFactConfirmationTarget({ detailItem, resolution: selectedDetail }); }}
          onDelete={deleteResolution && !isLegacySmallExpenseResolution(selectedDetail) && (!viewer || canDeleteExpense(selectedDetail, viewer)) ? () => removeResolution(selectedDetail.id) : undefined}
          onEdit={editSelectedResolution}
          onPrintArchive={() => openArchivePrint(selectedDetail)}
          onPrintPreview={() => openPrintPreview(selectedDetail.id, "미리보기")}
          onProcessPayment={!selectedDetail.workflowTransactionId && (!viewer || viewer.permissions.some((permission) => permission === "ADMIN" || permission === "PAY")) ? () => openPaymentModal(selectedDetail) : undefined}
          onReject={() => rejectResolution(selectedDetail.id)}
          onRequestApproval={() => requestApproval(selectedDetail.id)}
          resolution={selectedDetail}
          voucherHref={`/finance?resolutionId=${selectedDetail.id}`}
        />
        )}
        </ExpenseAccountSubjectGuide>
      ) : null}
            {!selectedDetail ? <p className="hidden h-full min-h-64 place-items-center rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-6 text-sm text-[var(--color-stone)] xl:grid">{pendingDetailId ? "결의서 상세를 불러오는 중…" : "목록에서 지출결의서를 선택해줘."}</p> : null}
          </div>}
        </div>
      </div>

      {isCreateModalOpen ? editor : null}


      {factConfirmationTarget ? <ExpenseFactConfirmationModal actorLabel={currentUserName} deleteConfirmation={deleteFactConfirmation} detailItem={factConfirmationTarget.detailItem} listConfirmations={listFactConfirmations} onClose={() => setFactConfirmationTarget(null)} onSave={saveFactConfirmation} onUploadSupportingFile={uploadFactSupportingFile} resolution={factConfirmationTarget.resolution} /> : null}

      {paymentTarget ? (
        <PaymentProcessModal
          form={paymentForm}
          onCancel={() => setPaymentTargetId(null)}
          onChange={updatePaymentForm}
          onSubmit={completePayment}
          onSubmitItem={completeBatchItemPayment}
          resolution={paymentTarget}
        />
      ) : null}

      {rejectionForm ? (
        <RejectionReasonModal
          form={rejectionForm}
          onCancel={() => setRejectionForm(null)}
          onChange={(reason) => setRejectionForm((current) => (current ? { ...current, error: "", reason } : current))}
          onSubmit={submitRejection}
        />
      ) : null}

      {printPreviewTarget ? (
        <ExpenseResolutionPrintPreviewModal
          createEvidenceDownloadUrl={createEvidenceDownloadUrl}
          onClose={() => setPrintPreviewTargetId(null)}
          resolution={printPreviewTarget}
        />
      ) : null}

      {printWarning ? (
        <PrintValidationWarningModal
          onCancel={() => setPrintWarning(null)}
          onContinue={continuePrintAfterWarning}
          onEdit={printWarningResolution && !isLegacySmallExpenseResolution(printWarningResolution) ? editPrintWarningResolution : undefined}
          warnings={printWarning.warnings}
        />
      ) : null}

      {isOperatingBudgetPrintOpen ? (
        <OperatingBudgetPrintModal budgetProfiles={initialBudgetProfiles} loadOperatingPrint={loadOperatingPrint} onClose={() => setIsOperatingBudgetPrintOpen(false)} />
      ) : null}
    </ErpShell>
    </BudgetProfilesContext.Provider>
  );
}
