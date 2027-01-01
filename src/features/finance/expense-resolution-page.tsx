"use client";
import { startFinanceTask, finishFinanceTask } from "./finance-timing";
import { getCurrentDateIso } from "./expense-resolution-calculations";

import { canPrepareBankDraftSubmissions, isOwnBankDraft } from "./bank-draft-submission";
import type { DraftPreviewRequest } from "@/app/finance/expense-resolutions/draft-preview";
import { budgetProfilePeriodKey, resolveBudgetProfileById, resolveBudgetProfile } from "./budget-profile-lookup";
import { type CorporateCardTransactionCandidate, isBankVerifiedCorporateCard, isTaxiCardTransaction } from "./corporate-card-transaction";
import { canApproveExpense, canEditExpense, canAmendExpenseAccountingReview, canDeleteExpense } from "./expense-access-model";
import { type ExpenseAccountLinkResult, canAutoLinkExpenseAccounts } from "./expense-account-auto-link";
import type { ExpenseAccountSubject } from "./expense-account-subject-guide";
import { isEmployeeAdvanceSettlementSource, getEmployeeAdvanceSourceFacts } from "./expense-advance-source";
import { approvalOutcome } from "./expense-voucher-outcome";
import { notifyExpenseApprovalChanged } from "./expense-approval-notifications";
import { expenseApprovalRouteRefreshMessage } from "./expense-approval-routing";
import type { ApprovalTransitionRequest, ApprovalTransitionResult, ApprovalWorkflowCommand } from "./expense-approval-workflow";
import { calculateBatchEvidenceSettlement } from "./expense-batch-settlement";
import { recommendOperatingExpenseDetail, recommendExpenseBudget } from "./expense-budget-recommendation";
import { defaultExpenseComplianceSettings, type ExpenseComplianceSettings } from "./expense-compliance";
import type { BankTransactionResolutionCandidate, ExpenseFactConfirmationInput, ExpenseFactConfirmation } from "./expense-compliance-repository";
import type { DisbursementTransitionRequest, DisbursementTransitionResult } from "./expense-disbursement-workflow";
import { type ExpenseEntryStart, expenseResolutionHref, recoverExpenseEditAfterUpdate } from "./expense-entry";
import {
  type EvidenceOcrJobProgress,
  type ExpenseEvidenceAttachment,
  type ExpenseEvidenceUploadResult,
  normalizeVendorName,
  hasExtractedEvidenceData,
  normalizeEvidenceVendorFields,
} from "./expense-evidence";
import { uploadExpenseEvidenceViaRoute, unwrapEvidenceUploadResult, getEvidenceUploadErrorMessage } from "./expense-resolution-attachments";
import { getExpenseBudgetPeriod, getExpenseResolutionBudgetLinkError, expenseBudgetLinkMessage, proposeExpenseBudgetLink } from "./expense-resolution-budget-link";
import { accountBudget, changeAllocationAccount, detailsForPeriod, profilesForPeriod } from "./expense-account-budget";
import { projectAnnualExpenseBudget } from "./expense-resolution-budget-refresh";
import {
  summarizeSingleExpenseItems,
  getFormAmounts,
  summarizeBatchItems,
  applyPaymentTarget,
  createAccountAllocation,
  createSingleExpenseItem,
  getExpenseDetailForBudgetSelection,
  reindexBatchItems,
  calculateBatchExpenseItem,
  createBatchExpenseItem,
  calculateSingleExpenseItem,
  toNumber,
  mapEvidenceTypeToComplianceKind,
  getDefaultEvidenceStatus,
  createBatchExpenseItemFromEvidence,
  buildSingleExpenseItemsFromOcr,
  getCurrentDateTime,
} from "./expense-resolution-calculations";
import { type ExpenseCorrectionInput, type ExpenseCorrectionOptions, canCorrectExpense } from "./expense-resolution-correction";
import { expenseResolutionTypeOptions, type ExpenseResolutionType } from "./expense-resolution-data";
import type { PaymentFormState, RejectionFormState } from "./expense-resolution-dialogs";
import { getAllocationSubject, getResolutionAccountTitle, subjectAfterAllocationEdit } from "./expense-resolution-display";
import {
  getExpenseAuthorizationReadiness,
  getApprovalTransitionErrorMessage,
  getNextExpenseVoucherNo,
  getArchiveStorageLocation,
  createHistoryItem,
  getPrintValidationWarnings,
} from "./expense-resolution-document";
import { ExpenseBudgetLinkPanel, BudgetProfilesContext } from "./expense-resolution-fields";
import { detailAccount, draftPurpose, vendorForEntry } from "./vendor-classification";
import { classifyExpense, withOperatingDefaults } from "./expense-entry-assistant";
import { clearExpenseRecovery } from "./expense-entry-recovery";
import {
  createEditFormState,
  createBankTransactionDraftFormState,
  getNextResolutionNoForLoadedPage,
  createQuickExpenseConversionFormState,
  createFormState,
} from "./expense-resolution-form";
import { type ExpenseResolutionFormOptions, type WithdrawalDraftEdits, getEditBankTransactionCandidates, linkedBankIds } from "./expense-resolution-form-options";
import { resolveWithdrawalDraftClassification } from "./expense-withdrawal-draft";
import type { ExpenseResolutionImportResult } from "./expense-resolution-import";
import { matchesExpenseResolutionAttention, type ExpenseResolutionFilters } from "./expense-resolution-insights";
import {
  type ExpenseResolutionListPage,
  type ExpenseResolutionListRequest,
  type ExpenseResolutionListItem,
  type ExpenseResolutionAttention,
  type ExpenseResolutionSort,
  defaultExpenseResolutionSort,
  expenseResolutionListHref,
  expenseResolutionAttentionOptions,
  normalizeFinanceMonth,
  formatFinanceMonth,
  isExpenseResolutionDocument,
} from "./expense-resolution-list";
import { currentUserName, currentUser, transactionEvidenceTypeOptions, evidenceTypeOptions } from "./expense-resolution-options";
import type { DraftSelection } from "./draft-selection-bar";
import { ResolutionRows } from "./expense-resolution-rows";
import { ResolutionProjectFilter } from "./expense-resolution-project-filter";
import { expenseProject } from "./expense-project";
import { ExpenseResolutionSplitter } from "./expense-resolution-splitter";
import styles from "./expense-resolution-workspace.module.css";
import { prepareResolutionForSave } from "./expense-resolution-save";
import type {
  ManagedExpenseResolution,
  BudgetProfile,
  BatchExpenseItem,
  ResolutionFormState,
  ExpenseResolutionEditSection,
  SingleExpenseItem,
  AccountAllocation,
  PaymentMethod,
  EvidenceType,
  PrintRecordItem,
  ExpenseResolutionHistoryActionType,
} from "./expense-resolution-types";
import { changeTaxMode, type VatMode } from "./expense-tax";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import type { QuickExpenseConversionDraft } from "./quick-expense-conversion-repository";
import { canManageAccounting, hasAccountingPermission, type ReimbursementMember } from "./reimbursement-domain";
import { type ResolutionTabKey, tabItems, useExpenseResolutionList } from "./use-expense-resolution-list";
import { type LoadPendingWithdrawals, usePendingWithdrawals } from "./use-pending-withdrawals";
import { useResolutionDetail, type ExpenseResolutionDetail, type ExpenseResolutionDetailBudget } from "./use-resolution-detail";
import { validateSavedExpenseResolution } from "./expense-resolution-domain";
import type { createWithdrawalDraftAction } from "@/app/finance/expense-resolutions/actions";
import type { previewDraftDebit } from "@/app/finance/expense-resolutions/debit-preview";
import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import type { ApprovalDocumentCandidate } from "@/features/approval/approval-domain";
import type { BusinessPartnerOcrInput, BusinessPartnerRegistrationResult } from "@/features/basic-info/business-partner-data";
import { Upload, ChevronDown, FilePlus2, Search, SlidersHorizontal, FileSpreadsheet, ArrowDownUp } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  lazy,
  useState,
  useRef,
  useDeferredValue,
  useTransition,
  useMemo,
  useEffect,
  useEffectEvent,
  type FormEvent,
  Suspense,
} from "react";

export * from "./expense-resolution-fields";
export { Badge } from "./expense-resolution-rows";
export { createExpenseResolutionInternalId } from "./expense-resolution-form-options";
export { sortExpenseResolutionsByExpenseDate } from "./use-expense-resolution-list";
export type * from "./expense-resolution-types";
export {
  getExpenseAuthorizationReadiness,
  getApprovalTransitionErrorMessage,
  createHistoryItem,
  buildExpenseResolutionHistory,
  appendExpenseResolutionHistory,
  toApprovalStatus,
  toPaymentStatus,
  toManagedExpenseResolution,
  getDisplayApprovalLine,
  getDocumentApprovalParticipants,
  getExpenseApprovalTimeline,
  getRelatedVoucherNo,
  getNextExpenseVoucherNo,
  getVoucherStatusLabel,
  applyVoucherDraft,
  applyVoucherConfirmation,
  getEvidenceRows,
  getHistoryTone,
} from "./expense-resolution-document";
export {
  paymentTargets,
  transactionEvidenceTypeOptions,
  projectNameOptions,
  batchEvidenceTypeOptions,
  legacyOperatingExpenseDetailOptions,
} from "./expense-resolution-options";
export {
  buildApprovalLine,
  getApproverLabel,
  formatHistoryActor,
  getPaymentTarget,
  maskAccountNumber,
  getExpenseBurdenLabel,
  getPaymentTargetSummary,
  createSingleExpenseItem,
  createAccountAllocation,
  getPaymentTargetHeaderSummary,
  getExpenseInfoSummary,
  getExpensePrintPersonName,
  buildExpenseResolutionPdfFileName,
  getResolutionTaxCategorySummary,
  formatApprovalDateTime,
  getExpensePrintEvidenceText,
  getExpensePrintItemDescription,
  summarizeBatchItems,
  getResolutionTypeFullLabel,
  getExpenseTimingLabel,
  getExpenseDateLabel,
  getBudgetOverLabel,
} from "./expense-resolution-calculations";
export {
  createFormState,
} from "./expense-resolution-form";
export {
  formatFileSize,
  getEvidenceUploadErrorMessage,
  uploadExpenseEvidenceViaRoute,
} from "./expense-resolution-attachments";

const expenseResolutionLocalStorageKey = "dbapt-erp:finance:expense-resolutions";

const OperatingBudgetPrintModal = dynamic(
  () => import("./operating-budget-print-modal").then((module) => module.OperatingBudgetPrintModal),
  {
    loading: () => <p aria-live="polite" className="sr-only">운영비 예산표 출력 화면을 준비하고 있습니다.</p>,
    ssr: false,
  },
);

