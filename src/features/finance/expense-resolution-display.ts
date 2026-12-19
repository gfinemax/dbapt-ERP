import type { ManagedExpenseResolution, ResolutionFormState, SingleExpenseItem } from "./expense-resolution-page";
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

export function expenseReviewTitle(vendor: string) {
  return `${vendor} · 지출내용 확인 필요`;
}

function getPurposeDetail(value: string | undefined, importedPurpose: string) {
  const text = value?.trim() ?? "";
  const purpose = text.endsWith(`\n${postApprovalPurposeNote}`) ? text.slice(0, -(postApprovalPurposeNote.length + 1)).trim() : text;
  return importedPurpose && purpose.startsWith(importedPurpose)
    ? purpose.slice(importedPurpose.length).trim().replace(/^\(([\s\S]*)\)$/u, "$1").trim()
    : purpose;
}

// The document, list and exports must agree with the editable subject.
export function getResolutionSubject(resolution: ExpenseSubjectFields) {
  return getExpenseSubjectPresentation(resolution).title;
}

export function getExpenseSubjectPresentation(resolution: ExpenseSubjectFields): { title: string; suggestion?: string; needsDetail?: boolean } {
  const subject = resolution.subject?.trim()
    || (resolution.resolutionType === "BATCH" ? resolution.projectName : resolution.operationExpenseDetail)
    || "건명 미입력";
  const vendor = resolution.vendorName?.trim();
  const date = resolution.actualExpenseDate;
  if (resolution.approvalStatus === "승인완료" || !isPostApprovalResolution(resolution)
    || !date || !vendor || vendor === "다수 거래처" || !resolution.subject?.trim()) {
    return { title: subject };
  }

  const prefix = `${date} ${vendor} `;
  const suffix = " 사후결의";
  if (!subject.startsWith(prefix) || !subject.endsWith(suffix)) return { title: subject };
  const category = subject.slice(prefix.length, -suffix.length);
  // Older imports put the original account in both the subject and purpose.
  // Require both templates to match so a writer's own title stays intact.
  const importedPurpose = category
    ? `${date} 조합 운영계좌에서 지급된 ${category} 거래를 사후결의함.`
    : getImportedExpensePurpose(date, vendor);
  const reason = getPurposeDetail(resolution.reason, "");
  if (category && reason !== importedPurpose) return { title: subject };
  const description = resolution.accountAllocations?.find(item => {
    const text = item.description?.trim();
    return text && text !== importedPurpose;
  })?.description;
  const suggestion = (reason && !reason.startsWith(importedPurpose) ? reason : "")
    || getPurposeDetail(description, importedPurpose)
    || getPurposeDetail(reason, importedPurpose);
  return suggestion ? { title: subject, suggestion } : { title: expenseReviewTitle(vendor), needsDetail: true };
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

export function getExpensePrintAllocationNotes(resolution: ManagedExpenseResolution) {
  if (resolution.resolutionType === "BATCH") return [];
  return (resolution.accountAllocations ?? []).flatMap((allocation) => {
    const description = allocation.description?.trim();
    if (!description) return [];
    const account = allocation.accountTitle?.trim() || "계정과목 미지정";
    const amount = Number(allocation.amount?.replaceAll(",", ""));
    const accountLabel = allocation.amount?.trim() && Number.isFinite(amount) ? `${account} (${formatExpenseResolutionAmount(amount)})` : account;
    return [{ id: allocation.id, text: `${accountLabel} · ${description}` }];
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

export function getResolutionAccountTitle(resolution: ManagedExpenseResolution) {
  if (resolution.expenseDetailId && resolution.budgetItem === "복리후생비" && resolution.operationExpenseDetail
    && resolution.resolutionType !== "BATCH" && (resolution.accountAllocations?.length ?? 0) <= 1) {
    return accountDisplay(resolution.budgetItem, resolution.operationExpenseDetail);
  }
  if (resolution.correctedAccountSubjectId && resolution.representativeAccountTitle) {
    return resolution.representativeAccountTitle;
  }
  const isBatch = resolution.resolutionType === "BATCH";
  const titles = [...new Set((isBatch
    ? resolution.expenseItems.map((item) => item.accountTitle)
    : (resolution.accountAllocations ?? []).map((item) => item.accountTitle))
    .map((title) => title?.trim()).filter(Boolean))];
  if (titles.length > 1) return "복합계정";

  const accountTitle = titles[0] || resolution.representativeAccountTitle?.trim();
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
