import type { CorporateCardReconciliationStatus, CorporateCardSettlementMode, CorporateCardVerificationSource } from "./corporate-card-transaction";
import type { ExpenseCreationSource, DirectExpenseDecision } from "./direct-expense-policy";
import type { ExpenseApprovalParticipant, ExpenseApprovalRoute } from "./expense-approval-routing";
import type { ExpenseBudgetRecommendation } from "./expense-budget-recommendation";
import type { EvidenceKind, EvidenceStatus, ExpenseKind, PettyCashTransaction } from "./expense-compliance";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";
import type { ExpenseBudgetDecisionSnapshot } from "./expense-resolution-budget-view";
import type { ExpenseResolutionType } from "./expense-resolution-data";
import type { ExpenseTiming, ExecutionMethod, ExpenseBurdenType, ExpenseInputMethod, ResolutionMode } from "./expense-resolution-domain";
import type { VatMode, Treatment } from "./expense-tax";
import type { BudgetMappingStatus } from "./operating-budget-classification";
import type { ExpenseApprovalPolicy, ApprovalRecordKind } from "@/features/approval/approval-effective-policy";

export type ApprovalStepStatus = "대기" | "결재대기" | "승인완료" | "반려";
export type ExpenseResolutionEditSection = "overview" | "evidence" | 1 | 2 | 3;

export type ApprovalStatus = "작성중" | "승인대기" | "승인완료" | "반려";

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
  annualPaidPending?: number;
  paidResolutionIds?: string[];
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
  salaryRecipientName?: string;
  salaryRecipientDeferred?: boolean;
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
  usageDetails?: import("./resolution-budget").UsageDetail[];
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

export type EvidenceType = "세금계산서" | "계산서" | "영수증" | "현금영수증" | "이체확인증" | "계약서" | "견적서" | "의결서" | "기타";

export type ResolutionFormState = {
  usageDetails?: import("./resolution-budget").UsageDetail[];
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

export type PaymentTarget = {
  accountHolder: string;
  accountNumber: string;
  bankName: string;
  id: string;
  label: string;
  sourceLabel: string;
};

export type BudgetProfile = Omit<BudgetSnapshot, "budgetCheckStatus" | "budgetUsageRate" | "currentRequestAmount" | "expectedUsedAmount" | "remainingBudgetAmount"> & { mappingStatus?: BudgetMappingStatus };

export type PaymentMethod = "계좌이체" | "카드결제" | "현금" | "기타";

export type DocumentApprovalParticipant = ExpenseApprovalParticipant & {
  processedAt?: string;
  statusLabel: string;
};
