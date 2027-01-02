"use client";

import { HelpTrigger } from "@/app/help/trigger";
import { OutingPicker } from "@/features/attendance/outing-picker";
import { AccountAllocationEditor, SingleExpenseItemsEditor } from "./expense-allocation-editors";
import { ExpenseEntryRecovery } from "./expense-entry-recovery";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { finishFinanceTask } from "./finance-timing";
import { ExpenseProjectSelect as ProjectSelect } from "./expense-project-select";
import { projectBudgetLabel, projectYear } from "./expense-project";
import type { ExpenseResolutionListItem } from "./expense-resolution-list";
import { cardMethods } from "./expense-tax";

import { ChevronDown, FileSpreadsheet, X } from "lucide-react";
import type { ChangeEvent, ReactNode } from "react";
import { lazy, Suspense, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ApprovalDocumentCandidate } from "@/features/approval/approval-domain";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import type { ExpenseComplianceSettings, EvidenceKind, EvidenceStatus, ExpenseKind } from "./expense-compliance";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import { findCorporateCardMatchCandidates, isTaxiCardTransaction, type CorporateCardTransactionCandidate } from "./corporate-card-transaction";
import { evaluateDirectExpensePolicy } from "./direct-expense-policy";
import { calculateBatchEvidenceSettlement, findDuplicateEvidenceIds } from "./expense-batch-settlement";
import { isBudgetProfilePeriodKey, resolveBudgetProfile } from "./budget-profile-lookup";
import { getEmployeeAdvanceSourceFacts } from "./expense-advance-source";
import { ExpenseApprovalPolicyFields } from "./expense-approval-policy-fields";
import { directorAppointment, isIsoDay, seoulToday } from "@/features/approval/approval-effective-policy";
import { buildExpenseApprovalRoute, expenseApprovalRouteOptions, resolveBankPostApprovalRoute } from "./expense-approval-routing";
import { buildExpenseOcrFormSuggestions } from "./expense-ocr-form-suggestions";
import { expenseResolutionTypeOptions, formatExpenseResolutionAmount, type ExpenseResolutionType } from "./expense-resolution-data";
import { getResolutionSubject } from "./expense-resolution-display";
import type { EvidenceOcrJobProgress } from "./expense-evidence";
import type { ExpenseResolutionImportResult } from "./expense-resolution-import";
import type { ExecutionMethod, ExpenseBurdenType, ExpenseInputMethod, ExpenseTiming, ResolutionMode } from "./expense-resolution-domain";
import {
  accountTitleOptions,
  BudgetProfilesContext,
  BudgetRow,
  CollapsibleFormSection,
  ExpenseResolutionBasicEditFields,
  FormSection,
  QuestionChoiceGroup,
  TextareaInput,
  TextInput,
} from "./expense-resolution-fields";
import {
  approvalSkipReasons,
  legacyOperatingExpenseDetailOptions,
  paymentTargets,
  projectNameOptions,
  transactionEvidenceTypeOptions,
} from "./expense-resolution-options";
import {
  createAccountAllocation,
  createSingleExpenseItem,
  getExpenseBurdenLabel,
  getExpenseDateLabel,
  getExpenseInfoSummary,
  getPaymentTarget,
  getPaymentTargetHeaderSummary,
  getPaymentTargetSummary,
  maskAccountNumber,
  summarizeBatchItems,
  toNumber,
} from "./expense-resolution-calculations";
import { formatFileSize } from "./expense-resolution-attachments";
import { ExpenseResolutionPaperViewport } from "./expense-resolution-paper-viewport";
import { OcrValue } from "./expense-resolution-fields";
import {
  type AccountAllocation,
  type BatchExpenseItem,
  type BatchPaymentMode,
  type BudgetSnapshot,
  type EvidenceType,
  type ExpenseResolutionEditSection,
  type ManagedExpenseResolution,
  type PaymentMethod,
  type ResolutionFormState,
  type SingleExpenseItem,
  type VoucherCreationMode,
} from "./expense-resolution-types";

const expenseFieldClass = "h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm";
const expenseLabelClass = "grid gap-1 text-sm font-semibold";
const expenseHintClass = "text-xs font-bold text-[var(--color-stone)]";
const DraftDocument = lazy(() => import("./expense-resolution-paper-fields").then(module => ({ default: module.ExpenseResolutionDraftPaper })));
const BudgetInspector = lazy(() => import("./expense-budget-inspector").then(module => ({ default: module.ExpenseBudgetInspector })));

const BudgetPanel = lazy(() => import("./resolution-budget-panel"));
const ExpenseQuickEntry = lazy(() => import("./expense-quick-entry").then(module => ({ default: module.ExpenseQuickEntry })));
const BatchExpenseItemsSection = lazy(() => import("./expense-batch-item-editor"));
const SalaryField = lazy(() => import("./expense-salary-field"));

