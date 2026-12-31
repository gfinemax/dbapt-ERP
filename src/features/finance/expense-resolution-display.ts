import type { ManagedExpenseResolution, ResolutionFormState, SingleExpenseItem } from "./expense-resolution-types";
import { normalizeExpenseTiming, type ExpenseTiming } from "./expense-resolution-domain";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { accountDisplay } from "./expense-account-display";

export function receiptCount(files: ManagedExpenseResolution["evidenceFiles"]) {
  return (files ?? []).filter(file => {
    const type = file.ocrData?.normalizedEvidenceType || file.evidenceType;
    return ["영수증", "현금영수증", "카드매출전표", "신용카드매출전표"].includes(type);
  }).length;
}

export function isPostApprovalResolution(resolution: {
  expenseKind?: string;
  isPostApproval?: boolean;
}) {
  return resolution.isPostApproval === true || resolution.expenseKind === "BANK_POST_APPROVAL";
}

export type ExpenseSubjectFields = Pick<ManagedExpenseResolution,
  "accountAllocations" | "actualExpenseDate" | "expenseKind" | "isPostApproval"
  | "reason" | "resolutionType" | "subject" | "vendorName"
> & Partial<Pick<ManagedExpenseResolution, "approvalStatus" | "projectName" | "operationExpenseDetail">>;

const postApprovalPurposeNote = "이미 집행된 지출에 대한 사후결의임.";

function getImportedExpensePurpose(date: string | undefined, vendor: string) {
  return date && vendor ? `${date} 조합 운영계좌에서 지급된 ${vendor} 거래를 개별 사후결의함.` : "";
}

function getPurposeDetail(value: string | undefined, importedPurpose: string) {
  const text = value?.trim() ?? "";
  const purpose = text.endsWith(`\n${postApprovalPurposeNote}`) ? text.slice(0, -(postApprovalPurposeNote.length + 1)).trim() : text;
  return importedPurpose && purpose.startsWith(importedPurpose)
    ? purpose.slice(importedPurpose.length).trim().replace(/^\(([\s\S]*)\)$/u, "$1").trim()
    : purpose;
}