const ExpenseWithdrawals = lazy(() => import("./expense-withdrawals").then(module => ({ default: module.ExpenseWithdrawals })));
const DraftSelectionBar = lazy(() => import("./draft-selection-bar"));
const DraftSubmissionDialog = lazy(() => import("./draft-submission-dialog"));
const ResolutionFilters = lazy(() => import("./expense-resolution-filters").then(module => ({ default: module.ResolutionFilters })));
const ExpenseAccountSubjectGuide = lazy(() => import("./expense-account-subject-guide").then(module => ({ default: module.ExpenseAccountSubjectGuide })));
const loadDialogs = () => import("./expense-resolution-dialogs");
const PaymentProcessModal = lazy(() => loadDialogs().then(module => ({ default: module.PaymentProcessModal })));
const RejectionReasonModal = lazy(() => loadDialogs().then(module => ({ default: module.RejectionReasonModal })));
const PrintValidationWarningModal = lazy(() => loadDialogs().then(module => ({ default: module.PrintValidationWarningModal })));

const DebitPreview = lazy(() => import("./expense-author-debit"));
function authorDebitPreview(...args: Parameters<typeof import("./expense-author-debit").authorDebitPreview>) {
  return args[0] && args[1]?.active ? <Suspense fallback={null}><DebitPreview args={args}/></Suspense> : null;
}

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

function isCurrentUserApprover(resolution: ManagedExpenseResolution, viewer?: ReimbursementMember) {
  return viewer ? canApproveExpense(resolution, viewer) : resolution.currentApprover === currentUserName;
}