export function ExpenseResolutionCreateModal({
  assistant,
  editingId,
  refreshProfiles,
  onSaveForFunding,
  bankTransactionCandidates,
  cardTransactionCandidates,
  approvalDocuments,
  directExpenseSettings,
  expenseDetails,
  primaryAccounts,
  batchImportError,
  batchImportFileName,
  batchImportResult,
  evidenceOcrProgress,
  evidenceUploadError,
  vendorRegistrationNotice,
  batchSummary,
  budgetSnapshot,
  hasOfficialBudget,
  savedBankBudget,
  automaticBudget,
  budgetLinkPanel: standardBudgetPanel,
  debitPreview,
  formState,
  settlementCandidates,
  canRequestApproval,
  writerRoute,
  canRestoreHistorical = false,
  editingApprovalStatus,
  initialEditSection,
  sourceApprovalError,
  isEditing,
  isQuickConversion,
  isEvidenceUploading,
  onAddBatchItem,
  onAddSingleItem,
  onAddAccountAllocation,
  onAttachBatchEvidence,
  onBatchItemChange,
  onCancel: closeForm,
  onChange,
  onCopyBatchItem,
  onDeleteBatchItem,
  onDeleteSingleItem,
  onDeleteAccountAllocation,
  onDownloadBatchImportTemplate,
  onImportBatchExpenseFile,
  onApplyEvidenceOcr,
  onOpenEvidenceOriginal,
  buildDocumentPreview,
  onRemoveEvidenceFile,
  onRetryEvidenceFile,
  onReviewBatchBudget,
  onRequestApproval,
  onSaveDraft,
  onUploadEvidenceFiles,
  saveError,
  isSaving,
  isBudgetLoading,
  budgetError,
  settlementDifference,
  totalAmount,
  accountAllocationTotal,
  onSingleItemChange,
  onAccountAllocationChange,
}: {
  assistant: {
    quick: boolean; setQuick: (enabled: boolean) => void; options: ExpenseResolutionFormOptions;
    rawForm: ResolutionFormState; favoriteKey: string; recoveryKey: string; locked: boolean;
    chooseSource: (source: string) => void; validation: string;
    replace: (form: ResolutionFormState, restoreQuick?: boolean) => void;
    saveNext?: () => Promise<boolean | undefined>;
  };
  editingId?: string;
  refreshProfiles?: () => Promise<void>;
  onSaveForFunding?: () => Promise<boolean | undefined>;
  bankTransactionCandidates: BankTransactionResolutionCandidate[];
  cardTransactionCandidates: CorporateCardTransactionCandidate[];
  approvalDocuments: ApprovalDocumentCandidate[];
  directExpenseSettings: ExpenseComplianceSettings;
  expenseDetails: OperatingExpenseDetail[];
  primaryAccounts?: string[];
  batchImportError: string;
  batchImportFileName: string;
  batchImportResult: ExpenseResolutionImportResult | null;
  evidenceOcrProgress: Record<string, EvidenceOcrJobProgress>;
  evidenceUploadError: string;
  vendorRegistrationNotice: string;
  batchSummary: ReturnType<typeof summarizeBatchItems>;
  budgetSnapshot: BudgetSnapshot;
  hasOfficialBudget: boolean;
  savedBankBudget?: boolean;
  automaticBudget?: { form: ResolutionFormState; snapshot: BudgetSnapshot };
  budgetLinkPanel?: ReactNode;
  debitPreview?: ReactNode;
  formState: ResolutionFormState;
  settlementCandidates: ExpenseResolutionListItem[];
  canRequestApproval: boolean;
  writerRoute?: import("@/features/approval/approval-effective-policy").ExpenseWriterRoute;
  canRestoreHistorical?: boolean;
  editingApprovalStatus?: ManagedExpenseResolution["approvalStatus"];
  initialEditSection?: ExpenseResolutionEditSection;
  sourceApprovalError?: string;
  isEditing: boolean;
  isQuickConversion: boolean;
  isEvidenceUploading: boolean;
  onAddBatchItem: () => void;
  onAddSingleItem: () => void;
  onAddAccountAllocation: () => void;
  onAttachBatchEvidence: (itemNo: number, file: File) => void | Promise<void>;
  onBatchItemChange: (itemNo: number, key: keyof BatchExpenseItem, value: string) => void;
  onCancel: () => void;
  onChange: <K extends keyof ResolutionFormState>(key: K, value: ResolutionFormState[K]) => void;
  onCopyBatchItem: (itemNo: number) => void;
  onDeleteBatchItem: (itemNo: number) => void;
  onDeleteSingleItem: (id: string) => void;
  onDeleteAccountAllocation: (id: string) => void;
  onDownloadBatchImportTemplate: () => void;
  onImportBatchExpenseFile: (file: File) => void | Promise<void>;
  onApplyEvidenceOcr: (id: string) => void | Promise<void>;
  onOpenEvidenceOriginal: (storagePath: string) => void | Promise<void>;
  buildDocumentPreview: (form: ResolutionFormState) => ManagedExpenseResolution | undefined;
  onRemoveEvidenceFile: (id: string) => void | Promise<void>;
  onRetryEvidenceFile: (id: string) => void | Promise<void>;
  onReviewBatchBudget: (itemNo: number) => void;
  onRequestApproval: () => void | Promise<void>;
  onSaveDraft: () => boolean | undefined | Promise<boolean | undefined>;
  onUploadEvidenceFiles: (files: File[]) => number | Promise<number>;
  saveError: string;
  isSaving: boolean;
  isBudgetLoading?: boolean;
  budgetError?: string;
  settlementDifference: number;
  totalAmount: number;
  accountAllocationTotal: number;
  onSingleItemChange: (id: string, key: keyof SingleExpenseItem, value: string) => void;
  onAccountAllocationChange: (id: string, key: keyof AccountAllocation, value: string) => void;
}) {
  const { quick, setQuick } = assistant;
  const salary = formState.resolutionType === "SINGLE" && formState.accountAllocations.length === 1
    && formState.accountAllocations[0].accountTitle === "급여" && !formState.approvalDocumentId
    && formState.approvalRecordKind !== "HISTORICAL";
  const budgetLinkPanel = salary ? <Suspense fallback={<p>지급 대상자 확인 중…</p>}>
    <SalaryField form={assistant.rawForm} options={assistant.options} replace={assistant.replace} />
  </Suspense> : standardBudgetPanel;
  const flushRecovery = useRef<(() => void) | null>(null);
  function onCancel() {
    if (isSaving || isEvidenceUploading) return;
    flushRecovery.current?.();
    closeForm();
  }
  const budgetProfiles = useContext(BudgetProfilesContext);
  const reviewBudget = automaticBudget?.snapshot ?? budgetSnapshot;
  const sourceReview = sourceApprovalError !== undefined;
  const projectBudget = projectBudgetLabel(automaticBudget?.form ?? formState);
  const automaticBudgetShortage = Boolean(!projectBudget && automaticBudget && (reviewBudget.annualRemainingAmount ?? reviewBudget.remainingBudgetAmount) < 0);
  const budgetShortage = automaticBudgetShortage || (!projectBudget && formState.resolutionType === "SINGLE" && hasOfficialBudget &&
    !formState.approvalDocumentId && (reviewBudget.annualRemainingAmount ?? 0) < 0);
  const needsBudgetLink = Boolean(budgetLinkPanel && !hasOfficialBudget && !formState.budgetOverReason.trim() && !automaticBudget);
  const bankEdit = isEditing && formState.expenseKind === "BANK_POST_APPROVAL" && formState.resolutionType === "SINGLE";
  const deferShortage = budgetShortage && savedBankBudget;
  const approvalBlockReason = !canRequestApproval
    ? "연결된 작성자가 승인요청할 수 있습니다. 수정사항은 저장할 수 있습니다."
    : budgetShortage && !deferShortage ? "예상 잔액이 부족합니다. 예산항목과 집행금액을 확인해 주세요."
    : salary && (!formState.accountAllocations[0].salaryRecipientName || !hasOfficialBudget) ? "급여 지급 대상자와 귀속월을 확인해 주세요."
    : needsBudgetLink ? "승인요청 전에 공식 예산을 연결하거나 예산 외 집행 사유를 입력해 주세요."
    : sourceApprovalError || (bankEdit ? assistant.validation : undefined) || ((sourceReview || bankEdit) ? budgetError : undefined);
  const reviewStatus = approvalBlockReason ? "확인 필요" : deferShortage ? "상신 가능 · 최종결재 전 예산 조정" : "상신 가능";
  const today = seoulToday();
  const isBankPostApproval = formState.expenseKind === "BANK_POST_APPROVAL";
  const staff = formState.approvalRecordKind !== "HISTORICAL" && writerRoute
    && formState.author === (writerRoute.route === "DIRECTOR_FULL" ? writerRoute.alternateName : writerRoute.primaryName) ? writerRoute : undefined;
  const route = staff ? staff.route : isBankPostApproval ? resolveBankPostApprovalRoute(formState.approvalRoute, formState.author) : formState.approvalRoute;
  const approvalReferenceDate = formState.approvalRecordKind === "HISTORICAL" ? formState.originalApprovalDate ?? "" : today;
  const selectedApprovalRoute = isIsoDay(approvalReferenceDate) && approvalReferenceDate <= today
    ? buildExpenseApprovalRoute(route, approvalReferenceDate, staff)
    : undefined;
  const detailsByName = useMemo(() => {
    const byName = new Map<string, OperatingExpenseDetail>();
    for (const detail of expenseDetails) if (!byName.has(detail.name)) byName.set(detail.name, detail);
    return byName;
  }, [expenseDetails]);
  const operatingExpenseDetailOptions = useMemo(() => detailsByName.size
    ? Array.from(new Set([...detailsByName.keys(), formState.operationExpenseDetail].filter(Boolean)))
    : legacyOperatingExpenseDetailOptions, [detailsByName, formState.operationExpenseDetail]);
  const chartDetails = useMemo(() => expenseDetails.filter(detail => detail.accountTitle), [expenseDetails]);
  const accountNames = useMemo(() => [...(primaryAccounts ?? []).filter(a => !primaryAccounts?.includes("급여")
    || !["조합장 급여", "사무장 급여", "사무직원 급여"].includes(a)), ...chartDetails.map(d => d.accountTitle!)], [primaryAccounts, chartDetails]);
  const allAccounts = useMemo(() => Array.from(new Set([...accountNames, ...accountTitleOptions])), [accountNames]);
  const budgetItemOptions = useMemo(() => Array.from(new Set([
    ...Object.keys(budgetProfiles).filter((key) => !isBudgetProfilePeriodKey(key)),
    formState.budgetItem,
    ...formState.accountAllocations.map((allocation) => allocation.budgetItem),
  ].filter(Boolean))), [budgetProfiles, formState.budgetItem, formState.accountAllocations]);
  const isBatch = formState.resolutionType === "BATCH";
  const bankSourceCount = formState.bankTransactions.length || Number(Boolean(formState.bankTransactionId));
  const bankSourceStatus = bankSourceCount ? `기존 출금 연결됨 · ${bankSourceCount}건` : "통장 출금거래 연결 필요";
  const linkedBank = bankTransactionCandidates.find((transaction) => transaction.id === (formState.bankTransactions[0]?.id ?? formState.bankTransactionId));
  const withdrawalAmount = formState.bankTransactions.length
    ? formState.bankTransactions.reduce((sum, transaction) => sum + transaction.amount, 0)
    : linkedBank?.withdrawalAmount;
  const isCorporateCardPayment = formState.expenseTiming === "REIMBURSEMENT" && formState.expenseBurdenType === "CORPORATE_CARD";
  const cardMatchCandidates = useMemo(() => findCorporateCardMatchCandidates({ amount: totalAmount, cardLastFour: formState.cardLastFour, expenseDate: formState.actualExpenseDate, transactions: cardTransactionCandidates }), [cardTransactionCandidates, formState.actualExpenseDate, formState.cardLastFour, totalAmount]);
  const displayedCardTransactions = useMemo(() => {
    const recommendedIds = new Set(cardMatchCandidates.map((candidate) => candidate.id));
    return [...cardMatchCandidates, ...cardTransactionCandidates.filter((transaction) => !recommendedIds.has(transaction.id))];
  }, [cardMatchCandidates, cardTransactionCandidates]);
  const bankTransactionById = useMemo(() => new Map(bankTransactionCandidates.map((transaction) => [transaction.id, transaction])), [bankTransactionCandidates]);
  const selectedBankTransactionIds = useMemo(() => new Set(formState.bankTransactions.map((transaction) => transaction.id)), [formState.bankTransactions]);
  const toggleBankTransaction = (transaction: BankTransactionResolutionCandidate) => {
    if (isBankPostApproval && formState.bankTransactionId === transaction.id) {
      onChange("bankTransactionId", "");
      onChange("actualExpenseDate", "");
      onChange("plannedPaymentDate", "");
      return;
    }
    const selected = selectedBankTransactionIds.has(transaction.id);
    const candidates = selected
      ? formState.bankTransactions.filter((item) => item.id !== transaction.id).map((item) => ({
          ...item,
          candidate: bankTransactionById.get(item.id),
        }))
      : [...formState.bankTransactions.map((item) => ({
          ...item,
          candidate: bankTransactionById.get(item.id),
        })), {
          amount: transaction.withdrawalAmount,
          candidate: transaction,
          description: transaction.description,
          id: transaction.id,
          itemId: `bank-card-item-${transaction.id}`,
          transactionDate: transaction.sourceTransactionDate ?? transaction.transactedAt.slice(0, 10),
        }];
    const links = candidates.map((item) => ({
      amount: item.amount,
      description: item.description,
      id: item.id,
      itemId: item.itemId,
      transactionDate: item.transactionDate,
    }));
    const selectedCandidates = candidates.map((item) => item.candidate).filter((item): item is BankTransactionResolutionCandidate => Boolean(item));
    const total = links.reduce((sum, item) => sum + item.amount, 0);
    const dates = links.map((item) => item.transactionDate).sort();
    const counterparties = Array.from(new Set(selectedCandidates.map((item) => item.counterparty || item.description).filter(Boolean)));
    onChange("bankTransactions", links);
    onChange("singleItems", links.length ? links.map((item) => createSingleExpenseItem({
      id: item.itemId,
      itemName: item.description || (formState.expenseKind === "BANK_POST_APPROVAL" ? "통장 선출금" : "법인 체크카드 사용"),
      quantity: "1",
      vatMode: "UNKNOWN", taxCategory: "PENDING",
      unitPrice: String(item.amount),
    })) : [createSingleExpenseItem()]);
    onChange("accountAllocations", [createAccountAllocation({
      amount: total ? String(total) : "",
      budgetItem: formState.budgetItem,
      description: links.length ? `${formState.expenseKind === "BANK_POST_APPROVAL" ? "통장 선출금" : "법인 체크카드 통장출금"} ${links.length}건` : "",
    })]);
    if (dates.length) {
      onChange("accountingDate", dates.at(-1)!);
      onChange("budgetPeriod", dates.at(-1)!.slice(0, 7));
    }
    onChange("actualExpenseDate", dates.at(-1) ?? "");
    onChange("plannedPaymentDate", dates.at(-1) ?? (isBankPostApproval ? "" : formState.plannedPaymentDate));
    onChange("bankTransactionId", "");
    onChange("vendorName", counterparties.length === 1 ? counterparties[0]! : counterparties.length > 1 ? `${formState.expenseKind === "BANK_POST_APPROVAL" ? "통장거래" : "법인카드"} 사용처 ${counterparties.length}곳` : "");
    onChange("reason", links.length ? `${formState.expenseKind === "BANK_POST_APPROVAL" ? "통장 선출금 사후결의" : "법인 체크카드 통장 건별출금"} ${links.length}건` : formState.reason);
  };
  function renderWithdrawalChoices() {
    return (
      <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
        {bankTransactionCandidates.map(transaction => {
          const checked = selectedBankTransactionIds.has(transaction.id) || formState.bankTransactionId === transaction.id;
          const linkedElsewhere = Boolean(transaction.linkedResolutionId && transaction.linkedResolutionNo !== formState.resolutionNo);
          const hasSingleLink = isBankPostApproval && Boolean(formState.bankTransactionId);
          return (
            <label className="flex items-start gap-3 rounded-lg border px-3 py-2 text-sm" key={transaction.id}>
              <input checked={checked} disabled={linkedElsewhere || (hasSingleLink && !checked)} id={`expense-withdrawal-${transaction.id}`} onChange={() => toggleBankTransaction(transaction)} type="checkbox" />
              <span>{transaction.sourceTransactionDate ?? transaction.transactedAt.slice(0, 10)} · {formatExpenseResolutionAmount(transaction.withdrawalAmount)} · {transaction.counterparty || transaction.description}{transaction.linkedResolutionNo ? ` · ${transaction.linkedResolutionNo} 연결됨` : ""}</span>
            </label>
          );
        })}
      </div>
    );
  }
  const directPolicy = evaluateDirectExpensePolicy({ approvalLine: selectedApprovalRoute?.approvalLine, amount: totalAmount, budgetItem: formState.budgetItem, budgetOverReason: formState.budgetOverReason, expenseKind: formState.expenseKind, relatedContract: formState.relatedContract, relatedMeeting: formState.relatedMeeting, subject: formState.subject, reason: formState.reason, memo: formState.memo, source: formState.creationSource }, directExpenseSettings);
  const selectedApprovalDocument = approvalDocuments.find((document) => document.id === formState.approvalDocumentId);
  const [isExpenseDetailOpen, setIsExpenseDetailOpen] = useState(false);
  useEffect(() => { if (isEditing) finishFinanceTask("edit"); }, [isEditing]);
  const [currentStep, setCurrentStep] = useState<ExpenseResolutionEditSection>(initialEditSection ?? (sourceReview ? 3 : isEditing ? "overview" : 1));
  const isApprovalReview = !quick && currentStep === 3;
  const [showMobilePaper, setShowMobilePaper] = useState(false);
  const [preferPaper, setPreferPaper] = useState(false);
  const [mobileBudget, setMobileBudget] = useState(false);
  const [batchFocus, setBatchFocus] = useState<() => void>();
  const batchBudgetIds = isBatch ? batchSummary.items.map(item =>
    resolveBudgetProfile(item.budgetItem, formState.budgetPeriod, budgetProfiles)?.budgetId) : [];
  const ledgerId = isBudgetLoading || budgetError ? undefined : isBatch
    ? batchBudgetIds.every(id => id === batchBudgetIds[0]) ? batchBudgetIds[0] : undefined
    : reviewBudget.budgetId;
  const showLedger = Boolean(ledgerId && !preferPaper && !showMobilePaper);
  const [paperZoom, setPaperZoom] = useState(1);
  const previewForm = useDeferredValue((isApprovalReview || quick) && automaticBudget && !automaticBudgetShortage ? automaticBudget.form : formState);
  const documentPreview = buildDocumentPreview(previewForm);
  const displaySubject = formState.subject ? getResolutionSubject(formState) : "건명 미입력";
  const showEvidence = currentStep === "evidence" || (!isEditing && currentStep === 2);
  const showRelatedInformation = showEvidence;
  const hasUnlinkedCorporateCard = formState.quickEntryMode === "BUDGET_DIRECT"
    && formState.quickPaymentMethod === "CORPORATE_CARD"
    && !(formState.cardSettlementMode === "BANK_DIRECT" ? formState.bankTransactions.length : formState.cardTransactionId);
  const [evidenceProcessingFileName, setEvidenceProcessingFileName] = useState("");
  const [evidenceProcessingStartedAt, setEvidenceProcessingStartedAt] = useState<number | null>(null);
  const [ocrElapsedSeconds, setOcrElapsedSeconds] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState("");
  const [ocrUndoSnapshot, setOcrUndoSnapshot] = useState<Pick<ResolutionFormState, "plannedPaymentDate" | "vendorName" | "vendorAddress" | "vendorBusinessCategory" | "vendorBusinessNumber" | "vendorBusinessType" | "vendorContact" | "vendorRepresentative" | "singleItems" | "accountAllocations" | "budgetItem" | "budgetRecommendation" | "budgetPeriod" | "operationExpenseDetail" | "supplyAmount" | "vat"> | null>(null);
  const evidenceFileInputRef = useRef<HTMLInputElement>(null);
  const moveToField = (step: typeof currentStep, fieldId: string, fallbackId = "expense-edit-details") => {
    setShowMobilePaper(false);
    setMobileBudget(false);
    setQuick(false);
    setCurrentStep(step);
    const focusField = () => {
      const field = document.getElementById(fieldId) ?? document.getElementById(fallbackId);
      const details = field?.closest("details");
      if (details) details.open = true;
      field?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      field?.focus({ preventScroll: true });
    };
    if (step === 2 && isBatch && fieldId.startsWith("expense-batch-")) {
      setBatchFocus(() => focusField);
    } else {
      setBatchFocus(undefined);
      window.setTimeout(focusField, 0);
    }
  };
  const openBudgetFields = () => {
    if (!budgetLinkPanel) setIsExpenseDetailOpen(true);
    moveToField(2, budgetLinkPanel ? "expense-budget-link" : "expense-budget-item");
  };
  const fieldErrors = saveError ? [
    ["건명을 입력해주세요.", isEditing ? "overview" : 1, "expense-subject"],
    ["프로젝트/사업과제를 선택해주세요.", 1, "expense-project-name"],
    ["지출사유를 입력해주세요.", isEditing ? "overview" : 2, "expense-reason"],
    ["정산사유를 입력해주세요.", 2, "expense-settlement-reason"],
  ] as const : [];
  const relevantFieldErrors = fieldErrors.filter(([message]) => saveError.includes(message));
  const otherSaveErrors = relevantFieldErrors.reduce((text, [message]) => text.replace(message, ""), saveError).trim();
  const selectedPaymentTarget = getPaymentTarget(formState.paymentTargetId);
  const latestEvidenceFile = formState.evidenceFiles.at(-1);
  const latestOcrProgress = latestEvidenceFile?.ocrJobId ? evidenceOcrProgress[latestEvidenceFile.ocrJobId] : undefined;
  const batchEvidenceSettlement = calculateBatchEvidenceSettlement({ advancePaidAmount: toNumber(formState.advancePaidAmount), evidenceFiles: formState.evidenceFiles });
  const ocrFormSuggestions = formState.inputMethod === "EVIDENCE_OCR" && latestEvidenceFile
    ? buildExpenseOcrFormSuggestions({
        budgetItems: formState.accountAllocations.map((allocation) => allocation.budgetItem).filter(Boolean),
        ocr: latestEvidenceFile.ocrData,
        projectOptions: projectNameOptions(projectYear(formState)),
      })
    : {};
  const getReviewSuggestion = (label: string) => label === "건명 입력"
    ? ocrFormSuggestions.subject
    : label === "프로젝트 선택"
      ? ocrFormSuggestions.projectName
      : label === "지출사유 입력"
        ? ocrFormSuggestions.reason
        : undefined;
  const applyReviewSuggestion = (label: string) => {
    const suggestion = getReviewSuggestion(label);
    if (!suggestion) return;
    if (label === "건명 입력") onChange("subject", suggestion);
    if (label === "프로젝트 선택") onChange("projectName", suggestion);
    if (label === "지출사유 입력") onChange("reason", suggestion);
  };
  const moveToReviewField = (label: string) => {
    if (label === "건명 입력") return moveToField(isEditing ? "overview" : 1, "expense-subject");
    if (label === "프로젝트 선택") return moveToField(1, "expense-project-name");
    if (label === "지출사유 입력") return moveToField(isEditing ? "overview" : 2, "expense-reason");
    if (label === "통장 출금거래 연결" || label === "실제 출금일") return moveToField(1, "expense-withdrawal-source");
    if (label === "기안 근거 확인") return moveToField(1, "expense-approval-source");
    if (label === "사후결의 사유") return moveToField(2, "expense-post-approval-reason");
    if (label === `${formState.evidenceType} 첨부`) return moveToField("evidence", "expense-evidence-add");
    setCurrentStep(stepOneLabels.includes(label) ? 1 : 2);
  };
  const stepOneLabels = ["건명 입력", "프로젝트 선택", "지급계좌 확인", "실제 출금일", "통장 출금거래 연결", "기안 근거 확인", "집행방식", "비용부담 유형", "원 사전결의 연결"];
  const annualBudget = reviewBudget.annualRemainingAmount !== undefined;
  const projectedBudgetRemaining = reviewBudget.annualRemainingAmount ?? reviewBudget.remainingBudgetAmount;
  const evidenceCount = formState.evidenceFiles.length;
  const hasEvidenceReason = ["ALTERNATIVE", "DEFICIENT", "NONE"].includes(formState.evidenceStatus) && Boolean(formState.missingEvidenceReason.trim());
  const reviewItems = [
    { complete: Boolean(formState.subject.trim()), label: "건명 입력" },
    { complete: Boolean((automaticBudget && !automaticBudgetShortage ? automaticBudget.form : formState).projectName.trim()), label: "프로젝트 선택" },
    isBankPostApproval
      ? { complete: Boolean(formState.actualExpenseDate) && !(sourceReview && /실제 출금일이/.test(sourceApprovalError)), label: "실제 출금일" }
      : { complete: Boolean(formState.plannedPaymentDate), label: getExpenseDateLabel(formState.expenseTiming) },
    ...(isBankPostApproval
      ? [{ complete: bankSourceCount > 0, label: "통장 출금거래 연결" }]
      : isCorporateCardPayment ? [] : [{ complete: Boolean(formState.paymentTargetId && formState.paymentBank && formState.paymentAccountNo && formState.accountHolder), label: "지급계좌 확인" }]),
    { complete: totalAmount > 0 && (!sourceReview || withdrawalAmount === undefined || withdrawalAmount === totalAmount), label: isBankPostApproval ? "결의금액 확인" : "지급금액 입력" },
    ...(isBankPostApproval ? [{ complete: Boolean(formState.postApprovalReason.trim()), label: "사후결의 사유" }] : []),
    ...(sourceReview ? [{ complete: !/기안/.test(sourceApprovalError), label: "기안 근거 확인" }] : []),
    {
      complete: automaticBudget ? !automaticBudgetShortage : isBankPostApproval && !isBatch
        ? Boolean(budgetSnapshot.budgetId ? projectBudget || deferShortage || projectedBudgetRemaining >= 0 : formState.budgetOverReason.trim())
        : Boolean(formState.budgetItem) && (Boolean(projectBudget) || projectedBudgetRemaining >= 0 || (!budgetSnapshot.budgetId && Boolean(formState.budgetOverReason.trim()))),
      label: "예산 확인",
    },
    { complete: Boolean(formState.reason.trim()), label: "지출사유 입력" },
    ...(!isBatch
      ? [
          { complete: formState.singleItems.length > 0 && formState.singleItems.every((item) => item.itemName.trim() && toNumber(item.quantity) > 0), label: "품목내역 확인" },
          { complete: Math.abs(accountAllocationTotal - totalAmount) <= 0.5, label: "계정과목 분할합계" },
        ]
      : []),
    { complete: (evidenceCount > 0 || hasEvidenceReason) && !(sourceReview && /증빙/.test(sourceApprovalError)), label: `${formState.evidenceType} 첨부` },
    ...(formState.expenseTiming === "ADVANCE"
      ? [
          { complete: Boolean(formState.executionMethod), label: "집행방식" },
          ...(formState.executionMethod === "EMPLOYEE_ADVANCE"
            ? [
                { complete: Boolean(formState.settlementDueDate), label: "정산기한" },
                { complete: Boolean(formState.settlementManager.trim()), label: "정산담당자" },
              ]
            : []),
        ]
      : []),
    ...(formState.expenseTiming === "REIMBURSEMENT" && !isBankPostApproval ? [{ complete: Boolean(formState.expenseBurdenType), label: "비용부담 유형" }] : []),
    ...(formState.expenseTiming === "SETTLEMENT"
      ? [
          { complete: Boolean(formState.originalResolutionId), label: "원 사전결의 연결" },
          { complete: toNumber(formState.advancePaidAmount) > 0, label: "선지급액" },
          { complete: toNumber(formState.actualUsedAmount) >= 0, label: "실제 사용액" },
        ]
      : []),
  ];
  const incompleteReviewItems = reviewItems.filter((item) => !item.complete);
  const firstSourceRepair = incompleteReviewItems.find(item => item.label !== "예산 확인");
  const sourceRepair = needsBudgetLink || (budgetShortage && !deferShortage) ? { label: needsBudgetLink ? "예산 귀속 확인" : "예산 부족 확인", open: openBudgetFields }
    : /사후결의 사유/.test(approvalBlockReason ?? "") ? { label: "사후결의 사유 입력", open: () => moveToReviewField("사후결의 사유") }
    : /기안 생략 사유/.test(approvalBlockReason ?? "") ? { label: "기안 생략 사유 입력", open: () => moveToReviewField("기안 근거 확인") }
    : /증빙/.test(approvalBlockReason ?? "") ? { label: "증빙 보완", open: () => moveToReviewField(`${formState.evidenceType} 첨부`) }
    : firstSourceRepair ? {
      label: firstSourceRepair.label.endsWith(" 첨부") ? "증빙 보완" : "보완하기",
      open: () => moveToReviewField(firstSourceRepair.label),
    } : undefined;
  const budgetInspector = (compact: boolean) => (
    <Suspense fallback={<p role="status">예산을 불러오는 중…</p>}>
      <BudgetInspector compact={compact} heading={compact ? "예산 판단" : "예산 현황"}
        budget={reviewBudget} budgetDataError={budgetError}
        budgetItem={automaticBudget?.form.budgetItem || formState.budgetItem} budgetOverReason={formState.budgetOverReason}
        approvalDocumentId={selectedApprovalDocument?.id} approvalDocumentNo={selectedApprovalDocument?.documentNo} linkedApproval={selectedApprovalDocument} />
    </Suspense>
  );
  const stepOneRemaining = reviewItems.filter((item) => stepOneLabels.includes(item.label) && !item.complete).length;
  const stepTwoRemaining = Math.max(0, incompleteReviewItems.length - stepOneRemaining);
  const stepItems = [
    { key: 1 as const, label: isBankPostApproval ? "출금·기본정보" : "지급·기본정보", remaining: stepOneRemaining },
    { key: 2 as const, label: "금액·증빙", remaining: stepTwoRemaining },
    { key: "evidence" as const, label: "증빙·연결정보", remaining: 0 },
    { key: 3 as const, label: "검토·승인", remaining: incompleteReviewItems.length },
  ];
  const editSections = [
    { key: 2, label: "금액·계정·예산", summary: `${formatExpenseResolutionAmount(totalAmount)} · ${formState.budgetItem || "예산항목 미선택"}` },
    { key: 1, label: isBankPostApproval ? "출금·거래" : "지급·거래", summary: `${formState.vendorName || "거래처 미입력"} · ${formState.projectName || "프로젝트 미선택"}` },
    { key: "evidence", label: "증빙·연결정보", summary: `증빙 ${formState.evidenceFiles.length}개` },
  ] as const;
  const duplicateEvidenceIds = findDuplicateEvidenceIds(formState.evidenceFiles);
  const quickForm = automaticBudget && !automaticBudgetShortage ? automaticBudget.form : formState;
  const official = hasOfficialBudget || Boolean(automaticBudget && !automaticBudgetShortage);
  const quickPolicy = evaluateDirectExpensePolicy({ ...quickForm, amount: totalAmount, source: quickForm.creationSource,
    approvalLine: selectedApprovalRoute?.approvalLine, quickExpense: true }, directExpenseSettings);
  const recognizing = quick && formState.inputMethod === "EVIDENCE_OCR" &&
    formState.evidenceFiles.some(f => f.ocrJobId && f.ocrStatus === "REVIEW_REQUIRED");
  const busy = Boolean(isSaving || isEvidenceUploading || isBudgetLoading || recognizing);
  const quickDetail = expenseDetails.find(detail => detail.id === quickForm.expenseDetailId);
  const quickError = budgetError || (isBudgetLoading ? "예산 조회 중…" : "") ||
    (!canRequestApproval ? approvalBlockReason : "") ||
    (official && !projectBudget && (reviewBudget.annualRemainingAmount ?? reviewBudget.remainingBudgetAmount) < 0 ? "예산 잔액이 부족합니다." : "") ||
    (duplicateEvidenceIds.size ? "중복된 증빙을 확인해 주세요." : "") ||
    (quickForm.accountAllocations.length !== 1 ? "분할 계정은 일반 작성에서 확인하세요." : "") ||
    (recognizing ? "증빙 인식 중…" : "") ||
    (official && (!quickDetail || quickDetail.status !== "CONFIRMED" || quickDetail.budgetItem !== quickForm.budgetItem ||
      (quickDetail.budgetId && quickDetail.budgetId !== reviewBudget.budgetId)) ? "등록된 운영비 세부항목과 공식 예산을 확인하세요." : "") ||
    (official && quickPolicy.decision !== "ALLOWED" ? quickPolicy.reasons.join(" ") + " 일반 작성에서 확인하세요." : "") ||
    assistant.validation || approvalBlockReason ||
    (!quickForm.vendorName.trim() ? "거래처를 입력해 주세요." : "") ||
    (!isBankPostApproval && !isCorporateCardPayment && (!quickForm.accountHolder.trim() || !quickForm.paymentBank.trim()) ? "은행과 예금주를 확인하세요." : "") ||
    (!official ? "공식 예산을 확인하세요." : "");
  const displayedSupplyAmount = isBatch ? batchSummary.totalSupplyAmount : formState.singleItems.reduce((sum, item) => sum + item.supplyAmount, 0);
  const displayedVatAmount = isBatch ? batchSummary.totalVatAmount : formState.singleItems.reduce((sum, item) => sum + item.vatAmount, 0);
  const amountEquationDifference = totalAmount - (displayedSupplyAmount + displayedVatAmount);
  const allocationDifference = totalAmount - accountAllocationTotal;
  const ocrStageItems = [
    { label: "증빙파일 업로드 완료", stages: ["UPLOADED", "RENDERING", "PREPROCESSING", "RECOGNIZING", "STRUCTURING", "COMPLETED"] },
    { label: latestEvidenceFile?.contentType === "application/pdf" ? "PDF 페이지를 이미지로 변환하고 있습니다" : "영수증 영역을 찾고 보정하고 있습니다", stages: ["RENDERING", "PREPROCESSING", "RECOGNIZING", "STRUCTURING", "COMPLETED"] },
    { label: "글자를 인식하고 있습니다", stages: ["RECOGNIZING", "STRUCTURING", "COMPLETED"] },
    { label: "금액과 거래처를 분석하고 있습니다", stages: ["STRUCTURING", "COMPLETED"] },
    { label: "자동입력이 완료되었습니다", stages: ["COMPLETED"] },
  ];

  function handleBatchImportChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void onImportBatchExpenseFile(file);
    event.target.value = "";
  }

  async function handleEvidenceChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setEvidenceProcessingFileName(files.length === 1 ? files[0].name : `${files.length}개 증빙파일`);
    setEvidenceProcessingStartedAt(1);
    setOcrElapsedSeconds(0);
    captureBeforeOcr();
    const uploadedCount = await onUploadEvidenceFiles(files);
    if (uploadedCount > 0) setCurrentStep(isEditing ? "evidence" : 2);
  }

  useEffect(() => {
    if (!evidenceProcessingStartedAt || latestOcrProgress?.status === "COMPLETED" || latestOcrProgress?.status === "FAILED") return;
    const timer = window.setInterval(() => setOcrElapsedSeconds((current) => current + 1), 1000);
    return () => window.clearInterval(timer);
  }, [evidenceProcessingStartedAt, latestOcrProgress?.status]);

  function captureBeforeOcr() {
    setOcrUndoSnapshot({
      accountAllocations: formState.accountAllocations.map((item) => ({ ...item })),
      budgetItem: formState.budgetItem,
      budgetRecommendation: formState.budgetRecommendation,
      budgetPeriod: formState.budgetPeriod,
      operationExpenseDetail: formState.operationExpenseDetail,
      plannedPaymentDate: formState.plannedPaymentDate,
      singleItems: formState.singleItems.map((item) => ({ ...item })),
      supplyAmount: formState.supplyAmount,
      vat: formState.vat,
      vendorAddress: formState.vendorAddress,
      vendorBusinessCategory: formState.vendorBusinessCategory,
      vendorBusinessNumber: formState.vendorBusinessNumber,
      vendorBusinessType: formState.vendorBusinessType,
      vendorContact: formState.vendorContact,
      vendorName: formState.vendorName,
      vendorRepresentative: formState.vendorRepresentative,
    });
  }

  async function handleApplyEvidenceOcr(id: string) {
    captureBeforeOcr();
    await onApplyEvidenceOcr(id);
  }

  function restoreBeforeOcr() {
    if (!ocrUndoSnapshot) return;
    onChange("accountAllocations", ocrUndoSnapshot.accountAllocations);
    onChange("budgetItem", ocrUndoSnapshot.budgetItem);
    onChange("budgetRecommendation", ocrUndoSnapshot.budgetRecommendation);
    onChange("budgetPeriod", ocrUndoSnapshot.budgetPeriod);
    onChange("operationExpenseDetail", ocrUndoSnapshot.operationExpenseDetail);
    onChange("plannedPaymentDate", ocrUndoSnapshot.plannedPaymentDate);
    onChange("singleItems", ocrUndoSnapshot.singleItems);
    onChange("supplyAmount", ocrUndoSnapshot.supplyAmount);
    onChange("vat", ocrUndoSnapshot.vat);
    onChange("vendorAddress", ocrUndoSnapshot.vendorAddress);
    onChange("vendorBusinessCategory", ocrUndoSnapshot.vendorBusinessCategory);
    onChange("vendorBusinessNumber", ocrUndoSnapshot.vendorBusinessNumber);
    onChange("vendorBusinessType", ocrUndoSnapshot.vendorBusinessType);
    onChange("vendorContact", ocrUndoSnapshot.vendorContact);
    onChange("vendorName", ocrUndoSnapshot.vendorName);
    onChange("vendorRepresentative", ocrUndoSnapshot.vendorRepresentative);
    setOcrUndoSnapshot(null);
  }

  async function handleSaveDraft() {
    const saved = await onSaveDraft();
    if (!saved) return;
    setLastSavedAt(new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()));
  }

  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    const target = initialEditSection && document.getElementById(initialEditSection === "overview" ? "expense-reason" : initialEditSection === 3 ? "expense-approval-review-title" : "expense-edit-details");
    if (target) target.focus();
    else headingRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.close) dialog.close();
      else dialog.removeAttribute("open");
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [initialEditSection]);

  return (
      <dialog
        aria-labelledby="expense-resolution-dialog-title"
        aria-modal="true"
        className="fixed inset-0 m-auto h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-[90rem] overflow-hidden rounded-xl border border-[var(--color-soft-border)] bg-white shadow-xl backdrop:bg-slate-900/50 open:flex open:flex-col"
        onCancel={(event) => { event.preventDefault(); onCancel(); }}
        ref={dialogRef}
      >
        <input
          accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv"
          aria-label="증빙자료 자동입력 파일 선택"
          className="sr-only"
          disabled={isEvidenceUploading}
          onChange={handleEvidenceChange}
          ref={evidenceFileInputRef}
          tabIndex={isEditing ? -1 : undefined}
          type="file"
        />
        <header className="shrink-0 border-b border-[var(--color-soft-border)] px-3 py-2 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold sm:text-xl" id="expense-resolution-dialog-title" ref={headingRef} tabIndex={-1}>
              {isEditing ? "지출결의서 수정" : isQuickConversion ? "간편지출을 정식결의로 전환" : "지출결의서 작성"}
            </h2>
            {isEditing ? (
              <p className="mt-1 break-words text-sm font-semibold text-[var(--color-stone)]">{formState.resolutionNo} · {displaySubject}</p>
            ) : <>
              <p className="text-xs font-semibold text-[var(--color-stone)]">{lastSavedAt ? `마지막 임시저장 ${lastSavedAt}` : formState.resolutionNo + " · " + formState.author}</p>
            </>}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <HelpTrigger context="expense" label={formState.budgetItem && formState.budgetPeriod ? "계정 선택 기준" : "작성 도움말"}
            budgetId={ledgerId} item={formState.budgetItem??undefined} year={formState.budgetPeriod?.slice(0,4)}/>
          <a href={`/basic-info/operating-guide?year=${encodeURIComponent(formState.budgetPeriod?.slice(0, 4) ?? "")}&item=${encodeURIComponent(formState.budgetItem ?? "")}${ledgerId ? "&id="+encodeURIComponent(ledgerId) : ""}`}
            className="rounded-lg border px-3 py-2 text-xs font-semibold text-[#23466e] hover:bg-slate-50"
            target="_blank" rel="noopener noreferrer" title="운영비 사용 매뉴얼을 새 탭에서 열기">운영비 사용 매뉴얼 ↗</a>
          {quick ? ledgerId && !preferPaper && <Button size="sm" type="button" variant="outline" onClick={() => {
            setShowMobilePaper(false); setMobileBudget(false); setPreferPaper(true);
          }} className="hidden lg:inline-flex">결의서 미리보기</Button> : isApprovalReview && sourceReview ? (
            <>
              {approvalBlockReason && canRequestApproval && sourceRepair && !budgetError && <Button disabled={isSaving || isBudgetLoading} onClick={sourceRepair.open} variant="outline" size="sm" type="button">{sourceRepair.label}</Button>}
              <Button disabled={isSaving || isBudgetLoading || isEvidenceUploading || Boolean(approvalBlockReason)} onClick={onRequestApproval} size="sm" type="button">{isSaving ? "상신 중…" : "상신하기"}</Button>
            </>
          ) : isApprovalReview ? (
            <Button aria-describedby={approvalBlockReason ? "expense-approval-block" : undefined} disabled={isSaving || isBudgetLoading || hasUnlinkedCorporateCard || Boolean(approvalBlockReason)} onClick={onRequestApproval} size="sm" type="button">
              {hasUnlinkedCorporateCard ? (formState.cardSettlementMode === "BANK_DIRECT" ? "통장거래 연결 후 승인" : "카드내역 연결 후 승인") : isEditing ? "수정 후 승인요청" : "승인요청"}
            </Button>
          ) : (
            <Button disabled={isSaving} onClick={() => moveToField(3, "expense-approval-review-title")} size="sm" type="button" variant="outline">승인요청 검토</Button>
          )}
          {!quick && !isBatch && !isQuickConversion && formState.creationSource === "DIRECT" &&
            formState.approvalRecordKind !== "HISTORICAL" &&
            (isBankPostApproval && formState.bankTransactionId && !formState.bankTransactions.length ||
             !isEditing && formState.expenseKind === "GENERAL" && (formState.cardTransactionId ||
               formState.expenseTiming === "ADVANCE" && formState.executionMethod === "VENDOR_DIRECT")) &&
            <Button type="button" size="sm" variant="outline" onClick={() => { setQuick(true); setMobileBudget(false); setShowMobilePaper(false); }}>간편 작성</Button>}
          {ledgerId && (!quick || preferPaper) && <Button className="hidden lg:inline-flex" type="button" size="sm" variant="outline"
            onClick={()=>setPreferPaper(!preferPaper)}>{preferPaper ? "예산·참여자" : "원본 펼치기"}</Button>}
          {ledgerId && <Button className="lg:hidden" type="button" size="sm" variant="outline"
            onClick={()=>{setMobileBudget(!mobileBudget);setPreferPaper(false);setShowMobilePaper(false);}}>{mobileBudget ? "입력 계속" : "예산·참여자"}</Button>}
          <Button className="lg:hidden" onClick={() => {setMobileBudget(false);setShowMobilePaper(!showMobilePaper);}} size="sm" type="button" variant="outline">
            {showMobilePaper ? "입력으로 돌아가기" : quick ? "결의서 미리보기" : "원본 보기"}
          </Button>
          <button aria-label={isEditing ? "수정 닫기" : "닫기"} className="rounded-full border border-[var(--color-soft-border)] bg-white p-2 text-[var(--color-stone)] disabled:opacity-50" disabled={isSaving || isEvidenceUploading} onClick={onCancel} type="button">
            <X className="size-4" />
          </button>
          </div>
          </div>
          <ExpenseEntryRecovery flush={flushRecovery} key={assistant.recoveryKey} storageKey={assistant.recoveryKey} form={assistant.rawForm}
            options={assistant.options} restore={assistant.replace} quick={quick} busy={isSaving} />
          {!quick && (formState.projectName !== assistant.rawForm.projectName || formState.approvalSkipReason !== assistant.rawForm.approvalSkipReason) &&
            <p className="mt-1 text-xs font-medium text-emerald-800">운영비 자동 설정 · {[formState.projectName, formState.approvalSkipReason].filter(Boolean).join(" · ")} <button className="underline" type="button" onClick={() => moveToField(1, "expense-project-name")}>변경</button></p>}
          {!quick && bankEdit && !busy && !budgetError && !isApprovalReview && (
            <div role="status" className={`mt-2 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${approvalBlockReason ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}>
              <strong>{reviewStatus}</strong>
              <span>{approvalBlockReason || [quickForm.accountAllocations[0]?.accountTitle, quickForm.operationExpenseDetail,
                formatExpenseResolutionAmount(totalAmount), automaticBudget && "공식 예산 자동 연결 예정"].filter(Boolean).join(" · ")}</span>
              {approvalBlockReason && canRequestApproval && (/계정 연결/.test(approvalBlockReason)
                ? <a className="underline" href="/finance/expense-authorizations" target="_blank" rel="noreferrer">결재 계정 확인</a>
                : sourceRepair && <Button onClick={sourceRepair.open} size="sm" variant="outline" type="button">{sourceRepair.label}</Button>)}
              {budgetShortage && <a className="underline" href="/basic-info/approval#budget-adjustments" target="_blank" rel="noreferrer">예산 조정</a>}
            </div>
          )}
          {isApprovalReview && approvalBlockReason && !sourceReview ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900">
              <p id="expense-approval-block" role="status">{approvalBlockReason}</p>
              <HelpTrigger context="blocked" label="해결 방법"/>
              {canRequestApproval && sourceRepair ? <Button onClick={sourceRepair.open} size="sm" type="button" variant="outline">{sourceRepair.label}</Button> : null}
            </div>
          ) : null}
          {recognizing ? <p role="status">증빙에서 거래 정보를 읽는 중…</p> : null}
          {isBudgetLoading ? <p role="status">공식 예산을 불러오는 중…</p> : null}
          {budgetError ? <p role="alert">{budgetError} <a className="underline" target="_blank" rel="noopener noreferrer" href="/help?chapter=08-troubleshooting#08-troubleshooting-3">예산 문제 해결 ↗</a></p> : null}
          {saveError ? (
            <div className="mt-2 max-h-[24dvh] overflow-auto rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">
              {relevantFieldErrors.map(([message, step, field]) => (
                <button className="mr-2 underline underline-offset-2" key={message} onClick={() => moveToField(step, field)} type="button">
                  {isEditing && field === "expense-reason" ? "업무목적을 입력해주세요." : message}
                </button>
              ))}
              {otherSaveErrors}
            </div>
          ) : null}
        </header>

        {!quick && !ledgerId && !showMobilePaper && <p className="border-b bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">
          {isBudgetLoading ? "공식 예산 조회 중…" : budgetError ? "예산 조회에 실패했습니다. 예산항목과 귀속월을 확인해 주세요."
            : isBatch ? "세부 지출내역에서 항목별 예산을 확인하세요. 같은 예산으로 연결하면 잔액을 표시합니다."
            : "공식 예산항목을 선택하면 집행 금액과 잔액이 표시됩니다."}
        </p>}
        <div className={`flex min-h-0 flex-1 flex-col lg:grid ${sourceReview ? "lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]" : "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"}`}>
          {ledgerId && <aside aria-label="예산·사용 내역" className={`min-h-0 overflow-y-auto border-l bg-white lg:order-last lg:p-3 ${showLedger ? mobileBudget ? "flex-1 p-3" : "shrink-0 max-lg:border-b" : "hidden"}`}>
            <Suspense fallback={<p role="status">예산을 불러오는 중…</p>}>
              <BudgetPanel key={ledgerId} id={editingId} budget={ledgerId} amount={totalAmount} form={formState} refreshProfiles={refreshProfiles}
                expandMobile={mobileBudget ? undefined : () => setMobileBudget(true)}
                save={onSaveForFunding} busy={isSaving || isEvidenceUploading} change={items=>onChange("usageDetails",items)}/>
            </Suspense>
          </aside>}
          <section aria-label="입력 중인 결의서 원본" className={`min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-cloud-veil)] ${showLedger ? "hidden" : showMobilePaper ? "flex" : "hidden lg:flex"}`}>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-white px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-2">
                <h3 className="text-sm font-bold">결의서 원본</h3>
                <span className="text-xs font-medium text-[var(--color-stone)]">칸을 눌러 수정</span>
              </div>
              <div className="flex items-center gap-1">
                <Button aria-label="원본 축소" disabled={paperZoom <= 0.75} onClick={() => setPaperZoom(paperZoom - 0.25)} size="sm" type="button" variant="outline">−</Button>
                <Button onClick={() => setPaperZoom(1)} size="sm" type="button" variant="outline">너비 맞춤</Button>
                <Button aria-label="원본 확대" disabled={paperZoom >= 2} onClick={() => setPaperZoom(paperZoom + 0.25)} size="sm" type="button" variant="outline">+</Button>
              </div>
            </div>
            <ExpenseResolutionPaperViewport className="min-h-0 flex-1 overflow-auto overscroll-contain" zoom={paperZoom}>
              <Suspense fallback={<p className="p-4 text-sm" role="status">결의서 원본을 불러오는 중…</p>}>
                {documentPreview ? <DraftDocument
                  disabled={isSaving}
                  focusField={moveToField}
                  form={formState}
                  hasBudgetPanel={Boolean(budgetLinkPanel)}
                  onAccountAllocationChange={onAccountAllocationChange}
                  onBatchItemChange={onBatchItemChange}
                  onChange={onChange}
                  onClose={onCancel}
                  onShowExpenseDetails={() => setIsExpenseDetailOpen(true)}
                  onSingleItemChange={onSingleItemChange}
                  resolution={documentPreview}
                /> : null}
              </Suspense>
            </ExpenseResolutionPaperViewport>
          </section>
          <section aria-label="지출결의 입력" className={`@container min-h-0 min-w-0 flex-1 flex-col lg:flex lg:border-l ${showMobilePaper || (showLedger && mobileBudget) ? "hidden" : "flex"}`}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {quick ? <Suspense fallback={<p role="status" className="p-4">간편 작성 화면을 불러오는 중…</p>}>
          {salary && budgetLinkPanel}
          <ExpenseQuickEntry form={quickForm} options={assistant.options} busy={busy} locked={assistant.locked}
          automatic={quickForm.projectName !== assistant.rawForm.projectName || quickForm.approvalSkipReason !== assistant.rawForm.approvalSkipReason}
          favoriteKey={assistant.favoriteKey} replace={next => assistant.replace({
            ...next,
            projectName: next.projectName === quickForm.projectName ? assistant.rawForm.projectName : next.projectName,
            approvalSkipReason: assistant.rawForm.approvalSkipReason,
          })}
          onChange={onChange} source={assistant.chooseSource}
          onAmount={amount => {
            const item = formState.singleItems[0];
            if (!item) return;
            onSingleItemChange(item.id, "vatMode", "UNKNOWN");
            onSingleItemChange(item.id, "quantity", "1");
            onSingleItemChange(item.id, "unitPrice", amount);
          }}
          onAttach={files => void onUploadEvidenceFiles(files)} onRemove={onRemoveEvidenceFile} onOpen={onOpenEvidenceOriginal}
          uploadError={evidenceUploadError} amount={totalAmount} budget={reviewBudget} official={official} error={quickError}
          approvalLine={selectedApprovalRoute?.approvalLine.map(s => s.approver).join(" → ") || "결재선 확인"}
          openGeneral={() => { setQuick(false); setCurrentStep(1); }} />
        </Suspense> : <>
        {isEditing ? (
          <>
            <div aria-label="상세 수정" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b bg-white p-2" role="group">
              {editSections.map(({ key, label, summary }) => (
                <button
                  aria-controls="expense-edit-details"
                  aria-expanded={currentStep === key}
                  aria-label={label}
                  className={`flex min-w-0 items-center gap-1 rounded-lg border px-2 py-1.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-[var(--color-deep-cobalt)] ${currentStep === key ? "border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)]" : "border-[var(--color-soft-border)] bg-white"}`}
                  key={key}
                  onClick={() => currentStep === key ? moveToField("overview", "expense-reason") : moveToField(key, "expense-edit-details")}
                  type="button"
                >
                  <span title={summary}>{label}</span>
                  <ChevronDown aria-hidden="true" className={`size-3 shrink-0 ${currentStep === key ? "rotate-180" : ""}`} />
                </button>
              ))}
            </div>
            {!isApprovalReview ? <div className="grid gap-3 px-3 pt-3 sm:px-4">
              {budgetLinkPanel}
              <ExpenseResolutionBasicEditFields
                form={formState}
                onAllocationChange={onAccountAllocationChange}
                onBatchItemChange={onBatchItemChange}
                onReasonChange={(value) => onChange("reason", value)}
                onSingleItemChange={onSingleItemChange}
                onSubjectChange={(value) => onChange("subject", value)}
              />
            </div> : null}
          </>
        ) : <nav aria-label="지출결의 작성 단계" className="sticky top-0 z-10 grid grid-cols-2 gap-1 border-b border-[var(--color-soft-border)] bg-white px-3 py-2 @lg:grid-cols-4">
          {stepItems.map((step) => (
            <button
              aria-current={currentStep === step.key ? "step" : undefined}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-bold transition ${
                currentStep === step.key ? "bg-[var(--color-pressed-charcoal)] text-white" : "text-[var(--color-stone)] hover:bg-[var(--color-cloud-veil)]"
              }`}
              key={step.key}
              onClick={() => moveToField(step.key, "expense-edit-details")}
              type="button"
            >
              {step.label}
              {step.remaining > 0 ? <span className="rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-black text-[var(--color-tangerine)]">{step.remaining}</span> : null}
            </button>
          ))}
        </nav>}
        <input
          accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv"
          aria-label="증빙자료 파일 선택"
          className="sr-only"
          disabled={isEvidenceUploading}
          id="expense-evidence-file"
          multiple={isBatch && formState.inputMethod === "EVIDENCE_OCR"}
          onChange={(event) => void handleEvidenceChange(event)}
          ref={evidenceFileInputRef}
          tabIndex={isEditing ? -1 : undefined}
          type="file"
        />

        <div className="grid min-w-0 scroll-mt-24 gap-4 p-3 outline-none sm:p-4" id="expense-edit-details" tabIndex={-1}>
          <div className="grid min-w-0 gap-4">
            {!isEditing && currentStep === 2 ? budgetLinkPanel : null}
            {!isEditing && currentStep === 1 ? <FormSection title="건명·업무목적">
              <TextInput id="expense-subject" label="건명 (필수)" maxLength={60} onChange={(value) => onChange("subject", value)} value={formState.subject} />
              <TextareaInput id="expense-reason" label="업무목적" onChange={(value) => onChange("reason", value)} value={formState.reason} />
              <OutingPicker key={formState.actualExpenseDate || formState.plannedPaymentDate} day={formState.actualExpenseDate || formState.plannedPaymentDate} value={formState.reason} apply={value=>onChange("reason",value)}/>
            </FormSection> : null}
            {evidenceUploadError ? (
              <div className="rounded-xl border border-[var(--color-tangerine)]/35 bg-[var(--color-sunset-soft)] px-5 py-4" role="alert">
                <p className="font-bold text-[var(--color-tangerine)]">증빙자료를 처리하지 못했습니다.</p>
                <p className="mt-1 text-sm text-[var(--color-stone)]">{evidenceUploadError}</p>
                {evidenceUploadError.includes("새로고침") ? (
                  <button className="mt-3 rounded-full border border-[var(--color-tangerine)]/40 bg-white px-4 py-2 text-sm font-bold" onClick={() => window.location.reload()} type="button">화면 새로고침</button>
                ) : (
                  <button className="mt-3 rounded-full border border-[var(--color-tangerine)]/40 bg-white px-4 py-2 text-sm font-bold" onClick={() => evidenceFileInputRef.current?.click()} type="button">다른 파일 선택</button>
                )}
              </div>
            ) : null}
            {isEvidenceUploading ? (
              <div className="rounded-xl border border-[var(--color-deep-cobalt)]/30 bg-[var(--color-morning-tint)] px-5 py-4" role="status">
                <p className="font-bold text-[var(--color-deep-cobalt)]">1/5 {evidenceProcessingFileName} 증빙파일을 업로드하고 있습니다…</p>
                <p className="mt-1 text-sm text-[var(--color-stone)]">업로드가 끝나면 백그라운드에서 영수증 분석을 계속합니다.</p>
              </div>
            ) : latestOcrProgress && (latestOcrProgress.status === "PENDING" || latestOcrProgress.status === "PROCESSING") ? (
              <div className="rounded-xl border border-[var(--color-deep-cobalt)]/30 bg-[var(--color-morning-tint)] px-5 py-4" role="status">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-bold text-[var(--color-deep-cobalt)]">AI 영수증 분석 중 · {latestOcrProgress.progress}%</p>
                  <span className={expenseHintClass}>{ocrElapsedSeconds}초</span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-[var(--color-deep-cobalt)] transition-all" style={{ width: `${latestOcrProgress.progress}%` }} /></div>
                <ol className="mt-4 grid gap-2 text-sm">
                  {ocrStageItems.map((item, index) => {
                    const complete = item.stages.includes(latestOcrProgress.stage);
                    const current = complete && (index === ocrStageItems.length - 1 || !ocrStageItems[index + 1].stages.includes(latestOcrProgress.stage));
                    return <li className={complete ? "font-bold text-[var(--color-deep-cobalt)]" : "text-[var(--color-stone)]"} key={item.label}>{complete ? current ? "●" : "✓" : "○"} {index + 1}/5 {item.label}</li>;
                  })}
                </ol>
                <p className="mt-3 text-sm text-[var(--color-stone)]">{ocrElapsedSeconds >= 30 ? "분석을 계속 진행 중입니다. 자동입력이 끝날 때까지 이 화면을 닫지 마세요." : ocrElapsedSeconds >= 10 ? "문서 화질에 따라 분석에 시간이 걸릴 수 있습니다." : "영수증을 분석하고 있습니다."}</p>
              </div>
            ) : latestOcrProgress?.status === "FAILED" ? (
              <div className="rounded-xl border border-[var(--color-tangerine)]/35 bg-[var(--color-sunset-soft)] px-5 py-4" role="alert">
                <p className="font-bold text-[var(--color-tangerine)]">자동인식하지 못했습니다.</p>
                <p className="mt-1 text-sm text-[var(--color-stone)]">{latestOcrProgress.errorMessage ?? "원본을 보면서 직접 입력하거나 다시 분석할 수 있습니다."}</p>
                {latestEvidenceFile ? <Button className="mt-3" onClick={() => void onRetryEvidenceFile(latestEvidenceFile.id)} type="button" variant="outline">다시 분석</Button> : null}
              </div>
            ) : showEvidence && latestEvidenceFile && formState.inputMethod === "EVIDENCE_OCR" ? (
              <div className={`rounded-xl border px-5 py-4 ${latestEvidenceFile.ocrStatus === "CONFIRMED" ? "border-[var(--color-green-ink)]/25 bg-[var(--color-mint-wash)]" : "border-[var(--color-tangerine)]/30 bg-[var(--color-sunset-soft)]"}`} role="status">
                <p className="font-bold">{latestEvidenceFile.ocrStatus === "CONFIRMED" ? "OCR 자동입력이 완료되었습니다." : "OCR 분석 결과를 확인해 주세요."}</p>
                <p className="mt-1 text-sm text-[var(--color-stone)]">{latestEvidenceFile.fileName} · 아래 추출값과 원본을 비교한 뒤 필요한 항목을 수정해 주세요.</p>
              </div>
            ) : null}
            {(currentStep === 1 || currentStep === 2) ? (
            <>
            {currentStep === 1 ? <>
            <QuestionChoiceGroup
              label="지출 유형"
              onChange={(value) => {
                onChange("expenseKind", value as ExpenseKind);
                if (value === "PERSONAL_REIMBURSEMENT") onChange("expenseTiming", "REIMBURSEMENT");
                if (value === "RECURRING_BATCH") onChange("resolutionMode", "PROJECT_BULK");
              }}
              options={[
                { label: "일반 지출", value: "GENERAL" },
                { label: "개인 선지출 정산", value: "PERSONAL_REIMBURSEMENT" },
                { label: "통장 선출금 사후결의", value: "BANK_POST_APPROVAL" },
                { label: "정기비용 일괄결의", value: "RECURRING_BATCH" },
              ]}
              value={formState.expenseKind}
            />
            {formState.expenseKind === "BANK_POST_APPROVAL" ? <div className="rounded-xl border border-orange-300 bg-orange-50 px-5 py-4 text-sm font-bold text-orange-900">이미 통장에서 출금된 거래에 대한 사후결의입니다. 승인 후 추가 지급하지 않고 기존 출금 및 전표를 연결합니다.</div> : null}
            <section className="grid gap-5 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-5">
              <QuestionChoiceGroup
                label="지출내역을 어떤 방식으로 작성하시겠습니까?"
                onChange={(value) => onChange("resolutionMode", value as ResolutionMode)}
                options={[
                  { description: "한 거래처 또는 한 지급대상에 대한 지출입니다.", label: "단일 지출결의", value: "SINGLE" },
                  { description: "여러 거래처·품목·계정과목을 하나의 프로젝트로 묶어 처리합니다.", label: "프로젝트 일괄 지출결의", value: "PROJECT_BULK" },
                ]}
                value={formState.resolutionMode}
              />
              {isBankPostApproval ? <p className="text-sm font-semibold">신청 시점 · 사후 지출결의</p> : <QuestionChoiceGroup
                label="이번 지출은 언제 신청하는 건가요?"
                onChange={(value) => {
                  onChange("expenseTiming", value as ExpenseTiming);
                  if (value === "REIMBURSEMENT" || value === "SETTLEMENT") onChange("inputMethod", "EVIDENCE_OCR");
                }}
                options={[
                  { description: "사전 집행결의", label: "구매·집행 전에 승인을 받습니다", value: "ADVANCE" },
                  { description: "사후 지출결의", label: "이미 결제한 비용을 신청합니다", value: "REIMBURSEMENT" },
                  { description: "선지급금 정산", label: "이전에 받은 금액을 정산합니다", value: "SETTLEMENT" },
                ]}
                value={formState.expenseTiming}
              />}
              <QuestionChoiceGroup
                label="지출내역을 어떻게 등록하시겠습니까?"
                onChange={(value) => {
                  if (value === "BUDGET_DIRECT_SIMPLE") {
                    onChange("quickEntryMode", "BUDGET_DIRECT");
                    return;
                  }
                  onChange("quickEntryMode", "NONE");
                  onChange("inputMethod", value as ExpenseInputMethod);
                  if (value === "EVIDENCE_OCR") evidenceFileInputRef.current?.click();
                }}
                options={[
                  { label: "직접 입력", value: "MANUAL" },
                  ...(isBatch ? [{ label: "엑셀 일괄등록", value: "EXCEL" }] : []),
                  { label: "증빙자료 자동입력", value: "EVIDENCE_OCR" },
                  ...(!isBatch && (!isBankPostApproval || formState.quickEntryMode === "BUDGET_DIRECT") ? [{ description: "법인카드·계좌이체·자동이체·현금·개인 선결제를 예산 안에서 간단히 처리합니다.", label: "예산 내 간편지출", value: "BUDGET_DIRECT_SIMPLE" }] : []),
                ]}
                value={formState.quickEntryMode === "BUDGET_DIRECT" ? "BUDGET_DIRECT_SIMPLE" : formState.inputMethod}
              />
            </section>
            {formState.quickEntryMode === "BUDGET_DIRECT" ? (
              <section className="grid gap-4 rounded-xl border border-[var(--color-deep-cobalt)]/25 bg-[var(--color-morning-tint)]/45 p-5">
                <div>
                  <h3 className="font-bold text-[var(--color-deep-cobalt)]">예산 내 간편지출</h3>
                  <p className="mt-1 text-sm text-[var(--color-stone)]">사전 기안 없이 승인된 예산 범위의 일상·정기 지출을 실제 거래와 연결해 기록합니다.</p>
                </div>
                <QuestionChoiceGroup
                  label="어떻게 결제했나요?"
                  onChange={(value) => onChange("quickPaymentMethod", value as ResolutionFormState["quickPaymentMethod"])}
                  options={[
                    { label: "법인카드", value: "CORPORATE_CARD" },
                    { label: "계좌이체", value: "BANK_TRANSFER" },
                    { label: "자동이체", value: "AUTO_DEBIT" },
                    { label: "현금", value: "CASH" },
                    { label: "개인 선결제", value: "PERSONAL_PREPAID" },
                  ]}
                  value={formState.quickPaymentMethod}
                />
                {formState.quickPaymentMethod === "CORPORATE_CARD" ? <>
                <QuestionChoiceGroup
                  label="카드대금이 통장에서 어떻게 출금되나요?"
                  onChange={(value) => onChange("cardSettlementMode", value as ResolutionFormState["cardSettlementMode"])}
                  options={[
                    { label: "건별로 바로 출금 · 체크카드", value: "BANK_DIRECT" },
                    { label: "카드사에서 합계 청구 · 신용카드", value: "CARD_BILLING" },
                  ]}
                  value={formState.cardSettlementMode}
                />
                {formState.cardSettlementMode === "BANK_DIRECT" ? <>
                  <fieldset className="grid gap-2 rounded-xl border border-[var(--color-deep-cobalt)]/20 bg-white p-4 focus:outline-blue-600" id="expense-withdrawal-source" tabIndex={-1}>
                    <legend className="px-1 text-sm font-bold">통장 건별출금 선택</legend>
                    <p className="text-xs font-semibold text-[var(--color-stone)]">카드 데이터를 다시 입력하지 않고 통장 원본의 날짜·금액·사용처를 사용합니다.</p>
                    {renderWithdrawalChoices()}
                    {!bankTransactionCandidates.length ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">선택할 통장 출금거래가 없습니다. 은행 거래를 먼저 불러와주세요.</p> : null}
                  </fieldset>
                  <div className={`rounded-lg border px-4 py-3 text-sm ${formState.bankTransactions.length ? "border-[var(--color-green-ink)]/25 bg-[var(--color-mint-wash)] text-[var(--color-green-ink)]" : "border-amber-300 bg-amber-50 text-amber-900"}`} role="status">
                    <p className="font-bold">{formState.bankTransactions.length ? `통장 건별출금 ${formState.bankTransactions.length}건 확인완료` : "통장 건별출금 연결대기"}</p>
                    <p className="mt-1 text-xs font-semibold">카드 승인내역을 다시 입력하지 않으며, 연결한 통장거래는 다른 지출에 중복 사용할 수 없습니다.</p>
                  </div>
                  <TextInput label="카드번호 끝 4자리 (선택)" maxLength={4} onChange={(value) => onChange("cardLastFour", value.replace(/\D/g, "").slice(0, 4))} value={formState.cardLastFour} />
                </> : <>
                  <label className="grid gap-2 text-sm font-bold">
                    <span>법인카드 승인내역</span>
                    <select aria-label="법인카드 승인내역" className="h-12 rounded-lg border border-[var(--color-deep-cobalt)]/30 bg-white px-3" onChange={(event) => onChange("cardTransactionId", event.target.value)} value={formState.cardTransactionId}>
                      <option value="">아직 카드내역이 없음 · 연결대기로 임시등록</option>
                      {displayedCardTransactions.map((transaction) => <option key={transaction.id} value={transaction.id}>{cardMatchCandidates.some((candidate) => candidate.id === transaction.id) ? "추천 · " : ""}{transaction.approvedAt.slice(0, 10)} · {transaction.merchantName} · {transaction.amount.toLocaleString("ko-KR")}원 · {transaction.cardName} 끝 {transaction.cardLastFour}{isTaxiCardTransaction(transaction) ? " · 택시 자동분류" : ""}</option>)}
                    </select>
                    {cardTransactionCandidates.length ? <span className="text-xs font-semibold text-[var(--color-stone)]">미결의 승인내역 {cardTransactionCandidates.length}건 · 이미 결의서에 연결된 거래는 표시하지 않습니다.</span> : <span className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[var(--color-stone)]">불러온 미결의 카드 승인내역이 없습니다. 카드 내역 동기화 후 다시 확인해주세요.</span>}
                  </label>
                  <div className={`rounded-lg border px-4 py-3 text-sm ${formState.cardTransactionId ? "border-[var(--color-green-ink)]/25 bg-[var(--color-mint-wash)] text-[var(--color-green-ink)]" : "border-amber-300 bg-amber-50 text-amber-900"}`} role="status">
                    <p className="font-bold">{formState.cardTransactionId ? "카드 승인내역 매칭완료" : "카드 승인내역 연결대기"}</p>
                    <p className="mt-1 text-xs font-semibold">{formState.cardTransactionId ? "선택한 승인내역과 하나의 기록으로 통합해 중복 비용처리를 방지합니다." : "카드사 합계청구는 개별 사용내역을 확인해야 승인요청할 수 있습니다."}</p>
                  </div>
                  {!formState.cardTransactionId ? <TextInput label="카드번호 끝 4자리 (선택)" maxLength={4} onChange={(value) => onChange("cardLastFour", value.replace(/\D/g, "").slice(0, 4))} value={formState.cardLastFour} /> : null}
                  {!formState.cardTransactionId && cardMatchCandidates.length ? <div className="rounded-lg border border-[var(--color-deep-cobalt)]/25 bg-white px-4 py-3 text-sm"><p className="font-bold text-[var(--color-deep-cobalt)]">일치 가능성이 높은 카드내역 {cardMatchCandidates.length}건</p><p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">금액과 결제일(±2일)이 일치합니다. 위 목록의 ‘추천’ 거래를 선택해 통합해주세요.</p></div> : null}
                </>}
                <QuestionChoiceGroup
                  label="어떤 비용인가요?"
                  onChange={(value) => onChange("quickExpenseCategory", value as ResolutionFormState["quickExpenseCategory"])}
                  options={["택시", "주차", "통행료", "식대", "소모품", "기타"].map((label) => ({ label, value: label }))}
                  value={formState.quickExpenseCategory}
                />
                <p className="rounded-lg bg-white px-4 py-3 text-sm font-semibold text-[var(--color-stone)]">사후 지출 · 공용 법인카드 · {formState.quickExpenseCategory === "택시" || formState.quickExpenseCategory === "주차" || formState.quickExpenseCategory === "통행료" ? "여비교통비" : "계정과목 직접 확인"}으로 설정했습니다.</p>
                </> : null}
                {formState.quickPaymentMethod === "BANK_TRANSFER" || formState.quickPaymentMethod === "AUTO_DEBIT" ? <label className="grid gap-2 text-sm font-bold"><span>통장 출금거래</span><select aria-label="간편지출 통장 출금거래" id="expense-withdrawal-source" className="h-12 rounded-lg border border-[var(--color-deep-cobalt)]/30 bg-white px-3" onChange={(event) => { const transaction = bankTransactionCandidates.find((item) => item.id === event.target.value); onChange("bankTransactionId", event.target.value); if (transaction) { const amount = String(transaction.withdrawalAmount); const sourceDate = transaction.sourceTransactionDate ?? transaction.transactedAt.slice(0, 10); onChange("actualExpenseDate", sourceDate); onChange("plannedPaymentDate", sourceDate); onChange("vendorName", transaction.counterparty || transaction.description); onChange("reason", transaction.description); onChange("singleItems", [createSingleExpenseItem({ itemName: transaction.description, quantity: "1", taxCategory: "NO_VAT", unitPrice: amount })]); onChange("accountAllocations", [createAccountAllocation({ amount, description: transaction.description })]); } }} value={formState.bankTransactionId}><option value="">미결의 출금거래 선택</option>{bankTransactionCandidates.map((transaction) => <option disabled={Boolean(transaction.linkedResolutionId)} key={transaction.id} value={transaction.id}>{transaction.transactedAt.slice(0, 10)} · {transaction.withdrawalAmount.toLocaleString("ko-KR")}원 · {transaction.counterparty || transaction.description}{transaction.linkedResolutionNo ? ` · ${transaction.linkedResolutionNo} 연결됨` : ""}</option>)}</select><span className="text-xs font-semibold text-[var(--color-stone)]">{formState.quickPaymentMethod === "AUTO_DEBIT" ? "정기·반복 지출로 기록하고 선택한 출금내역과 중복되지 않게 연결합니다." : "선택한 출금내역의 날짜·금액·거래처를 사용합니다."}</span></label> : null}
                {formState.quickPaymentMethod === "PERSONAL_PREPAID" ? <div className="grid gap-3 @lg:grid-cols-2"><TextInput label="실제 지출자" onChange={(value) => onChange("advancePayer", value)} value={formState.advancePayer} /><TextInput label="정산받을 사람" onChange={(value) => onChange("settlementRecipient", value)} value={formState.settlementRecipient} /></div> : null}
                {formState.quickPaymentMethod === "CASH" ? <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">현금영수증 또는 적격증빙을 첨부해야 하며, 관리자 설정 한도와 직접지출 정책을 그대로 적용합니다.</p> : null}
                {formState.quickPaymentMethod !== "CORPORATE_CARD" ? <p className="rounded-lg bg-white px-4 py-3 text-sm font-semibold text-[var(--color-stone)]">사용내용과 예산항목을 입력하면 예산 차감·처리자·증빙·수정이력을 간편 지출기록으로 남깁니다.</p> : null}
              </section>
            ) : null}
            {formState.inputMethod === "EVIDENCE_OCR" ? (
              <div className="rounded-xl border border-[var(--color-deep-cobalt)]/25 bg-[var(--color-morning-tint)]/45 px-5 py-4 text-sm">
                <p className="font-bold text-[var(--color-deep-cobalt)]">증빙자료를 올리면 거래처·실제 지출일·금액을 자동 입력합니다.</p>
                <p className="mt-1 text-[var(--color-stone)]">자동 입력된 값은 다음 단계에서 원본과 비교해 수정할 수 있습니다.</p>
              </div>
            ) : null}
            {isBatch && formState.inputMethod === "EXCEL" ? (
              <section className="grid gap-4 rounded-xl border border-[var(--color-deep-cobalt)]/25 bg-[var(--color-morning-tint)]/45 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold">프로젝트 일괄 지출내역 가져오기</h3>
                    <p className="mt-1 text-sm leading-6 text-[var(--color-stone)]">템플릿의 헤더를 유지한 CSV, XLSX 또는 XLS 파일을 올려주세요. 정상 행만 세부 지출내역에 반영됩니다.</p>
                  </div>
                  <Button onClick={onDownloadBatchImportTemplate} type="button" variant="outline">
                    <FileSpreadsheet className="size-4" />
                    입력 템플릿 받기
                  </Button>
                </div>
                <label className="flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-[var(--color-deep-cobalt)]/30 bg-white px-4 py-6 text-sm font-bold text-[var(--color-deep-cobalt)]">
                  <input accept=".csv,.tsv,.xlsx,.xls" aria-label="일괄 지출내역 파일 선택" className="sr-only" onChange={handleBatchImportChange} type="file" />
                  {batchImportFileName ? `${batchImportFileName} 다시 선택` : "CSV · XLSX · XLS 파일 선택"}
                </label>
                {batchImportError ? <p className="rounded-lg bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-bold text-[var(--color-tangerine)]" role="alert">{batchImportError}</p> : null}
                {batchImportResult ? (
                  <div className="grid gap-3">
                    <p className="text-sm font-bold" role="status">
                      전체 {batchImportResult.totalRowCount}행 · 반영 {batchImportResult.importedRows.length}행 · 오류 {batchImportResult.errors.length}행
                    </p>
                    {batchImportResult.errors.length ? (
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--color-tangerine)]/25 bg-white p-3" aria-label="일괄등록 오류 목록">
                        {batchImportResult.errors.map((error) => (
                          <p className="text-sm leading-6 text-[var(--color-tangerine)]" key={`${error.rowNumber}-${error.messages.join("-")}`}>
                            <strong>{error.rowNumber}행</strong> · {error.messages.join(" ")}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-lg bg-white px-4 py-3 text-sm font-bold text-[var(--color-green-ink)]">모든 행을 정상적으로 확인했습니다. 다음 단계에서 항목별 예산과 증빙을 검토해 주세요.</p>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}
            </> : null}
            {currentStep === 1 ? <section className="grid gap-4 rounded-xl border border-[var(--color-soft-border)] bg-white p-5">
              <div><h3 className="font-bold">작성 방식</h3><p className="mt-1 text-sm text-[var(--color-stone)]">일상·정기 지출은 바로 작성하고, 계약·고액·예산 외 지출은 승인된 기안을 연결합니다.</p></div>
              <div className="grid gap-3 @lg:grid-cols-2">
                <button aria-pressed={formState.creationSource === "DIRECT"} className={`rounded-xl border p-4 text-left ${formState.creationSource === "DIRECT" ? "border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)]/45" : "border-[var(--color-soft-border)]"}`} onClick={() => { onChange("creationSource", "DIRECT"); onChange("approvalDocumentId", ""); onChange("approvalDocumentNo", ""); }} type="button"><b>기안 없이 직접 작성</b><span className="mt-1 block text-xs text-[var(--color-stone)]">승인 예산 내 일상·정기 지출</span></button>
                <button aria-pressed={formState.creationSource === "APPROVAL_LINKED"} className={`rounded-xl border p-4 text-left ${formState.creationSource === "APPROVAL_LINKED" ? "border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)]/45" : "border-[var(--color-soft-border)]"}`} onClick={() => onChange("creationSource", "APPROVAL_LINKED")} type="button"><b>승인된 기안에서 작성</b><span className="mt-1 block text-xs text-[var(--color-stone)]">계약·고액·예산 외·의결 대상</span></button>
              </div>
              <div aria-live="polite" className={`rounded-xl border p-4 text-sm ${directPolicy.decision === "REQUIRED" ? "border-red-300 bg-red-50 text-red-800" : directPolicy.decision === "RECOMMENDED" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-300 bg-green-50 text-green-800"}`}><b>{directPolicy.decision === "REQUIRED" ? "기안 연결 필수" : directPolicy.decision === "RECOMMENDED" ? "기안 연결 권장" : "기안 없이 처리 가능"}</b><p className="mt-1">{directPolicy.reasons.join(" ")}</p></div>
              {formState.creationSource === "APPROVAL_LINKED" || directPolicy.decision === "REQUIRED" ? <label className="grid gap-2 text-sm font-bold"><span>승인된 기안 연결</span><select className="h-11 rounded-lg border bg-white px-3" onChange={(event) => { const selected = approvalDocuments.find((document) => document.id === event.target.value); onChange("approvalDocumentId", event.target.value); onChange("approvalDocumentNo", selected?.documentNo ?? ""); if (selected) { onChange("creationSource", "APPROVAL_LINKED"); onChange("subject", selected.title); onChange("projectName", selected.projectName ?? ""); if (!isBankPostApproval) onChange("vendorName", selected.counterpartyName ?? ""); onChange("budgetItem", selected.budgetItem ?? ""); if (!isBankPostApproval && selected.amount > 0) { onChange("singleItems", [createSingleExpenseItem({ itemName: selected.title, quantity: "1", taxCategory: "NO_VAT", unitPrice: String(selected.amount), vatAmount: 0 })]); onChange("accountAllocations", [createAccountAllocation({ accountTitle: selected.budgetItem || "미지정", amount: String(selected.amount), budgetItem: selected.budgetItem || "" })]); } } }} value={formState.approvalDocumentId}><option value="">문서번호·제목·거래처로 선택</option>{approvalDocuments.map((document) => <option key={document.id} value={document.id}>{document.documentNo} · {document.title} · {document.counterpartyName ?? "거래처 미지정"} · {document.amount.toLocaleString("ko-KR")}원</option>)}</select>{selectedApprovalDocument ? <span className="text-xs text-[var(--color-green-ink)]">승인완료 · 승인금액 {selectedApprovalDocument.amount.toLocaleString("ko-KR")}원</span> : null}</label> : null}
              {formState.creationSource === "DIRECT" ? <div className="grid gap-3"><label className="grid gap-2 text-sm font-bold"><span>기안 생략 사유</span><select id="expense-approval-source" className="h-11 rounded-lg border bg-white px-3" onChange={(event) => onChange("approvalSkipReason", event.target.value)} value={formState.approvalSkipReason}><option value="">근거 선택</option>{approvalSkipReasons.map(reason => <option key={reason}>{reason}</option>)}{directExpenseSettings.allowOtherApprovalSkipReason ?? true ? <option>기타</option> : null}</select></label>{formState.approvalSkipReason === "기타" ? <label className="grid gap-2 text-sm font-bold"><span>기타 생략 사유</span><input className="h-11 rounded-lg border px-3" onChange={(event) => onChange("approvalSkipReasonDetail", event.target.value)} placeholder="기안을 생략할 수 있는 구체적인 사유" value={formState.approvalSkipReasonDetail} /></label> : null}</div> : null}
            </section> : null}
            <FormSection layout="compact" title={currentStep === 1 ? "기본정보" : "지출내역·금액"}>
              {currentStep === 1 ? <>
              <TextInput label="결의서번호" readOnly value={formState.resolutionNo} />
              <TextInput label="작성일" readOnly value={formState.createdAt} />
              <TextInput label="회계 귀속일" onChange={(value) => onChange("accountingDate", value)} type="date" value={formState.accountingDate} />
              <TextInput label={isBankPostApproval ? "실제 출금일" : "실제 지출일"} onChange={(value) => onChange("actualExpenseDate", value)} readOnly={isBankPostApproval} type="date" value={formState.actualExpenseDate} />
              <TextInput label="작성자" readOnly value={formState.author} />
              {isBankPostApproval && formState.quickEntryMode !== "BUDGET_DIRECT" ? <fieldset className="grid gap-2 rounded-xl border border-[var(--color-soft-border)] bg-white p-4 focus:outline-blue-600 @lg:col-span-2" id="expense-withdrawal-source" tabIndex={-1}>
                <legend className="px-1 text-sm font-bold">통장 출금거래 연결</legend>
                <p className="text-xs font-semibold text-[var(--color-stone)]">같은 회계월과 회계 기준을 적용하는 거래만 함께 선택해줘.</p>
                {formState.bankTransactionId && !bankTransactionById.has(formState.bankTransactionId) ? <p className="text-xs font-semibold">저장된 출금거래 1건 · {formState.actualExpenseDate || "출금일 확인 필요"}</p> : null}
                {renderWithdrawalChoices()}
                <p className="text-xs font-semibold" role="status">{bankSourceStatus}{withdrawalAmount !== undefined ? ` · ${formatExpenseResolutionAmount(withdrawalAmount)}` : ""}</p>
              </fieldset> : null}
              {isBankPostApproval ? <TextInput label="거래처명" readOnly value={formState.vendorName} /> : null}
              {formState.expenseKind === "PERSONAL_REIMBURSEMENT" ? <><TextInput label="실제 지출자" onChange={(value) => onChange("advancePayer", value)} value={formState.advancePayer} /><TextInput label="정산받을 사람" onChange={(value) => onChange("settlementRecipient", value)} value={formState.settlementRecipient} /><TextInput label="조합의 정산일" onChange={(value) => onChange("settlementCompletedAt", value)} type="date" value={formState.settlementCompletedAt} /><div className="rounded-lg border bg-white px-4 py-3 text-sm font-bold">정산 상태: {formState.settlementCompletedAt ? "정산완료" : "정산예정"}</div></> : null}
              {formState.expenseTiming === "ADVANCE" ? <TextInput label={getExpenseDateLabel(formState.expenseTiming)} onChange={(value) => onChange("plannedPaymentDate", value)} type="date" value={formState.plannedPaymentDate} /> : null}
              <p className="rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--color-stone)] col-span-full">
                작성자는 로그인 사용자 기준으로 자동 입력되며 결재선과 별도로 관리됩니다.
              </p>
              <ProjectSelect year={projectYear(formState)} id="expense-project-name" className={`${expenseFieldClass} mt-1 block w-full`}
                placeholder="선택" value={formState.projectName} onChange={name => onChange("projectName", name)} />
              {formState.expenseTiming === "ADVANCE" ? (
                <label className={expenseLabelClass}>
                  <span>집행방식</span>
                  <select aria-label="집행방식" className={expenseFieldClass} onChange={(event) => onChange("executionMethod", event.target.value as ExecutionMethod)} value={formState.executionMethod}>
                    <option value="VENDOR_DIRECT">거래처 직접지급</option>
                    <option value="EMPLOYEE_ADVANCE">담당자 선지급</option>
                    <option value="CORPORATE_CARD">법인카드 사용승인</option>
                    <option value="AUTHORIZATION_ONLY">지급 없이 사용승인</option>
                  </select>
                </label>
              ) : null}
              {formState.expenseTiming === "REIMBURSEMENT" && !isBankPostApproval ? (
                <label className={expenseLabelClass}>
                  <span>비용부담 유형</span>
                  <select aria-label="비용부담 유형" className={expenseFieldClass} onChange={(event) => onChange("expenseBurdenType", event.target.value as ExpenseBurdenType)} value={formState.expenseBurdenType}>
                    <option value="EMPLOYEE_PREPAID">임직원 개인 선결제</option>
                    <option value="VENDOR_UNPAID">거래처 미지급 청구</option>
                    <option value="CORPORATE_CARD">법인카드 결제</option>
                    <option value="ORGANIZATION_PAID">조합계좌에서 이미 지급</option>
                    <option value="CASH">현금 사용</option>
                  </select>
                </label>
              ) : null}
              {formState.expenseTiming === "SETTLEMENT" ? (
                <label className="grid gap-1 text-sm font-semibold @lg:col-span-2">
                  <span>원 사전결의</span>
                  <select aria-label="원 사전결의" className={expenseFieldClass} onChange={(event) => onChange("originalResolutionId", event.target.value)} value={formState.originalResolutionId}>
                    <option value="">정산할 결의 선택</option>
                    {settlementCandidates.map((resolution) => <option key={resolution.id} value={resolution.id}>{resolution.resolutionNo} · {getResolutionSubject(resolution)} · {getEmployeeAdvanceSourceFacts(resolution).blockedReason ? "실제 지급 내역 확인 필요" : formatExpenseResolutionAmount(resolution.actualPaidAmount!)}</option>)}
                  </select>
                  {!settlementCandidates.length ? <span className="text-xs text-[var(--color-tangerine)]">지급완료된 담당자 선지급 결의가 없습니다.</span> : null}
                  {formState.originalResolutionId && getEmployeeAdvanceSourceFacts(settlementCandidates.find(resolution => resolution.id === formState.originalResolutionId)).blockedReason ? <span role="status" className="text-xs text-[var(--color-tangerine)]">{getEmployeeAdvanceSourceFacts(settlementCandidates.find(resolution => resolution.id === formState.originalResolutionId)).blockedReason}</span> : null}
                </label>
              ) : null}
              {isBatch ? (
                <>
                  <label className={expenseLabelClass}>
                    <span>지급처리 방식</span>
                    <select
                      className={expenseFieldClass}
                      onChange={(event) => onChange("batchPaymentMode", event.target.value as BatchPaymentMode)}
                      value={formState.batchPaymentMode}
                    >
                      <option value="GROUP">일괄 지급</option>
                      <option value="ITEM">항목별 지급</option>
                    </select>
                  </label>
                  <label className={expenseLabelClass}>
                    <span>전표 생성 방식</span>
                    <select
                      className={expenseFieldClass}
                      onChange={(event) => onChange("voucherCreationMode", event.target.value as VoucherCreationMode)}
                      value={formState.voucherCreationMode}
                    >
                      <option value="GROUP_VOUCHER">통합 전표</option>
                      <option value="ITEM_VOUCHER">항목별 전표</option>
                    </select>
                  </label>
                </>
              ) : null}
              </> : null}
              {currentStep === 2 ? (
              <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3 col-span-full">
                <div className="mb-4 grid gap-3 rounded-lg bg-[var(--color-cloud-veil)] p-3 text-sm @lg:grid-cols-2 @5xl:grid-cols-4">
                  <div><p className={expenseHintClass}>프로젝트</p><p className="mt-1 font-bold">{formState.projectName || "미선택"}</p></div>
                  <div><p className={expenseHintClass}>{isBankPostApproval ? "출금 원본" : "지급대상"}</p><p className="mt-1 font-bold">{isBankPostApproval ? bankSourceStatus : selectedPaymentTarget.label}</p></div>
                  <div><p className={expenseHintClass}>비용부담</p><p className="mt-1 font-bold">{getExpenseBurdenLabel(formState.expenseBurdenType)}</p></div>
                  <div className="flex items-end justify-between gap-2">{isBankPostApproval ? <p className="font-bold">추가 지급 없음</p> : <div><p className={expenseHintClass}>지급계좌</p><p className="mt-1 font-bold">{formState.paymentBank || "미입력"} {maskAccountNumber(formState.paymentAccountNo)}</p></div>}<Button onClick={() => setCurrentStep(1)} size="sm" type="button" variant="outline">기본정보 수정</Button></div>
                </div>
                 {formState.expenseTiming !== "ADVANCE" && !isBankPostApproval ? <div className="mb-4 grid gap-3 @lg:grid-cols-2"><TextInput label={getExpenseDateLabel(formState.expenseTiming)} onChange={(value) => onChange("plannedPaymentDate", value)} type="date" value={formState.plannedPaymentDate} /><TextInput label="거래처명" onChange={(value) => onChange("vendorName", value)} value={formState.vendorName} /></div> : null}
                 <section className="mb-4 rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4">
                   <div className="mb-3">
                     <h3 className="text-sm font-black">판매처 정보</h3>
                     <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">증빙에서 인식한 판매처 정보를 확인하고 필요한 경우 수정해줘.</p>
                   </div>
                   <div className="grid gap-3 @lg:grid-cols-2 @5xl:grid-cols-3">
                     <TextInput label="판매처 상호명" onChange={(value) => onChange("vendorName", value)} value={formState.vendorName} />
                     <TextInput label="사업자등록번호" onChange={(value) => onChange("vendorBusinessNumber", value)} value={formState.vendorBusinessNumber} />
                     <TextInput label="대표자명" onChange={(value) => onChange("vendorRepresentative", value)} value={formState.vendorRepresentative} />
                     <TextInput label="사업장 주소" onChange={(value) => onChange("vendorAddress", value)} value={formState.vendorAddress} />
                     <TextInput label="업태" onChange={(value) => onChange("vendorBusinessType", value)} value={formState.vendorBusinessType} />
                     <TextInput label="종목" onChange={(value) => onChange("vendorBusinessCategory", value)} value={formState.vendorBusinessCategory} />
                     <TextInput label="판매처 연락처" onChange={(value) => onChange("vendorContact", value)} value={formState.vendorContact} />
                   </div>
                 </section>
                <div className="mb-3 flex items-center justify-between gap-3 border-b border-[var(--color-soft-border)] pb-3">
                  <div>
                    <p className="text-sm font-bold text-[var(--color-midnight-ink)]">결의 입력</p>
                    <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">금액과 결의내용을 문서 기본값과 함께 입력합니다.</p>
                  </div>
                </div>

                {!isBatch ? (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className={expenseHintClass}>지출정보 요약</p>
                      <p className="mt-2 text-base font-bold text-[var(--color-midnight-ink)]">{getExpenseInfoSummary(formState)}</p>
                      <p className="mt-1 text-sm font-semibold text-[var(--color-deep-cobalt)]">증빙 권장: {formState.evidenceType}</p>
                    </div>
                    <Button className="rounded-full" onClick={() => setIsExpenseDetailOpen((current) => !current)} type="button" variant="outline">
                      지출정보 상세 수정
                    </Button>
                  </div>
                ) : (
                  <p className="rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] px-4 py-3 text-sm font-semibold text-[var(--color-stone)]">
                    일괄 지출결의의 총지급액은 세부 지출내역 합계로 자동 계산됩니다.
                  </p>
                )}

                {!isBatch && isExpenseDetailOpen ? (
                  <div className="mt-3 grid min-w-0 gap-3 @lg:grid-cols-2 @5xl:grid-cols-4 [&>*]:min-w-0 [&_input]:min-w-0 [&_input]:w-full [&_select]:min-w-0 [&_select]:w-full">
                    <label className={expenseLabelClass}>
                      <span>지출구분</span>
                      <select
                        className={expenseFieldClass}
                        onChange={(event) => onChange("expenseType", event.target.value as ExpenseResolutionType)}
                        value={formState.expenseType}
                      >
                        {expenseResolutionTypeOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={expenseLabelClass}>
                      <span>운영비 세부구분</span>
                      {salary ? <span>{formState.operationExpenseDetail || "급여"}</span> : chartDetails.length ? <select
                        className="h-10 min-w-0 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm"
                        value={formState.expenseDetailId}
                        onChange={event => {
                          const detail = chartDetails.find(d => d.id === event.target.value);
                          if (!detail) return;
                          onChange("expenseDetailId", detail.id);
                          onChange("operationExpenseDetail", detail.name);
                          onChange("budgetItem", detail.budgetItem);
                        }}
                      >
                        {!chartDetails.some(d => d.id === formState.expenseDetailId) && (
                          <option value={formState.expenseDetailId}>{formState.operationExpenseDetail || "계정과 세목 선택"}</option>
                        )}
                        {chartDetails.map(d => <option key={d.id} value={d.id}>
                          {d.groupName}{d.name === d.accountTitle ? "" : " > " + d.name} ({d.budgetItem})
                        </option>)}
                      </select> : <select
                        className={expenseFieldClass}
                        onChange={(event) => {
                          const detail = detailsByName.get(event.target.value);
                          onChange("operationExpenseDetail", event.target.value);
                          onChange("expenseDetailId", detail?.id ?? "");
                          if (detail) onChange("budgetItem", detail.budgetItem);
                        }}
                        value={formState.operationExpenseDetail}
                      >
                        {operatingExpenseDetailOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}{detailsByName.get(option)?.status === "POLICY_REVIEW" ? " · 정책 확인 필요" : ""}
                          </option>
                        ))}
                      </select>}
                    </label>
                    <label className={expenseLabelClass}>
                      <span>예산항목</span>
                      <select
                        className={expenseFieldClass}
                        id="expense-budget-item"
                        disabled={salary}
                        onChange={(event) => onChange("budgetItem", event.target.value)}
                        value={formState.budgetItem}
                      >
                        <option value="">선택</option>
                        {budgetItemOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </label>
                    <TextInput label="거래처명" onChange={(value) => onChange("vendorName", value)} value={formState.vendorName} />
                  </div>
                ) : null}

                {!isBatch ? (
                  <div className="mt-4 grid gap-4">
                    {isBankPostApproval && <label className="flex flex-wrap items-center gap-3 text-sm font-bold">출금 결제수단
                      <select className="rounded-lg border bg-white p-2" value={formState.bankPaymentLabel ?? ""} onChange={e => onChange("bankPaymentLabel", e.target.value)}>
                        <option value="">확인 필요</option><option value="카드결제">카드결제</option>
                        {cardMethods.slice(0, 3).map(method => <option key={method}>{method}</option>)}
                      </select>
                    </label>}
                    <SingleExpenseItemsEditor items={formState.singleItems} onAdd={onAddSingleItem} onChange={onSingleItemChange} onDelete={onDeleteSingleItem} />
                    <AccountAllocationEditor loading={isBudgetLoading} chartAccounts={accountNames} allocations={formState.accountAllocations} allocationTotal={accountAllocationTotal} budgetRecommendation={formState.budgetRecommendation} onAdd={onAddAccountAllocation} onChange={onAccountAllocationChange} onDelete={onDeleteAccountAllocation} totalAmount={totalAmount} />
                  </div>
                ) : null}

                <div className="mt-3 grid gap-3 @lg:grid-cols-2 @5xl:grid-cols-3">
                  {([["공급가액 합계",displayedSupplyAmount],["부가세 합계",displayedVatAmount],["총지급액",totalAmount]] as const).map(([label,amount]) => (
                    <div key={label} className="rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] px-4 py-3">
                      <p className="text-sm font-semibold text-[var(--color-stone)]">{label}</p>
                      <p className={label === "총지급액" ? "mt-2 text-xl font-bold" : "mt-2 text-lg font-bold"}>{formatExpenseResolutionAmount(amount)}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid gap-2 rounded-lg border border-[var(--color-soft-border)] bg-white p-3 text-sm @lg:grid-cols-2">
                  <p className={Math.abs(amountEquationDifference) <= 0.5 ? "font-bold text-[var(--color-green-ink)]" : "font-bold text-[var(--color-tangerine)]"}>{Math.abs(amountEquationDifference) <= 0.5 ? "✓ 공급가액 + 부가세 = 총액" : `! 공급가액과 부가세 합계가 총액과 ${formatExpenseResolutionAmount(Math.abs(amountEquationDifference))} 차이 납니다.`}</p>
                  {!isBatch ? <p className={Math.abs(allocationDifference) <= 0.5 ? "font-bold text-[var(--color-green-ink)]" : "font-bold text-[var(--color-tangerine)]"}>{Math.abs(allocationDifference) <= 0.5 ? "✓ 계정과목 분할합계 = 총지급액" : `! 계정과목 분할금액을 ${formatExpenseResolutionAmount(Math.abs(allocationDifference))} ${allocationDifference > 0 ? "늘려" : "줄여"}주세요.`}</p> : null}
                  {formState.expenseTiming === "SETTLEMENT" ? <p className="font-bold text-[var(--color-deep-cobalt)]">선지급액 - 실제 사용액 = {formatExpenseResolutionAmount(settlementDifference)}</p> : null}
                </div>
                {!budgetLinkPanel && isBankPostApproval && !isBatch && !reviewBudget.budgetId ? (
                  <p className="mt-3 text-sm font-semibold text-amber-900">공식 예산 세부항목과 귀속월을 연결해줘. 예산 외 지출이라면 집행 사유를 입력해줘.</p>
                ) : null}
                {!budgetLinkPanel && !projectBudget && annualBudget && projectedBudgetRemaining < 0 ? (
                  <p className="text-sm font-semibold text-[var(--color-tangerine)]">연간 승인예산이 {formatExpenseResolutionAmount(-projectedBudgetRemaining)} 부족해. 예산 조정이 반영되면 다시 확인해줘.</p>
                ) : null}
                {!budgetLinkPanel && ((!projectBudget && !annualBudget && projectedBudgetRemaining < 0) || (isBankPostApproval && !isBatch && !reviewBudget.budgetId)) ? (
                  <div className="mt-3">
                    <TextareaInput label={isBankPostApproval && !reviewBudget.budgetId ? "예산 외 집행 사유" : "예산초과 사유"} onChange={(value) => onChange("budgetOverReason", value)} value={formState.budgetOverReason} />
                  </div>
                ) : null}
                {!isEditing ? <div className="mt-3">
                  <TextareaInput id="expense-reason" label="지출사유" onChange={(value) => onChange("reason", value)} value={formState.reason} />
                  <OutingPicker key={formState.actualExpenseDate || formState.plannedPaymentDate} day={formState.actualExpenseDate || formState.plannedPaymentDate} value={formState.reason} apply={value=>onChange("reason",value)}/>
                </div> : null}
              </div>
              ) : null}
            </FormSection>
            </>
            ) : null}

            {currentStep === 2 && isBatch ? (
              <Suspense fallback={<p role="status">세부 내역 조회 중…</p>}>
              <BatchExpenseItemsSection
                loading={isBudgetLoading}
                onReady={batchFocus}
                accounts={allAccounts}
                batchSummary={batchSummary}
                items={batchSummary.items}
                onAddBatchItem={onAddBatchItem}
                onAttachBatchEvidence={onAttachBatchEvidence}
                onBatchItemChange={onBatchItemChange}
                onCopyBatchItem={onCopyBatchItem}
                onDeleteBatchItem={onDeleteBatchItem}
                onReviewBatchBudget={onReviewBatchBudget}
                showBusinessPurpose={!isEditing}
              />
              </Suspense>
            ) : null}

            {currentStep === 2 && formState.expenseTiming === "ADVANCE" && formState.executionMethod === "EMPLOYEE_ADVANCE" ? (
              <FormSection title="담당자 선지급 정보">
                <TextInput label="선지급일" onChange={(value) => onChange("advancePaidAt", value)} type="date" value={formState.advancePaidAt} />
                <TextInput label="선지급받는 사람" onChange={(value) => onChange("advancePayer", value)} value={formState.advancePayer} />
                <label className={expenseLabelClass}>
                  <span>선지급 방법</span>
                  <select
                    className={expenseFieldClass}
                    onChange={(event) => onChange("advancePaymentMethod", event.target.value as PaymentMethod)}
                    value={formState.advancePaymentMethod}
                  >
                    {["계좌이체", "카드결제", "현금", "기타"].map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                </label>
                <TextInput label="선지급 금액" onChange={(value) => onChange("advancePaidAmount", value)} type="number" value={formState.advancePaidAmount} />
                <TextInput label="정산기한" onChange={(value) => onChange("settlementDueDate", value)} type="date" value={formState.settlementDueDate} />
                <TextInput label="정산담당자" onChange={(value) => onChange("settlementManager", value)} value={formState.settlementManager} />
              </FormSection>
            ) : null}

            {currentStep === 2 && formState.expenseTiming === "REIMBURSEMENT" ? (
              <FormSection title="사후 지출 정보">
                <TextInput label="비용부담자" onChange={(value) => onChange("advancePayer", value)} value={formState.advancePayer} />
                <TextInput label="실제 사용금액" onChange={(value) => onChange("actualUsedAmount", value)} type="number" value={formState.actualUsedAmount} />
                <TextareaInput description={isEditing ? "지출 후에 결의를 올리게 된 경위를 적어주세요." : undefined} id="expense-post-approval-reason" label={isEditing ? "사후결의 사유" : "사후 지출사유"} onChange={(value) => onChange("postApprovalReason", value)} value={formState.postApprovalReason} />
              </FormSection>
            ) : null}

            {currentStep === 2 && formState.expenseTiming === "SETTLEMENT" ? (
              <FormSection title="선지급금 정산 정보">
                <TextInput label="선지급일" onChange={(value) => onChange("advancePaidAt", value)} type="date" value={formState.advancePaidAt} />
                <TextInput label="선지급액" onChange={(value) => onChange("advancePaidAmount", value)} type="number" value={formState.advancePaidAmount} />
                <TextInput label="실제 사용액" onChange={(value) => onChange("actualUsedAmount", value)} readOnly={isBatch && formState.inputMethod === "EVIDENCE_OCR"} type="number" value={formState.actualUsedAmount} />
                <label className={expenseLabelClass}>
                  <span>차액 처리</span>
                  <select
                    className={expenseFieldClass}
                    disabled={isBatch && formState.inputMethod === "EVIDENCE_OCR"}
                    onChange={(event) => onChange("settlementDifferenceAction", event.target.value as ResolutionFormState["settlementDifferenceAction"])}
                    value={formState.settlementDifferenceAction}
                  >
                    {["차액없음", "추가지급", "환급필요"].map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3">
                  <p className="text-sm font-semibold text-[var(--color-stone)]">정산 차액</p>
                  <p className="mt-2 text-lg font-bold">{settlementDifference > 0 ? `반납액 ${formatExpenseResolutionAmount(settlementDifference)}` : settlementDifference < 0 ? `추가 지급액 ${formatExpenseResolutionAmount(Math.abs(settlementDifference))}` : "차액 없음"}</p>
                </div>
                {isBatch && formState.inputMethod === "EVIDENCE_OCR" ? (
                  <div className="grid gap-2 rounded-lg border border-[var(--color-soft-border)] bg-white p-3 text-sm @lg:col-span-2">
                    <p className="font-bold">영수증 정산 대사</p>
                    <p>전체 {batchEvidenceSettlement.totalCount}개 · 확정 {batchEvidenceSettlement.confirmedCount}개 · 확인 대기 {batchEvidenceSettlement.pendingCount}개 · 실패 {batchEvidenceSettlement.failedCount}개</p>
                    <p>확정 영수증 합계 <strong>{formatExpenseResolutionAmount(batchEvidenceSettlement.confirmedReceiptTotal)}</strong></p>
                    <p className={batchEvidenceSettlement.canApprove ? "font-bold text-[var(--color-green-ink)]" : "font-bold text-[var(--color-tangerine)]"}>{batchEvidenceSettlement.canApprove ? "정산 대사가 완료되었습니다." : batchEvidenceSettlement.errors.join(" ")}</p>
                  </div>
                ) : null}
                <TextareaInput id="expense-settlement-reason" label="정산사유" onChange={(value) => onChange("postApprovalReason", value)} value={formState.postApprovalReason} />
              </FormSection>
            ) : null}

            {showEvidence ? <CollapsibleFormSection defaultOpen summary={`${formState.evidenceType} · ${formState.evidenceFiles.length}개 첨부`} title="증빙자료·OCR 결과">
              {formState.quickEntryMode === "BUDGET_DIRECT" && formState.quickPaymentMethod === "CORPORATE_CARD" ? (
                <fieldset className="grid gap-3 rounded-xl border border-[var(--color-deep-cobalt)]/20 bg-[var(--color-morning-tint)]/35 p-4 col-span-full">
                  <legend className="px-1 text-sm font-bold">영수증 또는 대체증빙 상태</legend>
                  <div className="grid gap-2 @@lg:grid-cols-2 @5xl:grid-cols-4">
                    {[
                      { kind: "CARD_RECEIPT", label: "영수증 있음", reason: "", status: "QUALIFIED" },
                      { kind: "OTHER_ALTERNATIVE", label: "카드 승인내역으로 대체", reason: "공용 법인카드 승인내역으로 대체", status: "ALTERNATIVE" },
                      { kind: "NONE", label: "영수증 분실", reason: "영수증 분실 · 공용 법인카드 사용내역 확인 필요", status: "NONE" },
                      { kind: "NONE", label: "영수증 미발행", reason: "영수증 미발행 · 공용 법인카드 사용내역 확인 필요", status: "NONE" },
                    ].map((option) => {
                      const selected = option.reason ? formState.missingEvidenceReason === option.reason : formState.evidenceKind === "CARD_RECEIPT" && !formState.missingEvidenceReason;
                      return <button aria-pressed={selected} className={`rounded-lg border px-3 py-3 text-left text-sm font-bold ${selected ? "border-[var(--color-deep-cobalt)] bg-white text-[var(--color-deep-cobalt)]" : "border-[var(--color-soft-border)] bg-white/70"}`} key={option.label} onClick={() => { onChange("evidenceKind", option.kind as EvidenceKind); onChange("evidenceStatus", option.status as EvidenceStatus); onChange("missingEvidenceReason", option.reason); }} type="button">{option.label}</button>;
                    })}
                  </div>
                  {formState.evidenceStatus === "NONE" || formState.evidenceStatus === "DEFICIENT" || formState.evidenceStatus === "ALTERNATIVE" ? <p className="text-xs font-semibold text-[var(--color-stone)]">증빙이 없어도 제출할 수 있지만, 사유와 함께 결재권자의 추가 확인 대상으로 표시됩니다.</p> : null}
                </fieldset>
              ) : null}
              {vendorRegistrationNotice ? <p className="rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-sprout)] px-4 py-3 text-sm font-bold text-[var(--color-green-ink)]">{vendorRegistrationNotice}</p> : null}
              <label className={expenseLabelClass}><span>증빙 유형</span><select className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3" onChange={(event) => onChange("evidenceKind", event.target.value as EvidenceKind)} value={formState.evidenceKind}><option value="E_TAX_INVOICE">전자세금계산서</option><option value="INVOICE">계산서</option><option value="CARD_RECEIPT">카드매출전표</option><option value="CASH_RECEIPT">현금영수증</option><option value="SIMPLE_RECEIPT">간이영수증</option><option value="BANK_TRANSFER">계좌이체확인증</option><option value="TRANSACTION_STATEMENT">거래명세서</option><option value="BILL">청구서</option><option value="EXPENSE_FACT_CONFIRMATION">지출사실확인서</option><option value="OTHER_ALTERNATIVE">기타 대체증빙</option><option value="NONE">증빙 없음</option></select></label>
              <label className={expenseLabelClass}><span>증빙 상태</span><select className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3" onChange={(event) => onChange("evidenceStatus", event.target.value as EvidenceStatus)} value={formState.evidenceStatus}><option value="QUALIFIED">적격증빙</option><option value="GENERAL">일반증빙</option><option value="ALTERNATIVE">대체증빙</option><option value="DEFICIENT">증빙불비</option><option value="NONE">증빙 없음</option></select></label>
              {formState.evidenceKind === "EXPENSE_FACT_CONFIRMATION" ? <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900 col-span-full">지출사실확인서는 지출결의서를 대체하지 않으며 적격증빙으로 처리되지 않습니다.</p> : null}
              <TextInput label="출력 증빙·대체증빙 설명" onChange={(value) => onChange("missingEvidenceReason", value)} value={formState.missingEvidenceReason} />
              <label className={expenseLabelClass}>
                <span>거래 증빙 종류</span>
                <select
                  className={expenseFieldClass}
                  onChange={(event) => onChange("evidenceType", event.target.value as EvidenceType)}
                  value={formState.evidenceType}
                >
                  {transactionEvidenceTypeOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-1 text-sm font-semibold @lg:col-span-2">
                <span>증빙자료</span>
                <button
                  className="min-h-24 cursor-pointer rounded-lg border border-dashed border-[var(--color-soft-border)] bg-white px-4 text-center text-sm text-[var(--color-stone)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-deep-cobalt)] disabled:cursor-wait"
                  disabled={isEvidenceUploading}
                  id="expense-evidence-add"
                  onClick={() => evidenceFileInputRef.current?.click()}
                  type="button"
                >
                  {isEvidenceUploading ? "최대 3개씩 안전한 저장소에 업로드 중입니다…" : isBatch && formState.inputMethod === "EVIDENCE_OCR" ? `영수증을 여러 개 선택하세요. 최대 10개 · 현재 ${formState.evidenceFiles.length}개` : "PDF, 이미지, TXT, CSV 증빙을 선택하세요. 최대 10MB"}
                </button>
              </div>
              {isBatch && formState.inputMethod === "EVIDENCE_OCR" ? (
                <div className="grid gap-2 rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-3 text-sm col-span-full @3@5xl:grid-cols-4">
                  <p><span className="block text-xs font-bold text-[var(--color-stone)]">전체 증빙</span><strong>{batchEvidenceSettlement.totalCount}개</strong></p>
                  <p><span className="block text-xs font-bold text-[var(--color-stone)]">확정 합계</span><strong>{formatExpenseResolutionAmount(batchEvidenceSettlement.confirmedReceiptTotal)}</strong></p>
                  <p><span className="block text-xs font-bold text-[var(--color-stone)]">선지급액</span><strong>{formatExpenseResolutionAmount(toNumber(formState.advancePaidAmount))}</strong></p>
                  <p><span className="block text-xs font-bold text-[var(--color-stone)]">정산 결과</span><strong>{batchEvidenceSettlement.action === "REFUND_REQUIRED" ? `반납 ${formatExpenseResolutionAmount(batchEvidenceSettlement.refundAmount)}` : batchEvidenceSettlement.action === "ADDITIONAL_PAYMENT" ? `추가 지급 ${formatExpenseResolutionAmount(batchEvidenceSettlement.additionalPaymentAmount)}` : "차액 없음"}</strong></p>
                </div>
              ) : null}
              {formState.evidenceFiles.length ? (
                <div className="grid gap-3 col-span-full" aria-label="첨부 증빙 목록">
                  {formState.evidenceFiles.map((file) => (
                    <article className="rounded-xl border border-[var(--color-soft-border)] bg-white p-4" key={file.id}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-bold">{file.fileName}</p>
                          <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">{file.evidenceType} · {formatFileSize(file.fileSize)} · {file.ocrData.provider === "OPENAI" ? "OpenAI 비전" : file.ocrData.provider === "EMBEDDED_TEXT" ? "PDF 내장문자" : "로컬 OCR(Tesseract)"} · {file.ocrStatus === "EXTRACTED" ? "추출값 검토 필요" : file.ocrStatus === "CONFIRMED" ? "추출값 확인완료" : file.ocrStatus === "FAILED" ? "OCR 처리 실패 · 직접 입력 필요" : "OCR 검토 필요"}{file.ocrData.confidence !== undefined ? ` · 인식률 ${file.ocrData.confidence}%` : ""}</p>
                          {file.ocrData.normalizedEvidenceType ? <p className="mt-2 text-xs font-bold text-[var(--color-deep-cobalt)]">인식 유형: {file.ocrData.normalizedEvidenceType} · 분류 신뢰도: {file.ocrData.classificationConfidence ?? "낮음"}</p> : null}
                          {file.ocrData.classificationReasons?.length ? <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">판정 근거: {file.ocrData.classificationReasons.join(", ")}</p> : null}
                          {file.ocrData.processingNote ? <p className="mt-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800">{file.ocrData.processingNote}</p> : null}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={() => void onOpenEvidenceOriginal(file.storagePath)} size="sm" type="button" variant="outline">원본 보기</Button>
                          <Button onClick={() => onRemoveEvidenceFile(file.id)} size="sm" type="button" variant="outline">목록에서 제거</Button>
                          {file.ocrJobId ? <Button onClick={() => void onRetryEvidenceFile(file.id)} size="sm" type="button" variant="outline">다시 분석</Button> : null}
                        </div>
                      </div>
                      {Object.keys(file.ocrData).length ? (
                        <div className="mt-3 grid gap-2 rounded-lg bg-[var(--color-cloud-veil)] p-3 text-sm @3xl:grid-cols-5">
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="거래처" value={file.ocrData.issuer ?? "-"} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="사업자등록번호" value={file.ocrData.issuerBusinessNumber ?? "-"} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="대표자" value={file.ocrData.issuerRepresentative ?? "-"} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="증빙일" value={file.ocrData.documentDate ?? "-"} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="공급가액" value={file.ocrData.supplyAmount === undefined ? "-" : formatExpenseResolutionAmount(file.ocrData.supplyAmount)} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="부가세" value={file.ocrData.vatAmount === undefined ? "-" : formatExpenseResolutionAmount(file.ocrData.vatAmount)} />
                          <OcrValue confirmed={file.ocrStatus === "CONFIRMED"} label="합계" value={file.ocrData.totalAmount === undefined ? "-" : formatExpenseResolutionAmount(file.ocrData.totalAmount)} />
                          <div className="col-span-full">
                            <div className="flex flex-wrap gap-2"><Button disabled={file.ocrStatus === "CONFIRMED"} onClick={() => void handleApplyEvidenceOcr(file.id)} size="sm" type="button">
                              {file.ocrStatus === "CONFIRMED" ? "추출값 반영완료" : "추출값을 결의서에 반영"}
                            </Button>{ocrUndoSnapshot ? <Button onClick={restoreBeforeOcr} size="sm" type="button" variant="outline">자동입력 이전으로 되돌리기</Button> : null}</div>
                          </div>
                          {file.ocrData.recognizedText ? (
                            <details className="col-span-full rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2">
                              <summary className="cursor-pointer font-bold">인식된 원문 확인</summary>
                              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-[var(--color-stone)]">{file.ocrData.recognizedText}</pre>
                            </details>
                          ) : null}
                          {duplicateEvidenceIds.has(file.id) ? <p className="col-span-full rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-xs font-bold text-[var(--color-tangerine)]">같은 거래처·날짜·금액의 증빙이 이미 첨부되어 있습니다. 중복 영수증인지 확인해줘.</p> : null}
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
              ) : null}
            </CollapsibleFormSection> : null}

            {currentStep === 1 && !isCorporateCardPayment && !isBankPostApproval ? <CollapsibleFormSection summary={getPaymentTargetHeaderSummary(selectedPaymentTarget, formState)} title="지급정보">
              <TextInput label="거래처명" onChange={(value) => onChange("vendorName", value)} value={formState.vendorName} />
              <label className="grid gap-1 text-sm font-semibold @lg:col-span-2">
                <span>지급대상</span>
                <select
                  className={expenseFieldClass}
                  onChange={(event) => onChange("paymentTargetId", event.target.value)}
                  value={formState.paymentTargetId}
                >
                  {paymentTargets.map((target) => (
                    <option key={target.id} value={target.id}>
                      {target.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3 @lg:col-span-2">
                <p className={expenseHintClass}>{selectedPaymentTarget.sourceLabel}</p>
                <p className="mt-2 text-base font-bold text-[var(--color-midnight-ink)]">{getPaymentTargetSummary(selectedPaymentTarget, formState)}</p>
                <p className="mt-1 break-keep text-sm font-semibold text-[var(--color-stone)]">
                  {selectedPaymentTarget.id === "manual"
                    ? "이번 결의서에 입력한 지급정보이며, 실제 지급 전 회계담당자가 최종 확인합니다."
                    : "등록된 기본 지급정보를 불러오며, 실제 지급 전 회계담당자가 최종 확인합니다."}
                </p>
              </div>
              <TextInput label="지급은행" onChange={(value) => onChange("paymentBank", value)} value={formState.paymentBank} />
              <TextInput label="지급계좌번호" onChange={(value) => onChange("paymentAccountNo", value)} value={formState.paymentAccountNo} />
              <TextInput label="예금주" onChange={(value) => onChange("accountHolder", value)} value={formState.accountHolder} />
            </CollapsibleFormSection> : null}
            {currentStep === 1 && isCorporateCardPayment ? <section className="rounded-xl border border-[var(--color-green-ink)]/25 bg-[var(--color-mint-wash)] px-5 py-4"><h3 className="font-bold text-[var(--color-green-ink)]">공용 법인카드 결제완료</h3><p className="mt-1 text-sm font-semibold text-[var(--color-stone)]">이미 법인카드로 결제한 건이므로 지급대상·지급계좌를 입력하지 않으며 별도 계좌이체도 발생하지 않습니다.</p></section> : null}

            {showRelatedInformation ? <FormSection title="계약·회의 연결">
              <TextInput label="관련계약" onChange={(value) => onChange("relatedContract", value)} value={formState.relatedContract} />
              <TextInput label="관련회의/의결" onChange={(value) => onChange("relatedMeeting", value)} value={formState.relatedMeeting} />
            </FormSection> : null}

            {showRelatedInformation ? <CollapsibleFormSection summary={formState.memo.trim() ? "내부메모 입력됨" : "내부메모 없음"} title="기타">
              <TextareaInput label="내부메모" onChange={(value) => onChange("memo", value)} value={formState.memo} />
            </CollapsibleFormSection> : null}
          </div>

          {!isEditing || currentStep === 2 || currentStep === 3 ? <aside className="min-w-0 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-3">
            {!isEditing && !isApprovalReview ? <section className="mb-3 rounded-lg bg-white p-3">
              <h3 className="text-base font-bold">현재 결의 요약</h3>
              <div className="mt-3 grid gap-2 text-sm">
                {isBankPostApproval ? <BudgetRow label="출금 처리" value="추가 지급 없음" /> : <BudgetRow label={isCorporateCardPayment ? "결제수단" : "지급대상"} value={isCorporateCardPayment ? "공용 법인카드 · 별도 지급 없음" : selectedPaymentTarget.label} />}
                <BudgetRow label={isBankPostApproval ? "실제 출금일" : "지출예정일"} value={isBankPostApproval ? formState.actualExpenseDate || "연결 대기" : formState.plannedPaymentDate} />
                <BudgetRow label={isBankPostApproval ? "기존 출금금액" : "총지급액"} value={isBankPostApproval && withdrawalAmount === undefined ? "—" : formatExpenseResolutionAmount(withdrawalAmount ?? totalAmount)} />
                {isBankPostApproval ? <BudgetRow label="출금 원본" value={bankSourceStatus} /> : null}
                <BudgetRow label="예산상태" value={budgetSnapshot.budgetCheckStatus} />
              </div>
            </section> : null}

            {currentStep === 2 ? <section className="mb-3 rounded-lg bg-white p-3">
              {budgetInspector(false)}
              {!!budgetSnapshot.unresolvedCount && <p className="mt-2 text-sm text-amber-800">월 예산·마감에서 귀속 확인 필요 {budgetSnapshot.unresolvedCount}건</p>}
            </section> : null}

            {currentStep === 3 ? <><section className="mb-3 rounded-lg bg-white p-3">
              <h3 className="text-base font-bold" id="expense-approval-review-title" tabIndex={-1}>승인 전 확인</h3>
              {(sourceReview || (bankEdit && !approvalBlockReason)) && !isBudgetLoading && !isEvidenceUploading ? (
                <div className={approvalBlockReason ? "mt-2 text-sm text-amber-900" : "mt-2 text-sm text-emerald-800"} role="status">
                  <strong>{reviewStatus}</strong>
                  {approvalBlockReason ? <p>{approvalBlockReason}</p> : null}
                  {/계정 연결/.test(sourceApprovalError ?? "") ? <a className="underline" href="/finance/expense-authorizations" target="_blank" rel="noreferrer">결재 계정 확인</a> : null}
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-x-3 text-xs font-semibold text-[var(--color-stone)]">
                {isBankPostApproval && bankSourceCount > 0 ? <span>통장 거래 {bankSourceCount}건 연결</span> : null}
                {sourceReview && linkedBank?.withdrawalAmount === totalAmount ? <span>출금액 일치</span> : null}
                {sourceReview && documentPreview?.voucherNo ? <span>전표 {documentPreview.voucherNo}</span> : null}
                <span>{evidenceCount ? `증빙 ${evidenceCount}건` : hasEvidenceReason ? "미첨부 사유 입력됨" : "증빙 확인 필요"}</span>
              </div>
              {!isBudgetLoading && (isBatch ? (
                <p className="mt-4 border-t border-[var(--color-soft-border)] pt-3 text-sm font-semibold">
                  항목별 예산 확인 · {batchSummary.overBudgetItemCount ? `예산초과 ${batchSummary.overBudgetItemCount}건` : "예산초과 없음"}
                </p>
              ) : needsBudgetLink && !budgetError ? (
                <div className="mt-4 border-t border-[var(--color-soft-border)] pt-3">
                  <h3 className="text-base font-bold">예산 판단</h3>
                  <p className="mt-1 text-sm font-semibold text-amber-900">공식 예산 귀속 확인 필요</p>
                </div>
              ) : (
                <>
                  {budgetInspector(true)}
                  {automaticBudget ? <p className="mt-2 text-xs font-semibold text-[var(--color-stone)]">{automaticBudget.form.operationExpenseDetail} · {reviewBudget.budgetPeriod} · {automaticBudgetShortage ? "예산 부족" : "승인요청 시 자동 연결"}</p> : null}
                </>
              ))}
              <div className="mt-3 grid gap-2">
                {incompleteReviewItems.filter((item) => item.label !== "예산 확인").map((item) => (
                  <div className="flex items-center gap-2 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold text-[var(--color-tangerine)]" key={item.label}>
                    <span className="min-w-0 flex-1">
                      <span className="block">{isEditing && item.label === "지출사유 입력" ? "업무목적 입력" : item.label}</span>
                      {getReviewSuggestion(item.label) ? <span className="mt-0.5 block truncate text-[10px] font-semibold text-[var(--color-stone)]">추천: {getReviewSuggestion(item.label)}</span> : null}
                    </span>
                    {getReviewSuggestion(item.label) ? <button className="rounded-full border border-current bg-white px-2 py-1 text-[10px] font-black" onClick={() => applyReviewSuggestion(item.label)} type="button">추천 적용</button> : null}
                    <button className="rounded-full border border-current bg-white px-2 py-1 text-[10px] font-black" onClick={() => moveToReviewField(item.label)} type="button">{getReviewSuggestion(item.label) ? "직접 입력" : "확인하기"}</button>
                  </div>
                ))}
              </div>
            </section>
            <h3 className="text-base font-bold">결재선</h3>
            <p className="text-sm text-[var(--color-stone)]">{selectedApprovalRoute?.approvalLine.map((step) => `${step.approver} ${step.role}`).join(" → ")}</p>
            <details open={formState.approvalRecordKind === "HISTORICAL"} className="mt-2 border-t border-[var(--color-soft-border)] pt-2">
            <summary className="cursor-pointer text-sm font-semibold">결재선 설정</summary>
            <ExpenseApprovalPolicyFields kind={formState.approvalRecordKind} originalDate={formState.originalApprovalDate} originalReference={formState.originalApprovalReference} canRestore={canRestoreHistorical} onKind={value => onChange("approvalRecordKind", value)} onDate={value => onChange("originalApprovalDate", value)} onReference={value => onChange("originalApprovalReference", value)} />
            {selectedApprovalRoute ? <>
            {selectedApprovalRoute.error ? <p role="alert" className="mt-2 text-xs text-red-700">{selectedApprovalRoute.error}</p> : null}
            <div className="mt-3 grid gap-2">
              {staff ? <p className="text-xs text-slate-600">작성자에 따라 교차검토자와 최종결재자가 자동 지정됩니다.</p> : expenseApprovalRouteOptions.map((option) => {
                if (isBankPostApproval && resolveBankPostApprovalRoute(option.route, formState.author) !== option.route) return null;
                const selected = route === option.route;
                const routeIssue = buildExpenseApprovalRoute(option.route, approvalReferenceDate).error;
                return (
                  <button
                    aria-pressed={selected}
                    disabled={Boolean(routeIssue)}
                    title={routeIssue || option.description}
                    className={`rounded-xl border px-3 py-3 text-left ${selected ? "border-[var(--color-deep-cobalt)] bg-blue-50" : "border-[var(--color-soft-border)] bg-white"}`}
                    key={option.route}
                    onClick={() => onChange("approvalRoute", option.route)}
                    type="button"
                  >
                    <span className="block text-sm font-black">{option.route === "SECRETARY_CHAIR" && approvalReferenceDate < directorAppointment.approvalFrom ? "오학동 작성 · 안동연 결재" : option.label}</span>
                  </button>
                );
              })}
            </div>
            </> : <p className="mt-3 text-sm font-semibold text-amber-900" role="status">원문 결재일 확인 필요</p>}
            </details>
            </> : null}
            {currentStep === 2 ? debitPreview : null}
          </aside> : null}
        </div>
        </>}
        </div>

        <footer className="max-h-[45dvh] shrink-0 overflow-y-auto border-t border-[var(--color-soft-border)] bg-white px-3 py-2">
          {isEditing && editingApprovalStatus === "승인대기" ? <p className="w-full text-sm font-medium text-[var(--color-stone)]">수정사항을 저장하면 작성중으로 돌아갑니다. 결재를 다시 요청해야 합니다.</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button className="mr-auto" disabled={isSaving || isEvidenceUploading} onClick={onCancel} variant="outline">취소</Button>
            {!quick && !isEditing && (currentStep === 2 || currentStep === 3) ? <Button className="rounded-full" onClick={() => setCurrentStep(currentStep === 3 ? 2 : 1)} variant="outline">이전</Button> : null}
            {isEditing && isApprovalReview ? (
              <Button className="rounded-full" disabled={isSaving} onClick={() => moveToField("overview", "expense-reason")} type="button" variant="outline">검토 닫기</Button>
            ) : null}
            <Button disabled={busy} className="rounded-full" onClick={() => void handleSaveDraft()} variant={isEditing && currentStep !== 3 ? "default" : "outline"}>{isSaving ? "저장 중…" : isEditing ? "수정사항 저장" : hasUnlinkedCorporateCard ? "카드 사용 임시등록" : "임시저장"}</Button>
            {assistant.saveNext && !isBatch && (quick || isBankPostApproval || formState.cardTransactionId) &&
              <Button type="button" disabled={busy || totalAmount <= 0} variant="outline" onClick={() => void assistant.saveNext?.()}>저장 후 다음 거래</Button>}
            {quick && <Button disabled={busy || Boolean(quickError)} type="button" onClick={onRequestApproval}>결재 상신</Button>}
            {!quick && !isEditing && (currentStep === 1 || currentStep === 2) ? (
              <Button className="rounded-full" onClick={() => moveToField(currentStep === 1 ? 2 : 3, "expense-edit-details")} variant="outline">다음 단계</Button>
            ) : null}
          </div>
        </footer>
          </section>
        </div>
      </dialog>
  );
}