// Remove calendar dates, but keep billing periods ("11월"), amounts and reference numbers.
export function cleanExpenseSubject(value?: string) {
  const original = value?.trim() ?? "";
  const text = original
    .replace(/(?<!\d)(?:19|20)\d{2}[-./]\s*(?:0?[1-9]|1[0-2])[-./]\s*(?:0?[1-9]|[12]\d|3[01])\.?(?!\d)/gu, " ")
    .replace(/(?<!\d)(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/gu, " ")
    .replace(/(?<!\d)(?:(?:19|20)\d{2}년\s*)?(?:0?[1-9]|1[0-2])월\s*(?:0?[1-9]|[12]\d|3[01])일/gu, " ");
  if (text === original) return original;
  return text
    .replace(/\(\s*\)|\[\s*\]/gu, " ")
    .replace(/^[\s·~:–-]+|[\s·~:–-]+$/gu, "")
    .replace(/\s+/gu, " ");
}

export function getAllocationSubject(allocations: ExpenseSubjectFields["accountAllocations"], importedPurpose = "") {
  const notes = (allocations ?? []).map(item => cleanExpenseSubject(getPurposeDetail(item.description, importedPurpose)));
  return [...new Set(notes.filter(Boolean))].join(" · ").slice(0, 60).trim();
}

export function subjectAfterAllocationEdit(form: ResolutionFormState, allocations: ResolutionFormState["accountAllocations"]) {
  const followsMemo = (form.expenseKind === "BANK_POST_APPROVAL" || form.cardTransactionId)
    && form.subject === getAllocationSubject(form.accountAllocations);
  return followsMemo ? getAllocationSubject(allocations) : form.subject;
}

// The document, list and exports must agree with the editable subject.
export function getResolutionSubject(resolution: ExpenseSubjectFields) {
  return getExpenseSubjectPresentation(resolution).title;
}

export function getExpenseSubjectPresentation(resolution: ExpenseSubjectFields): { title: string; suggestion?: string; needsDetail?: boolean } {
  const subject = cleanExpenseSubject(resolution.subject);
  const vendor = resolution.vendorName?.trim() ?? "";
  const date = resolution.actualExpenseDate;
  const imported = getImportedExpensePurpose(date, vendor);
  if (!subject) {
    const fallback = resolution.resolutionType === "BATCH" ? resolution.projectName : resolution.operationExpenseDetail;
    return { title: getAllocationSubject(resolution.accountAllocations, imported) || cleanExpenseSubject(fallback) || cleanExpenseSubject(vendor) || "건명 미입력" };
  }
  if (!isPostApprovalResolution(resolution) || vendor === "다수 거래처") return { title: subject };

  if (!vendor) {
    const datedDraft = subject !== resolution.subject?.trim() && subject.endsWith(" 사후결의");
    return { title: (datedDraft && getAllocationSubject(resolution.accountAllocations)) || subject };
  }

  const merchant = cleanExpenseSubject(vendor);
  const prefix = `${merchant} `;
  const suffix = " 사후결의";
  const template = subject !== resolution.subject?.trim() && subject.startsWith(prefix) && subject.endsWith(suffix);
  const category = template ? subject.slice(prefix.length, -suffix.length) : "";
  // Older imports put the original account in both the subject and purpose.
  // Require both templates to match so a writer's own title stays intact.
  const importedPurpose = category
    ? `${date} 조합 운영계좌에서 지급된 ${category} 거래를 사후결의함.`
    : imported;
  const reason = getPurposeDetail(resolution.reason, "");
  if (category && reason !== importedPurpose) return { title: subject };
  const memo = getAllocationSubject(resolution.accountAllocations, importedPurpose);
  if (!template && subject !== memo && (memo || subject !== merchant)) return { title: subject };
  const suggestion = cleanExpenseSubject(getPurposeDetail(reason, importedPurpose));
  const title = memo || merchant || subject;
  if (resolution.approvalStatus === "승인완료") return { title };
  if (suggestion && suggestion !== title) return { title, suggestion };
  return memo ? { title } : { title, needsDetail: true };
}

export function getExpenseDisplayTiming(resolution: Pick<ManagedExpenseResolution, "expenseTiming" | "expenseKind" | "isPostApproval" | "paymentFlowType">): ExpenseTiming {
  if (resolution.expenseKind === "BANK_POST_APPROVAL") return "REIMBURSEMENT";
  const timing = normalizeExpenseTiming(resolution);
  return !resolution.expenseTiming && timing === "ADVANCE" && isPostApprovalResolution(resolution) ? "REIMBURSEMENT" : timing;
}

export function getExpensePurposeDraft(form: Pick<ResolutionFormState,
  "accountAllocations" | "actualExpenseDate" | "batchItems" | "expenseKind" | "expenseTiming" | "paymentFlowType"
  | "reason" | "resolutionType" | "singleItems" | "vendorName"
>) {
  const vendor = form.vendorName.trim();
  const importedPurpose = getImportedExpensePurpose(form.actualExpenseDate, vendor);
  const batch = form.resolutionType === "BATCH";
  const notes = [...new Set((batch
    ? form.batchItems.map((item) => {
        const imported = getImportedExpensePurpose(item.expenseDate, item.vendorName.trim());
        return getPurposeDetail(item.businessPurpose, imported) || getPurposeDetail(item.description, imported);
      })
    : form.accountAllocations.map((allocation) => getPurposeDetail(allocation.description, importedPurpose)))
    .filter(Boolean))];
  const itemNames = [...new Set((batch
    ? form.batchItems.map((item) => item.itemTitle.trim())
    : form.singleItems.map((item) => {
        const name = item.itemName.trim();
        const generated = form.expenseKind === "BANK_POST_APPROVAL" && vendor
          && item.memo?.startsWith("조합통장 계좌이체 원본 연결.") && name.endsWith(` / ${vendor}`);
        return generated ? "" : name;
      })).filter(Boolean))];
  const extraItems = itemNames.filter((name) => {
    const words = name.split(/[\s()]+/u).filter(Boolean);
    return !notes.some((note) => words.every((word) => note.includes(word)));
  });
  const detail = notes.length
    ? [notes.join(" · "), extraItems.length ? `품목 ${extraItems.join(" · ")}` : ""].filter(Boolean).join("\n")
    : itemNames.length ? `${itemNames.join(" · ")} 관련 지출` : getPurposeDetail(form.reason, importedPurpose);
  if (!detail) return "";
  return getExpenseDisplayTiming(form) === "REIMBURSEMENT" ? `${detail}\n${postApprovalPurposeNote}` : detail;
}

export function getExpensePrintAllocationNotes(resolution: ManagedExpenseResolution, includeEmpty = false) {
  if (resolution.resolutionType === "BATCH") return [];
  return (resolution.accountAllocations ?? []).flatMap((allocation) => {
    const description = allocation.description?.trim() ?? "";
    if (!description && !includeEmpty) return [];
    const account = allocation.accountTitle?.trim() || "계정과목 미지정";
    const amount = Number(allocation.amount?.replaceAll(",", ""));
    const accountLabel = allocation.amount?.trim() && Number.isFinite(amount) ? `${account} (${formatExpenseResolutionAmount(amount)})` : account;
    return [{ id: allocation.id, text: `${accountLabel} · ${description || "적요 입력"}` }];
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

export function getStoredAccountTitle(resolution: Pick<ManagedExpenseResolution,
  "accountAllocations" | "expenseItems" | "resolutionType" | "representativeAccountTitle"
>) {
  const rows = resolution.resolutionType === "BATCH" ? resolution.expenseItems : resolution.accountAllocations;
  const titles = [...new Set((rows ?? []).map(item => item.accountTitle?.trim()).filter(Boolean))];
  return titles.length > 1 ? "복합계정" : titles[0] || resolution.representativeAccountTitle?.trim() || "";
}

export function getResolutionAccountTitle(resolution: ManagedExpenseResolution) {
  if (resolution.expenseDetailId && resolution.budgetItem === "복리후생비" && resolution.operationExpenseDetail
    && resolution.resolutionType !== "BATCH" && (resolution.accountAllocations?.length ?? 0) <= 1) {
    return accountDisplay(resolution.budgetItem, resolution.operationExpenseDetail);
  }
  if (resolution.correctedAccountSubjectId && resolution.representativeAccountTitle) {
    return resolution.representativeAccountTitle;
  }
  const isBatch = resolution.resolutionType === "BATCH";
  const accountTitle = getStoredAccountTitle(resolution);
  if (accountTitle === "복합계정") return accountTitle;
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
  // An explicit review edit can still look like an imported "account / vendor" label.
  const generatedLabel = resolution.expenseKind === "BANK_POST_APPROVAL"
    && resolution.singleItems?.length === 1
    && item.id === `${resolution.id}-item-1`
    && item.memo?.startsWith("조합통장 계좌이체 원본 연결.")
    && separator > 0
    && vendorName
    && savedItemName.slice(separator + 3) === vendorName
    && !resolution.history.some(entry => entry.changes?.some(change =>
      change.label.endsWith("품목명") && change.after === savedItemName));
  const itemName = generatedLabel && accountTitle ? `${accountTitle} / ${vendorName}` : savedItemName;
  return item.memo ? `${itemName}\n${item.memo}` : itemName;
}