function quickManualForm(form: ResolutionFormState): ResolutionFormState {
  return { ...form, quickPaymentMethod: "BANK_TRANSFER", singleItems: [createSingleExpenseItem({ taxCategory: "PENDING", vatMode: "UNKNOWN" })] };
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
  reviewAvailable,
  initialWithdrawalsOpen = false,
  loadResolutionDetail,
  loadBudgetProfiles,
  exportResolutionList,
  initialBankTransactions = [],
  initialCardTransactions = [],
  initialApprovalDocuments = [],
  initialBudgetProfiles = {},
  initialDetailBudget,
  budgetDataError,
  initialExpenseDetails = [],
  directExpenseSettings = defaultExpenseComplianceSettings,
  initialBankTransactionId,
  initialEditResolutionId,
  initialEditSection,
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
  initialResolutions?: ExpenseResolutionListItem[];
  initialListPage?: ExpenseResolutionListPage;
  initialNextResolutionNo?: string;
  initialFormOptions?: ExpenseResolutionFormOptions;
  loadAccountSubjects?: () => Promise<ExpenseAccountSubject[]>;
  loadFormOptions?: (bankTransactionId?: string, linkedIds?: string[] | "bulk") => Promise<ExpenseResolutionFormOptions>;
  loadPendingWithdrawals?: LoadPendingWithdrawals;
  createWithdrawalDraft?: typeof createWithdrawalDraftAction;
  refreshWithdrawalDrafts?: () => Promise<void>;
  reviewAvailable?: boolean;
  initialWithdrawalsOpen?: boolean;
  loadResolutionDetail?: (id: string) => Promise<ExpenseResolutionDetail>;
  initialDetailBudget?: ExpenseResolutionDetailBudget;
  loadBudgetProfiles?: (period: string) => Promise<Record<string, BudgetProfile>>;
  exportResolutionList?: (ids: string[]) => Promise<string>;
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
  initialEditSection?: ExpenseResolutionEditSection | "budget";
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
  const [resolutions, setResolutions] = useState<ExpenseResolutionListItem[]>(() =>
    initialResolutions ?? [],
  );
  const initialEditCandidate = initialEditResolutionId
    ? initialResolutions?.find((resolution) => resolution.id === initialEditResolutionId)
    : undefined;
  const initialEditResolution = isExpenseResolutionDocument(initialEditCandidate) && !isLegacySmallExpenseResolution(initialEditCandidate) && (viewer
    ? canEditExpense(initialEditCandidate, viewer)
    : initialEditCandidate.author === currentUserName && ["작성중", "승인대기", "반려"].includes(initialEditCandidate.approvalStatus))
    ? initialEditCandidate
    : undefined;
  const initialEditDenied = Boolean(initialEditCandidate && !initialEditResolution);
  const [allFormOptions, setFormOptions] = useState<ExpenseResolutionFormOptions>(() => initialFormOptions ?? {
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
  const bulkBudgets = useRef(new Map<string, Promise<Record<string, BudgetProfile>>>());
  const initialBankDraft = allFormOptions.bankTransactions.find((item) => item.id === initialBankTransactionId && !item.linkedResolutionId);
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
  const withdrawals = usePendingWithdrawals(loadPendingWithdrawals, allFormOptions.bankTransactions, initialWithdrawalsOpen);
  const [savingWithdrawals, setSavingWithdrawals] = useState(false);
  const listScope = withdrawals.open ? "withdrawals" : initialListPage ? initialListPage.scope ?? "all" : activeTab;
  const mineScope = listScope === "mine";
  const submittedOnly = mineScope && (initialListPage ? initialListPage.submittedOnly === true : localSubmittedOnly);
  const [searchQuery, setSearchQuery] = useState(initialListPage?.query ?? "");
  const [monthFilter, setMonthFilter] = useState(initialListPage?.month ?? "");
  const [localProject, setLocalProject] = useState<string>();
  const project = initialListPage ? initialListPage.project : localProject;
  const [sortOrder, setSortOrder] = useState<ExpenseResolutionSort>(initialListPage?.sort ?? defaultExpenseResolutionSort);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [isListNavigationPending, startListNavigation] = useTransition();
  const [filters, setFilters] = useState<ExpenseResolutionFilters>({});
  const [filtersOpened, setFiltersOpened] = useState(false);
  const [draftSelection, setDraftSelection] = useState<DraftSelection>({ checked: [] });
  const [draftRequest, setDraftRequest] = useState<DraftPreviewRequest>();
  const [localAttention, setLocalAttention] = useState<ExpenseResolutionAttention>();
  const attention = initialListPage ? initialListPage.attention : localAttention;
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(!initialEditResolution && !initialResolutionId && Boolean(initialBankDraft || initialEntryStart || initialQuickExpense));
  const [editingResolutionId, setEditingResolutionId] = useState<string | null>(initialEditResolution?.id ?? null);
  const [editingBudgetLink, setEditingBudgetLink] = useState(initialEditSection === "budget");
  const [editingSection, setEditingSection] = useState(initialEditSection === "budget" ? undefined : initialEditSection);
  const [sourceReview, setSourceReview] = useState(Boolean(initialBankDraft || (initialEditSection === 3 && initialEditResolution && isSourceDraft(initialEditResolution))));
  const isEditingInWorkspace = Boolean(editingResolutionId && !isCreateModalOpen);
  const isFormOpen = isCreateModalOpen || isEditingInWorkspace;
  const [offPageResolutionId, setOffPageResolutionId] = useState<string>();
  const [isOperatingBudgetPrintOpen, setIsOperatingBudgetPrintOpen] = useState(false);
  const [formBudget, setFormBudget] = useState<{ period: string; profiles?: Record<string, BudgetProfile>; error?: string }>();
  const [paymentTargetId, setPaymentTargetId] = useState<string | null>(null);
  const [factConfirmationTarget, setFactConfirmationTarget] = useState<{ detailItem?: BatchExpenseItem; resolution: ManagedExpenseResolution } | null>(null);
  const [printWarning, setPrintWarning] = useState<{ resolutionId: string; warnings: string[] } | null>(null);
  const [printPreviewTargetId, setPrintPreviewTargetId] = useState<string | null>(null);
  const {
    selectedDetailId, setSelectedDetailId, pendingDetailId, openDetailModal, detailBudget,
    retainedId: getRetainedId, retainDetail, currentRequest, cancelPendingDetail,
  } = useResolutionDetail(initialEditResolution?.id ?? initialResolutionId ?? null, loadResolutionDetail, setResolutions, setSaveError, initialDetailBudget);
  const [actionSuccess, setActionSuccess] = useState<{ id: string; label: string; href?: string }>();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const listViewport = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const workspaceHeaderRef = useRef<HTMLDivElement>(null);
  const [linkingAccountId, setLinkingAccountId] = useState<string>();
  const [rejectionForm, setRejectionForm] = useState<RejectionFormState | null>(null);
  const [quick, setQuick] = useState(initialEntryStart === "simple");
  const [entrySource, setEntrySource] = useState(initialBankDraft?.id ?? "");
  const [rawForm, setFormState] = useState<ResolutionFormState>(() => {
    const nextResolutionNo = initialNextResolutionNo ?? allFormOptions.nextResolutionNo;
    if (initialEditResolution) return createEditFormState(initialEditResolution);
    if (initialBankDraft) return createBankTransactionDraftFormState(initialBankDraft, getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), currentUserName);
    if (initialQuickExpense) return createQuickExpenseConversionFormState(initialQuickExpense, getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), currentUserName);
    const form = createFormState(getNextResolutionNoForLoadedPage(resolutions, nextResolutionNo), undefined, currentUserName);
    if (initialEntryStart === "simple") return quickManualForm(form);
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
  function findDocument(id: string | null | undefined) {
    const resolution = resolutions.find((item) => item.id === id);
    return isExpenseResolutionDocument(resolution) ? resolution : undefined;
  }
  const selectedDetail = findDocument(selectedDetailId);
  const paymentTarget = findDocument(paymentTargetId);
  const printPreviewTarget = findDocument(printPreviewTargetId);
  const printWarningResolution = findDocument(printWarning?.resolutionId);
  const legacySmallExpenseCount = useMemo(() => resolutions.filter(isLegacySmallExpenseResolution).length, [resolutions]);

  const formEditingResolution = findDocument(editingResolutionId);
  const formBudgetPeriod = normalizeFinanceMonth(rawForm.budgetPeriod);
  const formOptions = useMemo(() => ({
    ...allFormOptions, expenseDetails: detailsForPeriod(allFormOptions.expenseDetails, formBudgetPeriod),
  }), [allFormOptions, formBudgetPeriod]);
  const hasInitialFormBudget = Boolean(formBudgetPeriod && Object.values(initialBudgetProfiles).some((profile) => profile.budgetPeriod === formBudgetPeriod));
  const activeFormBudget = formBudget?.period === formBudgetPeriod ? formBudget : undefined;
  const isFormBudgetLoading = Boolean(loadBudgetProfiles && isFormOpen && !hasInitialFormBudget && !activeFormBudget);
  const budgetProfiles = isFormOpen ? profilesForPeriod(activeFormBudget?.profiles ?? initialBudgetProfiles, formBudgetPeriod)
    : initialBudgetProfiles;

  useEffect(() => {
    if (!loadBudgetProfiles || !isFormOpen || hasInitialFormBudget) return;
    let current = true;
    void loadBudgetProfiles(formBudgetPeriod).then(
      (profiles) => { if (current) setFormBudget({ period: formBudgetPeriod, profiles }); },
      () => { if (current) setFormBudget({ period: formBudgetPeriod, error: "공식 예산을 불러오지 못했습니다. 양식을 다시 열어 확인해주세요." }); },
    );
    return () => { current = false; };
  }, [loadBudgetProfiles, isFormOpen, formBudgetPeriod, hasInitialFormBudget]);

  // Repair a previously saved blank link only in the draft editor, never on read.
  const savedAccount = rawForm.accountAllocations[0]?.accountTitle;
  const editableForm = isFormOpen && formEditingResolution?.approvalStatus === "작성중"
    && !formEditingResolution.budgetId && !formEditingResolution.budgetItem && !formEditingResolution.correctedAccountSubjectId
    && !rawForm.approvalDocumentId && rawForm.approvalRecordKind !== "HISTORICAL" && !rawForm.budgetOverReason.trim()
    && !rawForm.budgetItem && !rawForm.expenseDetailId && rawForm.resolutionType === "SINGLE"
    && rawForm.accountAllocations.length === 1 && savedAccount && savedAccount === rawForm.operationExpenseDetail
    && formOptions.accountBudgetLinks?.some(link => link.accountTitle === savedAccount)
    ? changeAllocationAccount(rawForm, 0, savedAccount, formOptions, budgetProfiles) : rawForm;
  const projectLabel = isFormOpen ? expenseProject(editableForm) : rawForm.projectName;
  const namedForm = projectLabel === editableForm.projectName ? editableForm : { ...editableForm, projectName: projectLabel };
  const formState = isFormOpen && !isFormBudgetLoading && !activeFormBudget?.error
    ? withOperatingDefaults(namedForm, formOptions, budgetProfiles, formEditingResolution) : namedForm;
  const preferenceKey = `expense-entry:v1:${viewer?.organization_id ?? "local"}:${viewer?.user_id ?? currentUserName}`;
  const pendingKey = preferenceKey + ":budget-review";
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = JSON.parse(sessionStorage.getItem(pendingKey) ?? "[]");
        setPendingIds(Array.isArray(stored) ? stored.filter(id => typeof id === "string") : []);
      } catch { setPendingIds([]); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pendingKey]);
  function rememberPending(ids: string[]) {
    const next = ids.length ? [...new Set([...pendingIds, ...ids])] : [];
    setPendingIds(next);
    try { sessionStorage.setItem(pendingKey, JSON.stringify(next)); } catch { /* Keep in memory. */ }
  }
  const recoveryKey = preferenceKey + ":" + (editingResolutionId
    ? `edit:${editingResolutionId}:${formEditingResolution?.authorization?.version ?? ""}:${formEditingResolution?.history.length}`
    : quickConversionSourceId ? "convert:" + quickConversionSourceId : entrySource ? "bank:" + entrySource : "new");
  const singleSummary = useMemo(() => summarizeSingleExpenseItems(rawForm.singleItems), [rawForm.singleItems]);
  const formAmounts = getFormAmounts(formState, budgetProfiles, formEditingResolution, singleSummary);
  const { formTotalAmount, accountAllocationTotal, accountTitle, formBudgetSnapshot, settlementDifference } = formAmounts;
  const suggestedBudgetInput = isFormOpen && !isFormBudgetLoading && !activeFormBudget?.error
    && !formEditingResolution?.budgetId && !formEditingResolution?.correctedAccountSubjectId
    && proposeExpenseBudgetLink(formState, formOptions.expenseDetails, budgetProfiles, formOptions.vendorContext);
  const suggestedBudgetForm = suggestedBudgetInput && withOperatingDefaults(suggestedBudgetInput, formOptions, budgetProfiles, formEditingResolution);
  const suggestedBudget = suggestedBudgetForm
    ? getFormAmounts(suggestedBudgetForm, budgetProfiles, formEditingResolution, singleSummary).formBudgetSnapshot
    : undefined;
  const budgetReadyToApply = suggestedBudget && (suggestedBudget.annualRemainingAmount ?? suggestedBudget.remainingBudgetAmount) >= 0;
  const formBatchSummary = useMemo(() => summarizeBatchItems(rawForm.batchItems), [rawForm.batchItems]);
  const effectiveFormTotalAmount = formState.resolutionType === "BATCH" ? formBatchSummary.totalAmount : formTotalAmount;
  const bankIds = new Set([formState.bankTransactionId, ...formState.bankTransactions.map(t => t.id)].filter(Boolean));
  function getBudgetLinkProblem(resolution: ManagedExpenseResolution) {
    if (resolution.id === detailBudget?.id && !isEditingInWorkspace) {
      return detailBudget.budgetError ? undefined : getExpenseResolutionBudgetLinkError(resolution, detailBudget.budgetLookupStatus);
    }
    const profile = resolveBudgetProfileById(resolution.budgetId, getExpenseBudgetPeriod(resolution), budgetProfiles);
    const linked = profile && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0);
    return getExpenseResolutionBudgetLinkError(resolution, linked ? "LINKED" : undefined);
  }
  const selectedBudgetProfile = budgetProfiles[budgetProfilePeriodKey(formState.budgetItem, formBudgetPeriod)] ?? budgetProfiles[formState.budgetItem];
  const hasOfficialFormBudget = Boolean(selectedBudgetProfile?.budgetId && selectedBudgetProfile.budgetPeriod === formBudgetPeriod
    && (selectedBudgetProfile.monthlyBudgetAmount > 0 || selectedBudgetProfile.currentAnnualBudgetAmount > 0));
  const showBudgetLinkPanel = !isFormBudgetLoading && formState.resolutionType === "SINGLE" && (
    formEditingResolution ? editingBudgetLink || getBudgetLinkProblem(formEditingResolution)
      : loadBudgetProfiles && formState.expenseKind === "BANK_POST_APPROVAL" && !hasOfficialFormBudget
  );
  const selectedBudgetLinkProblem = selectedDetail && ["작성중", "반려"].includes(selectedDetail.approvalStatus)
    ? getBudgetLinkProblem(selectedDetail) || (saveError.includes(expenseBudgetLinkMessage) ? expenseBudgetLinkMessage : undefined)
    : undefined;
  const processedScope = listScope === "processed";
  const accountingView = viewer?.active && canManageAccounting(viewer.permissions) && !mineScope && !processedScope && listScope !== "actionable";
  const activeTabItem = tabItems.find(item => item.key === activeTab) ?? tabItems[0];
  const filteredResolutions = useExpenseResolutionList({
    resolutions, activeTab, viewer, initialListPage, initialResolutions, offPageResolutionId,
    monthFilter, project, mineScope, submittedOnly, sortOrder, filters, query: initialListPage ? "" : deferredSearchQuery,
    fallbackApprover: currentUserName,
  });
  const visibleResolutions = !initialListPage && attention
    ? filteredResolutions.filter(resolution => matchesExpenseResolutionAttention(resolution, attention))
    : filteredResolutions;
  const selectedIndex = visibleResolutions.findIndex((resolution) => resolution.id === selectedDetailId);
  const workPage = listScope === "actionable" && activeTab === "actionable" && initialListPage;
  const showDraftActions = workPage && canPrepareBankDraftSubmissions(viewer);
  const draftIds = showDraftActions && viewer
    ? visibleResolutions.filter(row => isOwnBankDraft(row, viewer.user_id)).map(row => row.id) : [];
  const checkedIds = draftIds.filter(id => draftSelection.checked.includes(id));
  const unappliedSearch = searchQuery.trim() !== initialListPage?.query;
  const draftBusy = isListNavigationPending || Boolean(draftRequest) || isSavingResolution || unappliedSearch;
  const drafts = showDraftActions ? {
    ids: draftIds, checked: checkedIds, disabled: draftBusy,
    set: (checked: string[]) => setDraftSelection({ ...draftSelection, checked }),
  } : undefined;

  function closeDraftReview(submitted: boolean) {
    setDraftRequest(undefined);
    if (!submitted) return;
    bulkOptions.current = null;
    bulkBudgets.current.clear();
    formOptionsRequest.current = null;
    if (loadFormOptions) setFormOptionsLoaded(false);
    setDraftSelection({ checked: [] });
    closeDetailModal();
    notifyExpenseApprovalChanged();
    if (initialListPage && initialListPage.page > initialListPage.totalPages) navigateList(1);
    else startListNavigation(() => router.refresh());
  }
  const previousResolution = selectedIndex > 0 ? visibleResolutions[selectedIndex - 1] : undefined;
  const nextResolution = selectedIndex >= 0 ? visibleResolutions[selectedIndex + 1] : undefined;
  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const settlementCandidates = useMemo(() => resolutions.filter(isEmployeeAdvanceSettlementSource), [resolutions]);
  const formBankTransactionCandidates = useMemo(
    () => getEditBankTransactionCandidates(formOptions.bankTransactions, editingResolutionId, {
      bankTransactionId: rawForm.bankTransactionId,
      bankTransactions: rawForm.bankTransactions,
    }),
    [editingResolutionId, formOptions.bankTransactions, rawForm.bankTransactionId, rawForm.bankTransactions],
  );
  const pendingEvidenceJobIds = formState.evidenceFiles
    .filter((file) => file.ocrJobId && file.ocrStatus === "REVIEW_REQUIRED")
    .map((file) => file.ocrJobId)
    .join(",");

  async function ensureFormOptions(bankTransactionId?: string, linkedIds?: string[], recover?: (error: unknown) => boolean) {
    if (!loadFormOptions) return formOptions;
    if (formOptionsLoaded && !bankTransactionId && !linkedIds?.some(id => !formOptions.bankTransactions.some(row => row.id === id))) return formOptions;
    setIsFormOptionsLoading(true);
    setSaveError("");
    let reloading = false;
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
      reloading = recover?.(error) ?? false;
      if (!reloading) setSaveError(error instanceof Error ? error.message : "작성용 기준정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
      return null;
    } finally {
      if (!reloading) setIsFormOptionsLoading(false);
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
          const retained = current.find((resolution) => resolution.id === retainedId);
          if (!isExpenseResolutionDocument(retained)) return initialResolutions;
          if (outsidePageId) return [...initialResolutions, retained];
          return initialResolutions.map((resolution) =>
            resolution.id === retainedId && !isExpenseResolutionDocument(resolution) ? retained : resolution);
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
    const match = formState.creationSource === "DIRECT" && !formState.approvalDocumentId && formState.accountAllocations.length === 1
      ? vendorForEntry(formOptions, formState.vendorName, draftPurpose(formState) + " " + evidenceText, formState.budgetPeriod) : undefined;
    if (match?.detail && match.choice && (match.auto || match.kind === "keyword")) {
      if (formState.expenseDetailId === match.detail.id && formState.accountAllocations[0].accountTitle === match.choice.accountTitle) return formState;
      return { ...classifyExpense(formState, match.detail, match.choice.accountTitle), budgetRecommendation: {
        vendorMatch: true, confidence: match.auto ? "높음" : "보통", accountTitle: match.choice.accountTitle, budgetItem: match.detail.budgetItem,
        detailCode: match.detail.code, matchedKeyword: formState.vendorName, reason: match.reason,
      } };
    }
    const fromVendor = formState.budgetRecommendation?.vendorMatch;
    if (match?.kind === "draft" || match?.kind === "review") {
      return formState.budgetRecommendation ? classifyExpense(formState) : formState;
    }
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
    if (!result) return fromVendor ? classifyExpense(formState) : formState;
    if (!fromVendor && result.detail.id === formState.expenseDetailId) return formState;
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
  }, [formState.evidenceFiles, formState.expenseDetailId, formState.memo, formState.reason, formState.projectName, formState.relatedMeeting, formState.resolutionType, formState.singleItems, formState.subject, formState.vendorBusinessCategory, formState.vendorBusinessType, formState.vendorName, formState.budgetPeriod, formOptions.vendorContext, formOptions.expenseDetails, isFormOpen]);

  async function openCreateModal(bankTransactionId?: string, simple = false) {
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
    setEntrySource(bankTransactionId ?? "");
    setQuick(simple);
    setSourceReview(Boolean(selected));
    expenseDetailSelectionRef.current = "AUTO";
    const nextNo = getNextResolutionNoForLoadedPage(resolutions, initialNextResolutionNo ?? options.nextResolutionNo);
    const fresh = createFormState(nextNo, undefined, currentUserName);
    setFormState(selected ? createBankTransactionDraftFormState(selected, nextNo, currentUserName) : simple ? quickManualForm(fresh) : fresh);
    setIsCreateModalOpen(true);
  }

  function chooseEntrySource(source: string) {
    if ((formState.evidenceFiles.length || formState.subject.trim() || formState.reason.trim() || formState.paymentAccountNo ||
      formTotalAmount > 0 || formState.vendorName || formState.budgetItem) &&
      !window.confirm("거래를 바꾸면 현재 입력 내용과 첨부 연결이 초기화됩니다. 다른 거래로 바꾸시겠습니까?")) return;
    const fresh = createFormState(formState.resolutionNo, undefined, currentUserName);
    expenseDetailSelectionRef.current = "AUTO";
    setSaveError("");
    setEvidenceUploadError("");
    if (source.startsWith("bank:")) {
      const bank = formOptions.bankTransactions.find(t => t.id === source.slice(5) && !t.linkedResolutionId && t.withdrawalAmount > 0);
      if (!bank) return;
      const form = createBankTransactionDraftFormState(bank, fresh.resolutionNo, currentUserName);
      setFormState({ ...form, postApprovalReason: "통장 출금내역을 확인하여 사후결의함." });
    } else if (source.startsWith("card:")) {
      setFormState({ ...fresh, quickExpenseCategory: "기타" });
      updateFormValue("cardTransactionId", source.slice(5));
    } else setFormState(quickManualForm(fresh));
  }

  async function openExcelImportModal() {
    if (isEditingInWorkspace) return;
    const options = await ensureFormOptions();
    if (!options) return;
    setQuickConversionSourceId(null);
    setEditingResolutionId(null);
    setSourceReview(false);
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
    if (savingResolution.current || isEvidenceUploading) return;
    setQuick(false);
    setEntrySource("");
    setIsCreateModalOpen(false);
    setEditingResolutionId(null);
    setEditingBudgetLink(false);
    setEditingSection(undefined);
    setSourceReview(false);
    setQuickConversionSourceId(null);
    setSaveError("");
    if (isEditingInWorkspace) {
      const url = new URL(window.location.href);
      if (url.searchParams.get("mode") === "edit" && url.searchParams.get("resolutionId") === editingResolutionId) {
        url.searchParams.delete("mode");
        url.searchParams.delete("editSection");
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

  function isSourceDraft(resolution: ManagedExpenseResolution) {
    return resolution.expenseKind === "BANK_POST_APPROVAL" && resolution.resolutionType === "SINGLE"
      && resolution.approvalStatus === "작성중" && resolution.approvalPolicy?.kind !== "HISTORICAL"
      && linkedBankIds(resolution).length === 1;
  }

  async function openEditWorkspace(resolution: ManagedExpenseResolution, budgetLink = false, section?: ExpenseResolutionEditSection) {
    if (isFormOptionsLoading) return;
    if (!canEditResolution(resolution)) {
      setSaveError("작성중·승인대기·반려 문서는 연결된 작성자, 지출결의 수정 담당자 또는 관리자만 수정할 수 있습니다.");
      setSelectedDetailId(resolution.id);
      return;
    }
    const request = cancelPendingDetail();
    setSaveError("");
    setPrintWarning(null);
    startFinanceTask("edit");
    const options = await ensureFormOptions(undefined, linkedBankIds(resolution), error =>
      request === currentRequest() && recoverExpenseEditAfterUpdate(error, resolution.id, budgetLink ? "budget" : section));
    if (!options || request !== currentRequest()) {
      if (request === currentRequest()) finishFinanceTask("edit", true);
      return;
    }
    setQuickConversionSourceId(null);
    setBatchImportResult(null);
    setBatchImportFileName("");
    setBatchImportError("");
    setEvidenceUploadError("");
    setVendorRegistrationNotice("");
    setSelectedDetailId(resolution.id);
    setEditingResolutionId(resolution.id);
    setEditingBudgetLink(budgetLink);
    setEditingSection(section);
    setSourceReview(section === 3 && isSourceDraft(resolution));
    expenseDetailSelectionRef.current = "MANUAL";
    setFormState(createEditFormState(resolution));
  }

  function editPrintWarningResolution() {
    if (!printWarning) return;
    const resolution = findDocument(printWarning.resolutionId);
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
      if (listViewport.current) listViewport.current.scrollTop = listScrollTop.current;
      document.getElementById(`expense-row-${selectedId}`)?.focus({ preventScroll: true });
    });
  }

  async function openListDetail(id: string) {
    listScrollTop.current = listViewport.current?.scrollTop ?? 0;
    const selection = await openDetailModal(id);
    if (!selection) return;
    const draft = selection.detail ?? findDocument(id);
    if (draft && isSourceDraft(draft) && (listScope === "actionable" || listScope === "mine")
      && (!viewer || draft.authorization?.author_user_id === viewer.user_id || canAutoLinkExpenseAccounts(draft, viewer))) {
      await openEditWorkspace(draft, false, 3);
    }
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
      const content = exportResolutionList
        ? await exportResolutionList(visibleResolutions.map((resolution) => resolution.id))
        : (await import("./expense-resolution-export")).buildExpenseResolutionExportCsv(visibleResolutions.filter(isExpenseResolutionDocument));
      downloadTextFile({
        content,
        fileName: `지출결의서_${getCurrentDateIso()}.csv`,
        mimeType: "text/csv;charset=utf-8",
      });
    } catch {
      setSaveError("결의서 내보내기에 실패했습니다. 다시 시도해 주세요.");
    }
  }

  function updateFormValue<K extends keyof ResolutionFormState>(key: K, value: ResolutionFormState[K], cardOptions = formOptions.cardTransactions) {
    if (key === "expenseDetailId") expenseDetailSelectionRef.current = value ? "MANUAL" : "AUTO";
    if (key === "budgetItem") expenseDetailSelectionRef.current = "MANUAL";
    setFormState((current) => {
      const normalizedValue = key === "vendorName" && typeof value === "string" ? normalizeVendorName(value) : value;
      const nextState = { ...current, [key]: normalizedValue } as ResolutionFormState;
      if (quick && key === "subject" && typeof value === "string" && current.singleItems.length === 1) {
        const [item] = current.singleItems;
        if (!item.itemName || item.itemName === current.subject) nextState.singleItems = [{ ...item, itemName: value }];
      }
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
        const subject = current.subject.trim() || getAllocationSubject(current.accountAllocations) || `업무용 ${category}비`;
        return {
          ...nextState,
          accountAllocations: current.accountAllocations.map((allocation, index) => index === 0 ? { ...allocation, accountTitle: category === "택시" || category === "주차" || category === "통행료" ? "여비교통비" : allocation.accountTitle, budgetItem: category === "택시" || category === "주차" || category === "통행료" ? "운영비 > 여비교통비" : allocation.budgetItem } : allocation),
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
        const transaction = cardOptions.find((candidate) => candidate.id === value);
        if (!transaction) return { ...nextState, cardLastFour: "", cardReconciliationStatus: "PENDING", cardVerificationSource: undefined };
        const expenseDate = transaction.approvedAt.slice(0, 10);
        const category = isTaxiCardTransaction(transaction) ? "택시" : current.quickExpenseCategory;
        const isTransport = category === "택시" || category === "주차" || category === "통행료";
        const amount = String(transaction.amount);
        const description = `${transaction.merchantName} 법인카드 사용`;
        return {
          ...nextState,
          accountAllocations: [createAccountAllocation({ accountTitle: isTransport ? "여비교통비" : "운영비", amount, budgetItem: isTransport ? "운영비 > 여비교통비" : "", description })],
          budgetPeriod: expenseDate.slice(0, 7),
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
          singleItems: [createSingleExpenseItem({ itemName: category === "기타" ? transaction.merchantName : `${transaction.merchantName} ${category}비`, vatMode: "UNKNOWN", taxCategory: "PENDING", unitPrice: amount })],
          subject: description,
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
          subject: getAllocationSubject(current.accountAllocations) || `업무용 ${value}비`,
        };
      }

      if (["accountHolder", "paymentAccountNo", "paymentBank"].includes(key)) {
        nextState.paymentTargetId = "manual";
      }

      if (key === "evidenceType" && typeof value === "string") {
        if (quick && current.evidenceFiles.length) {
          nextState.evidenceKind = mapEvidenceTypeToComplianceKind(value);
          nextState.evidenceStatus = getDefaultEvidenceStatus(nextState.evidenceKind);
        }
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
          const budgetItem = key === "accountTitle" ? accountBudget(value, current.budgetPeriod, formOptions, budgetProfiles)?.budgetItem ?? ""
            : key === "budgetItem" ? value : item.budgetItem;
          const changed = key === "budgetItem" || key === "accountTitle";
          const profile = changed ? resolveBudgetProfile(budgetItem, current.budgetPeriod, budgetProfiles) : undefined;
          const annual = profile && projectAnnualExpenseBudget(profile, 0);
          return calculateBatchExpenseItem({
                ...item,
                [key]: value, budgetItem,
                allocatedBudget: annual && profile ? profile.currentAnnualBudgetAmount : profile?.monthlyBudgetAmount ?? (changed ? 0 : item.allocatedBudget),
                executedAmount: annual && profile ? profile.currentAnnualBudgetAmount - annual.remaining
                  : profile ? profile.usedAmount + (profile.reservedAmount ?? (profile.pendingApprovalAmount + profile.paymentWaitingAmount)) : changed ? 0 : item.executedAmount,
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
      if (key === "accountTitle") return changeAllocationAccount(current, targetIndex, value, formOptions, budgetProfiles);
      const accountAllocations = current.accountAllocations.map(allocation =>
        allocation.id === id ? { ...allocation, [key]: value } : allocation);
      const primaryAllocation = accountAllocations[0];
      const budgetItem = targetIndex === 0 && key === "budgetItem" ? primaryAllocation.budgetItem : current.budgetItem;
      return {
        ...current,
        subject: key === "description" ? subjectAfterAllocationEdit(current, accountAllocations) : current.subject,
        ...(budgetItem !== current.budgetItem ? getExpenseDetailForBudgetSelection(budgetItem, current.expenseDetailId, formOptions.expenseDetails) : {}),
        accountAllocations,
        budgetItem,
        budgetRecommendation: key === "budgetItem" ? null : current.budgetRecommendation,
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
      const subject = subjectAfterAllocationEdit(current, accountAllocations);
      if (current.accountAllocations[0]?.id !== id) return { ...current, accountAllocations, subject };
      const budgetItem = accountAllocations[0].budgetItem;
      return {
        ...current,
        subject,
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
              const kind = mapEvidenceTypeToComplianceKind(attachment.evidenceType);
              const withAttachment = {
                ...current,
                ...(quick ? { evidenceKind: kind, evidenceStatus: getDefaultEvidenceStatus(kind), missingEvidenceReason: "" } : {}),
                evidenceFiles: [...current.evidenceFiles, attachment], evidenceType: attachment.evidenceType as EvidenceType,
              };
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
          ...(quick && !evidenceFiles.length && current.expenseKind === "BANK_POST_APPROVAL"
            ? { evidenceKind: "BANK_TRANSFER" as const, evidenceStatus: "GENERAL" as const, missingEvidenceReason: "" } : {}),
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
      setFormState(current => current.evidenceFiles.some(file => file.id === evidence.id) ? { ...current, vendorId: result.partner.id } : current);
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
    const allocations = allocationGroups.size && expenseDetailSelectionRef.current !== "MANUAL"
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
    mode: "preview" | "draft" | "approval-request", form: ResolutionFormState, options: ExpenseResolutionFormOptions,
    source?: BankTransactionResolutionCandidate,
    profiles = budgetProfiles,
    checkError?: (message: string) => void,
  ) {
    return prepareResolutionForSave({
      formEditingResolution, viewer, initialBudgetProfiles: profiles, formBankTransactionCandidates, resolutions,
      setSaveError: checkError ?? setSaveError, checkOnly: Boolean(checkError),
    }, mode, form, options, source);
  }

  async function loadWithdrawalDraftOptions() {
    if (!loadFormOptions) return allFormOptions;
    return bulkOptions.current ??= loadFormOptions(undefined, "bulk").catch(error => {
      bulkOptions.current = null;
      throw error;
    });
  }

  async function saveSelectedWithdrawal(source: BankTransactionResolutionCandidate, edits: WithdrawalDraftEdits, saved: ManagedExpenseResolution[]) {
    const options = await loadWithdrawalDraftOptions();
    const nextNo = getNextResolutionNoForLoadedPage([...resolutions, ...saved], initialNextResolutionNo ?? options.nextResolutionNo);
    const { detail, accountTitle } = resolveWithdrawalDraftClassification(source, edits, options);
    const base = createBankTransactionDraftFormState(source, nextNo, currentUserName);
    const linked = !detail && edits.accountTitle ? accountBudget(accountTitle, base.budgetPeriod, options) : undefined;
    const budgetId = detail?.budgetId ?? linked?.budgetId;
    const budgetItem = detail?.budgetItem ?? linked?.budgetItem ?? "";
    const form = {
      ...base,
      subject: edits.subject.trim(),
      expenseDetailId: detail?.id ?? "",
      operationExpenseDetail: detail?.name ?? budgetItem,
      budgetItem,
      accountAllocations: base.accountAllocations.map(allocation => ({ ...allocation, accountTitle, budgetItem })),
    };
    const month = normalizeFinanceMonth(form.budgetPeriod);
    let profiles = budgetProfiles;
    if (loadBudgetProfiles && budgetId && month) {
      const request = bulkBudgets.current.get(month) ?? loadBudgetProfiles(month);
      bulkBudgets.current.set(month, request);
      profiles = await request.catch(() => {
        bulkBudgets.current.delete(month);
        throw new Error("공식 예산을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
      });
    }
    const profile = month && resolveBudgetProfileById(budgetId, month, profiles);
    const selectedProfiles = profile && profile.mappingStatus !== "POLICY_REVIEW"
      && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0)
      ? { [budgetProfilePeriodKey(form.budgetItem, month)]: profile }
      : {};
    // Bulk supplementation requires the four author fields to remain blank until review.
    const draft = buildResolutionForSave("draft", form, options, source, selectedProfiles);
    if (!draft) throw new Error("초안의 출금액과 결재선을 확인해 주세요.");
    if (createWithdrawalDraft) {
      const result = await createWithdrawalDraft(draft);
      if (!result.ok) throw new Error(result.error);
      return result.draft;
    }
    return persistResolution ? persistResolution(draft) : draft;
  }

  function finishWithdrawalDrafts(saved: ManagedExpenseResolution[], openReview: boolean) {
    setSavingWithdrawals(false);
    bulkBudgets.current.clear();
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
    if (openReview && saved.length === 1) {
      withdrawals.setOpen(false);
      void openEditWorkspace(saved[0], false, 3);
    }
  }

  const approvalForm = budgetReadyToApply && suggestedBudgetForm ? suggestedBudgetForm : formState;
  let sourceApprovalError = "";
  const reviewBankEdit = Boolean(formEditingResolution && isSourceDraft(formEditingResolution));
  const validateBankEdit = formEditingResolution && formState.expenseKind === "BANK_POST_APPROVAL" && formState.resolutionType === "SINGLE";
  if ((sourceReview || quick || validateBankEdit) && isFormOpen && !isFormBudgetLoading) {
    if (viewer && formEditingResolution && !getExpenseAuthorizationReadiness(formEditingResolution).ready
      && !canAutoLinkExpenseAccounts(formEditingResolution, viewer)) {
      sourceApprovalError = "작성자·결재선 계정 연결을 확인해 주세요.";
    } else {
      buildResolutionForSave("approval-request", approvalForm, formOptions, undefined, budgetProfiles, error => { sourceApprovalError = error; });
    }
  }

  async function saveResolution(mode: "draft" | "approval-request", keepOpen = false, next = false) {
    if (savingResolution.current || isFormBudgetLoading || isEvidenceUploading) return;
    const formToSave = mode === "approval-request" || quick || reviewBankEdit ? approvalForm : formState;
    const resolutionToSave = buildResolutionForSave(mode, formToSave, formOptions);
    if (!resolutionToSave) return false;

    try {
      savingResolution.current = true;
      setIsSavingResolution(true);
      setSaveError("");
      if (isEditingInWorkspace) retainDetail(editingResolutionId);
      const savedDraft = quickConversionSourceId && convertQuickExpense
        ? await convertQuickExpense(quickConversionSourceId, resolutionToSave)
        : persistResolution ? await persistResolution(resolutionToSave) : resolutionToSave;
      clearExpenseRecovery(recoveryKey);
      if (formToSave !== formState) setFormState(formToSave);
      let savedResolution = savedDraft;
      if (savedDraft.cardTransactionId && !next) {
        setFormOptions(current => ({ ...current, cardTransactions: current.cardTransactions.filter(c => c.id !== savedDraft.cardTransactionId) }));
        formOptionsRequest.current = null;
        setFormOptionsLoaded(false);
      }
      if (linkedBankIds(savedDraft).join() !== linkedBankIds(formEditingResolution).join()) {
        refreshBankSources();
      }
      if (quickConversionSourceId) setQuickConversionSourceId(null);
      if (keepOpen && mode === "draft") {
        setResolutions(current => [savedDraft, ...current.filter(r => r.id !== savedDraft.id)]);
        setEditingResolutionId(savedDraft.id);
        setFormState(createEditFormState(savedDraft));
        return true;
      }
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
      if (mode === "draft" && next) {
        let refreshed = formOptions;
        if (loadFormOptions) {
          try {
            refreshed = await loadFormOptions();
            formOptionsRequest.current = null;
            setFormOptionsLoaded(true);
          } catch {
            retainActionResult(savedDraft, "임시저장했습니다. 다음 거래를 불러오지 못해 작성을 종료했습니다.");
            savingResolution.current = false;
            closeResolutionForm();
            return true;
          }
        }
        const used = new Set(linkedBankIds(savedDraft));
        const banks = refreshed.bankTransactions.filter(t => !used.has(t.id) && !t.linkedResolutionId && t.withdrawalAmount > 0);
        const cards = refreshed.cardTransactions.filter(t => t.id !== savedDraft.cardTransactionId);
        setFormOptions({ ...refreshed, bankTransactions: banks, cardTransactions: cards });
        const nextBank = used.size ? banks[0] : undefined;
        const nextCard = savedDraft.cardTransactionId ? cards[0] : undefined;
        const nextNo = getNextResolutionNoForLoadedPage([...resolutions, savedDraft], refreshed.nextResolutionNo);
        setResolutions(current => [savedDraft, ...current.filter(r => r.id !== savedDraft.id)]);
        setEditingResolutionId(null);
        setSourceReview(false);
        setEntrySource("");
        setVendorRegistrationNotice("");
        setQuick(true);
        setEvidenceUploadError("");
        expenseDetailSelectionRef.current = "AUTO";
        const fresh = createFormState(nextNo, undefined, currentUserName);
        if (nextBank) {
          setFormState({ ...createBankTransactionDraftFormState(nextBank, nextNo, currentUserName),
            postApprovalReason: "통장 출금내역을 확인하여 사후결의함." });
        } else if (nextCard) {
          setFormState({ ...fresh, quickExpenseCategory: "기타" });
          updateFormValue("cardTransactionId", nextCard.id, cards);
        } else setFormState(quickManualForm(fresh));
        return true;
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
      const labels = { REQUEST: "승인요청을 보냈어.", APPROVE: result.data.approvalStatus === "승인완료" ? approvalOutcome([result.data]) : "승인했어.", REJECT: "반려했어.", CANCEL: "승인을 취소했어." };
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
    const resolution = findDocument(id);
    if (resolution?.currentApprover) return runApprovalTransition(resolution, "APPROVE", currentUserName);
    return false;
  }

  async function requestApproval(id: string) {
    const resolution = findDocument(id);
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
    const resolution = findDocument(id);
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

    const resolution = findDocument(rejectionForm.resolutionId);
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

    const resolution = findDocument(paymentTargetId);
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

    const resolution = findDocument(paymentTargetId);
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

  function createPrintRecord(id: string, printPurpose: PrintRecordItem["printPurpose"]) {
    setResolutions((current) => {
      const document = current.find((resolution) => resolution.id === id);
      if (!isExpenseResolutionDocument(document)) return current;
      const existingPrintCount = document.printRecords.length;
      const printNo = `PRINT-2026-${String(existingPrintCount + 1).padStart(4, "0")}`;
      const printedAt = "2026-07-03 10:10";
      const actionLabel = printPurpose === "미리보기" ? "출력 미리보기" : "보관용 PDF 생성";
      const actionType: ExpenseResolutionHistoryActionType = printPurpose === "미리보기" ? "PRINTED" : "ARCHIVED";

      return current.map((resolution) =>
        resolution.id === id && isExpenseResolutionDocument(resolution)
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

  function navigateList(page: number, query = initialListPage?.query ?? "", changes: Partial<ExpenseResolutionListRequest> = {}) {
    if (!initialListPage) return;
    const next = { month: monthFilter, sort: sortOrder, scope: initialListPage.scope, submittedOnly, attention, project, ...changes };
    startListNavigation(() => router.push(expenseResolutionListHref(
      page, query, next.month, next.sort, next.scope, next.submittedOnly, next.attention, next.project,
    )));
  }

  function toggleAttention(value: ExpenseResolutionAttention) {
    const next = attention === value ? undefined : value;
    if (!initialListPage) setLocalAttention(next);
    else navigateList(1, searchQuery, { attention: next });
  }

  function refreshBankSources() {
    withdrawals.refresh();
    formOptionsRequest.current = null;
    setFormOptionsLoaded(false);
  }

  function changeListScope(tab: ResolutionTabKey) {
    const scope = tab === "actionable" || tab === "mine" || tab === "processed" ? tab : undefined;
    if (initialListPage && (initialWithdrawalsOpen || scope !== initialListPage.scope)) {
      if (!initialWithdrawalsOpen) withdrawals.setOpen(false);
      navigateList(1, searchQuery, { scope, submittedOnly: scope === "mine" && submittedOnly });
    } else {
      withdrawals.setOpen(false);
      setActiveTab(tab);
      if (tab !== "mine") setLocalSubmittedOnly(false);
    }
  }

  function changeSubmissionFilter(checked: boolean) {
    if (initialListPage) navigateList(1, searchQuery, { submittedOnly: checked });
    else setLocalSubmittedOnly(checked);
  }

  function submitListSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (initialListPage) navigateList(1, searchQuery);
  }

  function changeResolutionMonth(value: string) {
    const month = normalizeFinanceMonth(value);
    setMonthFilter(month);
    if (initialListPage) navigateList(1, searchQuery, { month });
  }

  function changeProject(next?: string) {
    setDraftSelection({ checked: [] });
    if (!initialListPage) setLocalProject(next);
    else navigateList(1, searchQuery, { project: next });
  }

  function toggleSort(field: "expense_date" | "subject" | "vendor" | "project") {
    const nextSort: ExpenseResolutionSort = sortOrder === `${field}_asc` ? `${field}_desc` : `${field}_asc`;
    setSortOrder(nextSort);
    if (initialListPage) navigateList(1, searchQuery, { sort: nextSort });
  }

  function nameSortButton(field: "subject" | "vendor" | "project", label: string) {
    const active = sortOrder.startsWith(field);
    const ascending = sortOrder === `${field}_asc`;
    return <button type="button" disabled={isListNavigationPending} onClick={() => toggleSort(field)}
      className={`inline-flex items-center gap-0.5 whitespace-nowrap hover:underline ${active ? "text-blue-800" : ""}`}
      aria-label={`${label} ${ascending ? "내림차순" : "오름차순"}으로 정렬`}>
      {label}{active ? <span aria-hidden="true">{ascending ? "↑" : "↓"}</span> : <ArrowDownUp aria-hidden="true" className="size-3" />}
    </button>;
  }

  const editor = isFormOpen ? (
    <ExpenseResolutionCreateModal
      key={formState.resolutionNo}
      assistant={{
        quick, setQuick, options: formOptions, rawForm, recoveryKey, favoriteKey: preferenceKey + ":favorites",
        locked: Boolean(entrySource || editingResolutionId), chooseSource: chooseEntrySource,
        validation: sourceApprovalError, replace: (form, restoreQuick) => {
          expenseDetailSelectionRef.current = "MANUAL";
          setSaveError("");
          setFormState(form);
          if (restoreQuick !== undefined) setQuick(restoreQuick);
        },
        saveNext: !editingResolutionId && !quickConversionSourceId ? () => saveResolution("draft", false, true) : undefined,
      }}
      batchImportError={batchImportError}
      batchImportFileName={batchImportFileName}
      batchImportResult={batchImportResult}
      evidenceUploadError={evidenceUploadError}
      vendorRegistrationNotice={vendorRegistrationNotice}
      evidenceOcrProgress={evidenceOcrProgress}
      batchSummary={formBatchSummary}
      budgetSnapshot={formBudgetSnapshot}
      hasOfficialBudget={hasOfficialFormBudget}
      savedBankBudget={Boolean(hasOfficialFormBudget && !suggestedBudget && !quick && bankIds.size && !formState.approvalDocumentId
        && formState.expenseKind === "BANK_POST_APPROVAL" && formState.resolutionType === "SINGLE"
        && formEditingResolution?.budgetId && formEditingResolution.budgetId === formBudgetSnapshot.budgetId
        && formEditingResolution.expenseDetailId && formEditingResolution.expenseDetailId === formState.expenseDetailId
        && formEditingResolution.approvalStatus === "작성중" && formEditingResolution.expenseKind === "BANK_POST_APPROVAL")}
      automaticBudget={suggestedBudgetForm && suggestedBudget ? { form: suggestedBudgetForm, snapshot: suggestedBudget } : undefined}
      debitPreview={formState.expenseKind === "BANK_POST_APPROVAL" && formState.resolutionType === "SINGLE"
        && bankIds.size === 1 && (!editingResolutionId || formEditingResolution)
        ? authorDebitPreview(previewDebit, viewer, formEditingResolution, {
          bankId: [...bankIds][0], amount: formTotalAmount, title: accountTitle, month: formState.budgetPeriod + "-01",
          budgetId: formBudgetSnapshot.budgetId, detailId: formState.expenseDetailId || undefined,
        }) : null}
      budgetLinkPanel={showBudgetLinkPanel ? <ExpenseBudgetLinkPanel budgetSnapshot={suggestedBudget || formBudgetSnapshot}
        proposed={suggestedBudgetForm || undefined} hasOfficialBudget={hasOfficialFormBudget}
        focusOnOpen={editingBudgetLink} form={formState} details={formOptions.expenseDetails} profiles={budgetProfiles} onReasonChange={(value) => updateFormValue("budgetOverReason", value)} onLink={(detail) => {
        expenseDetailSelectionRef.current = "MANUAL";
        setFormState((current) => ({
          ...current,
          budgetItem: detail.budgetItem,
          budgetRecommendation: null,
          expenseDetailId: detail.id,
          operationExpenseDetail: detail.name,
          accountAllocations: current.accountAllocations.map((allocation) => ({ ...allocation,
            accountTitle: suggestedBudgetForm && suggestedBudgetForm.expenseDetailId === detail.id
              ? suggestedBudgetForm.accountAllocations[0].accountTitle : detailAccount(detail), budgetItem: detail.budgetItem })),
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
      canRequestApproval={!viewer || !formEditingResolution?.authorization?.author_user_id || formEditingResolution.authorization.author_user_id === viewer.user_id}
      writerRoute={viewer?.expense_writer_route ?? undefined}
      canRestoreHistorical={canManageAccounting(viewer?.permissions)}
      editingApprovalStatus={formEditingResolution?.approvalStatus}
      initialEditSection={editingSection}
      sourceApprovalError={sourceReview ? sourceApprovalError : undefined}
      isEditing={Boolean(editingResolutionId)}
      isQuickConversion={Boolean(quickConversionSourceId)}
      isEvidenceUploading={isEvidenceUploading}
      saveError={saveError}
      isSaving={isSavingResolution}
      isBudgetLoading={isFormBudgetLoading}
      budgetError={activeFormBudget?.error}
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
      buildDocumentPreview={(form) => buildResolutionForSave("preview", form, formOptions) || undefined}
      onRequestApproval={async () => { await saveResolution("approval-request"); }}
      refreshProfiles={async () => {
        if (loadBudgetProfiles) setFormBudget({period: formBudgetPeriod, profiles: await loadBudgetProfiles(formBudgetPeriod)});
      }}
      editingId={editingResolutionId ?? undefined}
      onSaveForFunding={() => saveResolution("draft", true)}
      onSaveDraft={() => saveResolution("draft")}
      onUploadEvidenceFiles={uploadEvidenceFiles}
      settlementDifference={settlementDifference}
      totalAmount={effectiveFormTotalAmount}
      accountAllocationTotal={accountAllocationTotal}
    />
  ) : null;

  const canAmendSelectedReview = Boolean(amendAccountingReview && selectedDetail && canAmendExpenseAccountingReview(selectedDetail, viewer));
  const selectedBudget = selectedDetail?.id === detailBudget?.id ? detailBudget : undefined;
  const selectedBudgetError = selectedBudget ? selectedBudget.budgetError : budgetDataError;
  const automaticDetailBudget = selectedBudget?.automaticBudget;
  const submissionBudget = automaticDetailBudget ?? (selectedDetail?.budgetId ? selectedDetail.budgetSnapshot : undefined);
  const paidDraft = selectedDetail?.expenseKind === "BANK_POST_APPROVAL" && selectedDetail.budgetId
    && selectedDetail.expenseDetailId && !selectedDetail.approvalDocumentId && linkedBankIds(selectedDetail).length > 0;
  const draftSubmission = selectedDetail?.approvalStatus === "작성중" && selectedDetail.resolutionType === "SINGLE"
    && (selectedDetail.expenseKind === "BANK_POST_APPROVAL" || linkedBankIds(selectedDetail).length > 0)
    ? {
      automaticBudgetItem: automaticDetailBudget?.budgetItem,
      blockReason: selectedBudgetError
        || (!automaticDetailBudget && selectedBudgetLinkProblem ? "공식 예산 귀속을 확인해 주세요." : undefined)
        || ((submissionBudget?.annualRemainingAmount ?? submissionBudget?.remainingBudgetAmount ?? 0) < 0
          && !paidDraft && !selectedDetail.budgetOverReason?.trim() ? "예산 예상 잔액이 부족합니다." : undefined)
        || (!linkedBankIds(selectedDetail).length ? "통장 출금거래를 연결해 주세요." : undefined)
        || validateSavedExpenseResolution(selectedDetail).errors[0]
        || (selectedDetail.expenseKind === "BANK_POST_APPROVAL" && !selectedDetail.postApprovalReason?.trim() ? "사후결의 사유를 입력해 주세요." : undefined)
        || (selectedDetail.creationSource === "DIRECT" && !selectedDetail.approvalSkipReason?.trim() ? "기안 생략 사유를 입력해 주세요." : undefined),
    } : undefined;
  const reviewBudget = selectedDetail?.resolutionType === "SINGLE" && canEditResolution(selectedDetail) && (
    (!automaticDetailBudget && Boolean(selectedBudgetLinkProblem))
    || (!paidDraft && listScope === "actionable" && !automaticDetailBudget && selectedDetail.approvalStatus === "작성중" && matchesExpenseResolutionAttention(selectedDetail, "budget"))
  );
  const saveSelectedCorrection = canAmendSelectedReview ? amendAccountingReview : correctApprovedResolution;
  const editSelectedResolution = selectedDetail && canEditResolution(selectedDetail)
    ? (section?: ExpenseResolutionEditSection) => { void openEditWorkspace(selectedDetail, false, section); }
    : undefined;

  return (
    <BudgetProfilesContext.Provider value={budgetProfiles}>
    <div className={styles.management}>
    <ErpShell
      userLabel={currentUserName}
      activeDetailLabel="지출결의서 관리"
      activeLabel="회계·자금"
      activeWorkspaceLabel="지출결의"
      fitDesktopViewport
      onQuickMenuSelect={(label) => {
        if (label === "지출결의 작성") {
          void openCreateModal(undefined, true);
        }
      }}
    >
      <div className="mx-auto flex max-w-[1800px] flex-col gap-3">
        {draftRequest && <Suspense fallback={<p role="status">상신 화면을 여는 중…</p>}>
          <DraftSubmissionDialog request={draftRequest} onClose={closeDraftReview} onPending={rememberPending} />
        </Suspense>}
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
          <h1 className="text-xl font-black tracking-tight sm:text-2xl">지출결의서 관리</h1>
          <div className="flex flex-wrap items-center gap-2" inert={savingWithdrawals}>
            {reviewAvailable && <Link className="rounded-md px-3 py-2 text-sm font-semibold text-[#23466e] hover:bg-blue-50" href="/finance/expense-followup" prefetch={false}>사후검토·환수</Link>}
            <details className="group relative">
              <summary className="flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                더보기 <ChevronDown aria-hidden="true" className="size-4" />
              </summary>
              <div className="absolute right-0 z-20 mt-1 grid w-56 gap-1 rounded-xl border border-[var(--color-soft-border)] bg-white p-2 text-sm shadow-md">
                <button className="rounded-md px-3 py-2 text-left font-semibold hover:bg-blue-50 disabled:opacity-50" disabled={isFormOptionsLoading || isEditingInWorkspace} onClick={openExcelImportModal} type="button">엑셀 가져오기</button>
                <Link className="rounded-md px-3 py-2 font-semibold hover:bg-blue-50" prefetch={false} href="/basic-info/operating-guide">운영비 사용 매뉴얼</Link>
                <button className="rounded-md px-3 py-2 text-left font-semibold hover:bg-blue-50" onClick={() => setIsOperatingBudgetPrintOpen(true)} type="button">운영비 예산표 출력</button>
                {viewer?.active && canManageAccounting(viewer.permissions) && <Link className="rounded-md px-3 py-2 font-semibold hover:bg-blue-50" prefetch={false} href="/finance/expense-vouchers">지출결의 전표 검증</Link>}
                {canManageAccounting(viewer?.permissions) ? <Link className="rounded-md px-3 py-2 font-semibold hover:bg-blue-50" href="/finance/expense-authorizations">작성자·결재선 계정 연결</Link> : null}
              </div>
            </details>
            <Button variant="outline" className="h-9 rounded-lg" title="일반·프로젝트 일괄 작성" disabled={isFormOptionsLoading || isEditingInWorkspace} onClick={() => void openCreateModal()}>
              <FilePlus2 className="size-4" />
              {isFormOptionsLoading ? "작성 정보 불러오는 중" : "지출결의 작성"}
            </Button>
            <Button className="h-9 rounded-lg" disabled={isFormOptionsLoading || isEditingInWorkspace} onClick={() => void openCreateModal(undefined, true)}>
              간편 지출결의 작성
            </Button>
          </div>
        </header>
        </div>

        <div ref={workspaceRef} className={`${styles.workspace} grid min-w-0 xl:h-[max(26rem,calc(100dvh_-_var(--expense-resolution-workspace-top,13rem)_-_1.5rem))] xl:grid-rows-[minmax(0,1fr)]`}>
          <section id="expense-resolution-list" aria-label="지출결의서 검색 및 목록" className={`${styles.listPane} min-h-0 min-w-0 flex-col overflow-hidden bg-white ${withdrawals.open ? "flex col-span-full" : selectedDetail ? "hidden xl:flex" : "flex"}`}>
            <fieldset className="flex min-h-0 min-w-0 flex-1 flex-col" disabled={isEditingInWorkspace}>
              <div aria-label="결의서 보기 범위" className={styles.tabs} role="group" inert={savingWithdrawals}>
                <button aria-pressed={listScope === "actionable"} disabled={isListNavigationPending} onClick={() => changeListScope("actionable")} type="button">처리할 일</button>
                <button aria-pressed={!withdrawals.open && listScope !== "actionable"} disabled={isListNavigationPending} onClick={() => changeListScope("all")} type="button">전체 결의서</button>
                <button aria-pressed={withdrawals.open} disabled={isListNavigationPending || isFormOptionsLoading} onClick={() => {
                  cancelPendingDetail();
                  setSelectedDetailId(null);
                  setSaveError("");
                  if (!withdrawals.open) startFinanceTask("withdrawals");
                  withdrawals.setOpen(true);
                }} type="button">결의서 미연결 출금 <span className="ml-1 rounded-md bg-[var(--color-morning-tint)] px-1.5 py-0.5 text-xs tabular-nums text-[var(--color-deep-cobalt)]">{withdrawals.failed ? "조회 실패" : withdrawals.total === undefined ? "…" : `${withdrawals.total.toLocaleString("ko-KR")}건`}</span></button>
              </div>
            {withdrawals.open ? <>
              <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-sm font-semibold" inert={savingWithdrawals}>
                <Link className="inline-flex items-center gap-1 rounded-md border bg-white px-3 py-1.5" href="/finance/bank-transactions/upload"><Upload aria-hidden="true" className="size-4" />은행 거래 업로드</Link>
                {canPrepareBankDraftSubmissions(viewer) ? <Link className="underline" href="/finance/expense-authorizations#bank-draft-preparation-title">상신 준비</Link> : null}
                <Link className="underline" href="/finance/expense-resolutions/bank-draft-manifest">통장거래 작성 예정표</Link>
              </div>
              <Suspense fallback={<p role="status" className="p-6">출금내역을 준비하는 중…</p>}>
              <ExpenseWithdrawals pending={withdrawals} busy={isFormOptionsLoading || isListNavigationPending}
              draftOptions={allFormOptions} loadDraftOptions={loadFormOptions ? loadWithdrawalDraftOptions : undefined}
              onDraft={openCreateModal} onStart={() => { startFinanceTask("drafts"); setSavingWithdrawals(true); }}
              onSave={saveSelectedWithdrawal} onFinish={finishWithdrawalDrafts} />
              </Suspense>
            </> : <>
            <div className="max-h-[55%] shrink-0 space-y-2.5 overflow-y-auto px-3 py-3">
              <div role="group" aria-label="확인할 결의서" className="flex flex-wrap gap-1.5 [&_button]:px-2 [&_button]:text-xs">
                <Button aria-pressed={mineScope} disabled={isListNavigationPending} onClick={() => changeListScope(mineScope ? "all" : "mine")} size="sm" type="button" variant={mineScope ? "default" : "outline"}>내 작성문서</Button>
                {expenseResolutionAttentionOptions.map(({ value, label }) => value === "accounting" && !canManageAccounting(viewer?.permissions) && attention !== value ? null : (
                  <Button key={value} aria-pressed={attention === value} disabled={isListNavigationPending}
                    onClick={() => toggleAttention(value)} size="sm" type="button" variant={attention === value ? "default" : "outline"}>
                    {label}
                  </Button>
                ))}
              </div>
              {mineScope ? <label className="inline-flex items-center gap-2 text-sm font-semibold">
                <input checked={submittedOnly} disabled={isListNavigationPending} onChange={event => changeSubmissionFilter(event.target.checked)} type="checkbox" />상신 이력 있음
              </label> : null}
              <form className={styles.listSearch} onSubmit={submitListSearch}>
                <label>
                  <Search aria-hidden="true" className="size-4 shrink-0" />
                  <input aria-label="지출결의서 검색" onChange={(event) => setSearchQuery(event.target.value)} placeholder="결의서번호, 건명, 거래처, 프로젝트" value={searchQuery} />
                </label>
                <input aria-label="지출결의 실제 지출월" onChange={(event) => changeResolutionMonth(event.target.value)} type="month" value={monthFilter} />
                <ResolutionProjectFilter rows={resolutions} value={project} disabled={isListNavigationPending} onChange={changeProject} />
                <button className={styles.projectSort} type="button" disabled={isListNavigationPending} onClick={() => toggleSort("project")}
                  aria-label={sortOrder === "project_asc" ? "프로젝트명 내림차순으로 정렬" : "프로젝트명 오름차순으로 정렬"}>
                  {sortOrder === "project_asc" ? "↑" : sortOrder === "project_desc" ? "↓" : <ArrowDownUp aria-hidden="true" className="size-4" />}
                </button>
                <button disabled={isListNavigationPending} type="submit">검색</button>
              </form>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <details className="w-full" onToggle={event => { if (event.currentTarget.open) setFiltersOpened(true); }}>
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-bold [&::-webkit-details-marker]:hidden"><SlidersHorizontal aria-hidden="true" className="size-3.5" /> 상세필터{activeFilterCount ? ` ${activeFilterCount}` : ""}</summary>
                  {filtersOpened && <Suspense fallback={<p role="status">상세필터를 여는 중…</p>}>
                    <ResolutionFilters filters={filters} onChange={next => { setFilters(next); setDraftSelection({ checked: [] }); }} legacySmallExpenseCount={legacySmallExpenseCount} />
                  </Suspense>}
                  <label className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                    추가 보기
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
                <p aria-live="polite">{formatFinanceMonth(monthFilter)} · {activeTabItem.label} {initialListPage?.total ?? visibleResolutions.length}건{initialListPage ? ` · ${initialListPage.page}/${initialListPage.totalPages} 페이지` : ""}</p>
                <button className="inline-flex items-center gap-1 font-semibold hover:underline" onClick={exportVisibleExpenseResolutions} type="button"><FileSpreadsheet aria-hidden="true" className="size-3.5" /> {initialListPage ? "현재 페이지 엑셀" : "엑셀"}</button>
                {initialListPage && ((activeTab !== listScope) || activeFilterCount > 0) ? <p className="w-full">{showDraftActions ? "검색 결과 전체 선택에도 상세필터를 적용합니다." : "상태와 상세필터는 현재 페이지에 적용돼."}</p> : null}
                {monthFilter ? <p className="w-full">실제 지출일이 없는 결의서는 월 검색에서 제외돼.</p> : null}
              </div>
            </div>
            {drafts && initialListPage && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-blue-50/60 px-3 py-2 text-xs font-semibold text-blue-950">
              <Suspense fallback={<span role="status">상신 대상을 불러오는 중…</span>}>
                <DraftSelectionBar key={JSON.stringify(filters)} selection={drafts} rows={visibleResolutions} page={initialListPage}
                  filters={filters} value={draftSelection} update={setDraftSelection} onReview={setDraftRequest} />
              </Suspense>
              {pendingIds.length > 0 && <div className="flex w-full flex-wrap items-center gap-2 text-blue-900">
                <button type="button" className="underline" disabled={draftBusy} onClick={() => setDraftRequest({
                  search: { sort: initialListPage.sort, query: "", month: "" }, filters: {}, selectedIds: pendingIds, resume: true,
                })}>예산변경 후 다시 검증 {pendingIds.length}건</button>
                <button type="button" disabled={draftBusy} onClick={() => rememberPending([])}>기억한 목록 지우기</button>
              </div>}
              {unappliedSearch && <p className="w-full text-amber-800">변경한 검색어를 먼저 검색해 주세요.</p>}
            </div>}
            <div ref={listViewport} onScroll={event => { listScrollTop.current = event.currentTarget.scrollTop; }} aria-busy={isListNavigationPending} className="max-h-[calc(100dvh-21rem)] min-h-36 flex-1 overflow-auto xl:max-h-none xl:min-h-0">
              <table aria-label="지출결의서 목록" className={`${styles.list} w-full table-fixed border-collapse text-left text-sm`}>
                <thead className="sticky top-0 z-[1] bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]">
                  <tr>
                    <th aria-sort={sortOrder === "expense_date_asc" ? "ascending" : sortOrder === "expense_date_desc" ? "descending" : "none"} className={`${drafts ? styles.draftDate : "w-[23%]"} px-2 py-2.5 sm:px-3`} scope="col">
                      <button aria-label={sortOrder === "expense_date_asc" ? "실제 지출일 최신순으로 정렬" : "실제 지출일 오래된순으로 정렬"} className="inline-flex items-center gap-1 hover:underline" disabled={isListNavigationPending} onClick={() => toggleSort("expense_date")} type="button">지출일 <ArrowDownUp aria-hidden="true" className="size-3" /></button>
                    </th>
                    <th className="px-2 py-2.5 sm:px-3" scope="col"
                      aria-sort={sortOrder.startsWith("subject_") || sortOrder.startsWith("vendor_") ? (sortOrder.endsWith("_asc") ? "ascending" : "descending") : "none"}>
                      <div className="flex flex-wrap items-center gap-x-1">
                        {nameSortButton("subject", "건명")}<span aria-hidden="true">/</span>{nameSortButton("vendor", "거래처")}
                      </div>
                    </th>
                    <th className={styles.projectColumn} scope="col" aria-sort={sortOrder === "project_asc" ? "ascending" : sortOrder === "project_desc" ? "descending" : "none"}>
                      {nameSortButton("project", "프로젝트")}
                    </th>
                    <th className="w-[24%] px-2 py-2.5 text-right sm:px-3" scope="col">{accountingView ? "금액 · 회계" : "금액"}</th>
                    <th className="w-[20%] px-1 py-2.5 text-center" scope="col">결재상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-soft-border)]">
                  {visibleResolutions.length === 0 ? <tr><td className="p-8 text-center text-sm text-[var(--color-stone)]" colSpan={5}>{listScope === "actionable" ? "현재 조건에 해당하는 처리할 일이 없습니다." : processedScope ? "조건에 맞는 내 승인·반려 이력이 없어." : mineScope ? "조건에 맞는 내 작성문서가 없어." : resolutions.length || initialListPage?.query || monthFilter || project !== undefined || activeFilterCount ? "검색 조건에 맞는 지출결의서가 없어." : "등록된 지출결의서가 없습니다. 상단의 지출결의 작성 버튼으로 첫 결의서를 등록해주세요."}</td></tr> : null}
                  <ResolutionRows visibleResolutions={visibleResolutions} selectedDetailId={selectedDetailId}
                    drafts={drafts} accounting={accountingView ? initialListPage?.accountingLabels ?? {} : undefined}
                    actionableScope={listScope === "actionable"} viewer={viewer} processedScope={processedScope} decisions={initialListPage?.myDecisions} openDetailModal={openListDetail} />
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
          {!withdrawals.open && <ExpenseResolutionSplitter />}
          {!withdrawals.open && <div aria-label="선택한 지출결의서" className="min-h-0 min-w-0">
      {selectedDetail && !(sourceReview && isFormOpen) ? (
        <Suspense fallback={<p role="status" className="p-4">결의서 상세를 여는 중…</p>}>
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
          isEditLoading={isFormOptionsLoading || Boolean(pendingDetailId)}
          workspace
          onPrevious={previousResolution ? () => { void openDetailModal(previousResolution.id); } : undefined}
          onNext={nextResolution ? () => { void openDetailModal(nextResolution.id); } : undefined}
          onOpenEvidence={createEvidenceDownloadUrl ? openDetailEvidence : undefined}
          canRequestApproval={!viewer || (viewer.active && selectedDetail.authorization?.author_user_id === viewer.user_id)}
          actionError={saveError || undefined}
          accountingHref={canManageAccounting(viewer?.permissions) ? selectedDetail.workflowTransactionId ? "/finance"
            : `/finance/expense-vouchers?q=${encodeURIComponent(selectedDetail.resolutionNo)}` : undefined}
          actionSuccess={actionSuccess?.id === selectedDetail.id ? actionSuccess : undefined}
          accountLinkAction={autoLinkAccounts && !getExpenseAuthorizationReadiness(selectedDetail).ready && canAutoLinkExpenseAccounts(selectedDetail, viewer) ? (
            <Button className="rounded-full" disabled={Boolean(linkingAccountId)} onClick={() => { void linkExpenseAccounts(selectedDetail); }} type="button">
              {linkingAccountId === selectedDetail.id ? "계정 연결 중…" : "계정 자동 연결"}
            </Button>
          ) : undefined}
          onReviewBudget={reviewBudget ? () => void openEditWorkspace(selectedDetail, true) : undefined}
          budgetDataError={selectedBudgetError}
          draftSubmission={draftSubmission}
          canApprove={isCurrentUserApprover(selectedDetail, viewer)}
          loadCorrectionOptions={canAmendSelectedReview ? loadAccountingReviewOptions : canManageAccounting(viewer?.permissions) ? loadCorrectionOptions : undefined}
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
          onCancelApproval={!viewer || canManageAccounting(viewer.permissions) ? () => cancelApproval(selectedDetail.id) : undefined}
          onCreateFactConfirmation={isLegacySmallExpenseResolution(selectedDetail) ? undefined : (detailItem) => { setFactConfirmationTarget({ detailItem, resolution: selectedDetail }); }}
          onDelete={deleteResolution && !isLegacySmallExpenseResolution(selectedDetail) && (!viewer || canDeleteExpense(selectedDetail, viewer)) ? () => removeResolution(selectedDetail.id) : undefined}
          onEdit={editSelectedResolution}
          onPrintArchive={() => openArchivePrint(selectedDetail)}
          onPrintPreview={() => openPrintPreview(selectedDetail.id, "미리보기")}
          onProcessPayment={!selectedDetail.workflowTransactionId && (!viewer || hasAccountingPermission(viewer, "PAY")) ? () => openPaymentModal(selectedDetail) : undefined}
          onReject={() => rejectResolution(selectedDetail.id)}
          onRequestApproval={() => requestApproval(selectedDetail.id)}
          resolution={selectedDetail}
          voucherHref={`/finance?resolutionId=${selectedDetail.id}`}
        />
        )}
        </ExpenseAccountSubjectGuide>
        </Suspense>
      ) : null}
            {!selectedDetail ? <p className="hidden h-full min-h-64 place-items-center bg-[var(--color-cloud-veil)] p-6 text-sm text-[var(--color-stone)] xl:grid">{pendingDetailId ? "결의서 상세를 불러오는 중…" : "목록에서 지출결의서를 선택해줘."}</p> : null}
          </div>}
        </div>
      </div>

      {editor}


      {factConfirmationTarget ? <ExpenseFactConfirmationModal actorLabel={currentUserName} deleteConfirmation={deleteFactConfirmation} detailItem={factConfirmationTarget.detailItem} listConfirmations={listFactConfirmations} onClose={() => setFactConfirmationTarget(null)} onSave={saveFactConfirmation} onUploadSupportingFile={uploadFactSupportingFile} resolution={factConfirmationTarget.resolution} /> : null}

      <Suspense fallback={<p role="status" className="fixed inset-0 z-[70] grid place-items-center bg-white/80">처리 창을 준비하는 중…</p>}>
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

        {printWarning ? (
          <PrintValidationWarningModal
            onCancel={() => setPrintWarning(null)}
            onContinue={continuePrintAfterWarning}
            onEdit={printWarningResolution && !isLegacySmallExpenseResolution(printWarningResolution) ? editPrintWarningResolution : undefined}
            warnings={printWarning.warnings}
          />
        ) : null}
      </Suspense>

      {printPreviewTarget ? (
        <ExpenseResolutionPrintPreviewModal
          createEvidenceDownloadUrl={createEvidenceDownloadUrl}
          onClose={() => setPrintPreviewTargetId(null)}
          resolution={printPreviewTarget}
        />
      ) : null}

      {isOperatingBudgetPrintOpen ? (
        <OperatingBudgetPrintModal budgetProfiles={initialBudgetProfiles} loadOperatingPrint={loadOperatingPrint} onClose={() => setIsOperatingBudgetPrintOpen(false)} />
      ) : null}
    </ErpShell>
    </div>
    </BudgetProfilesContext.Provider>
  );
}
