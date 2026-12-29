import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { isLegacySmallExpenseResolution } from "./legacy-small-expense";
import { getResolutionAccountTitle, getResolutionSubject, receiptCount } from "./expense-resolution-display";
import { canManageAccounting, type ReimbursementMember } from "./reimbursement-domain";
import { accountDisplay } from "./expense-account-display";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";

export type ExpenseCorrectionOption = {
  accountId: string;
  accountName: string;
  budgetId: string;
  budgetName: string;
  detailId: string;
  detailName: string;
  itemNames?: Record<string, string>;
};

type ReviewBank = {
  id: string;
  amount: number;
  accountId?: string;
  name: string;
  status: string;
  stamp?: string;
};

type ReviewLinks = {
  bank?: ReviewBank;
  banks?: (ReviewBank & { transactionDate: string; itemId?: string })[];
};

export type ExpenseCorrectionInput = {
  id: string;
  revision: number;
  key: string;
  reason: string;
  receipt?: FormData;
  patch: ReviewLinks & {
    postage?: true;
    subject?: string;
    reason?: string;
    memo?: string;
    missingEvidenceReason?: string;
    removeReceiptIds?: string[];
    itemNames?: Record<string, string>;
    itemPurposes?: Record<string, string>;
    classification?: Pick<ExpenseCorrectionOption, "accountId" | "budgetId" | "detailId">;
  };
};

export type ExpenseCorrectionOptions = ReviewLinks & { options: ExpenseCorrectionOption[]; blockedReason?: string };

export const reviewReceiptTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

// Review uploads use the immutable content key from storeReviewReceipt. Original
// attachments and VAT evidence use separate upload flows and stay read-only here.
export function isReviewReceipt(file: ExpenseEvidenceAttachment) {
  return file.storageBucket === "expense-evidence" && file.evidenceType === "영수증"
    && /^[a-f0-9]{64}$/.test(file.id) && receiptCount([file]) === 1;
}

export function reviewReceiptError(file: File) {
  if (!file.size || !file.name.trim()) return "빈 파일은 첨부할 수 없습니다.";
  if (!reviewReceiptTypes.includes(file.type)) return "영수증은 PDF, JPG, PNG, WEBP 파일로 선택해 주세요.";
  if (file.size > 4 * 1024 * 1024) return "영수증은 4MB 이하 파일로 선택해 주세요.";
}

// Keep the original indices used by the preview and save path even when the
// same account or budget is returned in non-adjacent rows.
export function groupCorrectionChoices(options: ExpenseCorrectionOption[]) {
  type Budget = { name: string; details: Map<string, number> };
  const accounts = new Map<string, { name: string; budgets: Map<string, Budget> }>();
  options.forEach((option, index) => {
    const account = accounts.get(option.accountId) ?? { name: option.accountName, budgets: new Map<string, Budget>() };
    const budget = account.budgets.get(option.budgetId) ?? { name: option.budgetName, details: new Map<string, number>() };
    if (!budget.details.has(option.detailId)) budget.details.set(option.detailId, index);
    account.budgets.set(option.budgetId, budget);
    accounts.set(option.accountId, account);
  });
  return accounts;
}

export function reviewItemName(
  resolution: ManagedExpenseResolution, item: { id: string; name: string },
  options: ExpenseCorrectionOptions | undefined, selected: ExpenseCorrectionOption | undefined,
) {
  if (!selected) return item.name;
  const proposed = selected.itemNames?.[item.id];
  // A previous name-only edit may already have replaced the original account prefix.
  const vendor = resolution.vendorName.trim();
  if (options?.bank && resolution.singleItems?.length === 1 && vendor &&
    (item.name === `복리후생비 / ${vendor}` || item.name === `${getResolutionAccountTitle(resolution)} / ${vendor}`
      || proposed === `복리후생비 / ${vendor}`) && (selected.accountName === "복리후생비" || resolution.budgetItem === "복리후생비")) {
    const title = selected.accountName === "복리후생비" ? accountDisplay(selected.accountName, selected.detailName) : selected.accountName;
    return `${title} / ${vendor}`;
  }
  if (proposed) return proposed;
  if (options?.bank && resolution.singleItems?.length === 1 && vendor
    && options.options.some(option => item.name === `${option.accountName} / ${vendor}`)) {
    return `${selected.accountName} / ${vendor}`;
  }
  return item.name;
}

export const purposeField = { name: "reason", label: "업무목적", maxLength: 4000 } as const;
export const additionalFields = [
  { name: "subject", label: "건명", maxLength: 60 },
  { name: "memo", label: "내부메모", maxLength: 4000 },
] as const;
const fields = [purposeField, ...additionalFields];

export function correctionItems(resolution: ManagedExpenseResolution) {
  return resolution.resolutionType === "BATCH"
    ? resolution.expenseItems.map(item => ({ id: item.id, name: item.itemTitle, purpose: item.businessPurpose || resolution.reason, number: item.itemNo }))
    : (resolution.singleItems ?? []).map((item, index) => ({ id: item.id, name: item.itemName, purpose: "", number: index + 1 }));
}

export function buildCorrectionPreview(
  resolution: ManagedExpenseResolution, accountingReview: boolean, options: ExpenseCorrectionOptions | undefined, form: FormData,
  receipt?: File,
) {
  const batch = resolution.resolutionType === "BATCH";
  const operation = accountingReview ? "보완" : "정정";
  const items = correctionItems(resolution);
  const option = options?.options[Number(form.get("classification")) - 1];
  const input: ExpenseCorrectionInput = {
    id: resolution.id, revision: accountingReview ? resolution.authorization?.version ?? 0 : resolution.correctionRevision ?? 0,
    key: crypto.randomUUID(), reason: String(form.get("correctionReason") ?? "").trim(), patch: {},
  };
  const changes: NonNullable<ManagedExpenseResolution["history"][number]["changes"]> = [];
  for (const field of fields) {
    const after = String(form.get(field.name) ?? "").trim();
    // Leaving the review prompt untouched must not overwrite the imported subject.
    const before = field.name === "subject" && resolution.subject?.trim()
      ? getResolutionSubject(resolution) : resolution[field.name] ?? "";
    if (after === before.trim()) continue;
    input.patch[field.name] = after;
    changes.push({ label: field.label, before, after });
  }
  if (accountingReview) {
    const removed = form.getAll("removeReceiptId").map(String);
    if (removed.length) {
      const files = (resolution.evidenceFiles ?? []).filter(file => isReviewReceipt(file) && removed.includes(file.id));
      if (files.length !== removed.length) return { error: "삭제할 영수증을 다시 확인해 주세요." };
      input.patch.removeReceiptIds = files.map(file => file.id);
      for (const file of files) changes.push({ label: "영수증 삭제", before: file.fileName, after: "결의서에서 삭제" });
    }
    if (receipt) {
      const error = reviewReceiptError(receipt);
      if (error) return { error };
      input.receipt = new FormData();
      input.receipt.set("file", receipt);
      changes.push({ label: "영수증 첨부", before: "", after: receipt.name });
      if (resolution.missingEvidenceReason?.trim()) {
        changes.push({ label: "영수증 미첨부 사유", before: resolution.missingEvidenceReason, after: "" });
      }
    } else if (form.has("missingEvidenceReason") && !receiptCount(resolution.evidenceFiles)) {
      const before = resolution.missingEvidenceReason ?? "";
      const after = String(form.get("missingEvidenceReason")).trim();
      if (after !== before.trim()) {
        if (!after) return { error: "기존 영수증 미첨부 사유는 비울 수 없습니다." };
        input.patch.missingEvidenceReason = after;
        changes.push({ label: "영수증 미첨부 사유", before, after });
      }
    }
    const names: Record<string, string> = {};
    for (const item of items) {
      const after = String(form.get(`name:${item.id}`) ?? "").trim();
      if (after === item.name.trim()) {
        if (option?.itemNames?.[item.id]) names[item.id] = after;
        continue;
      }
      if (!after) return { error: `${item.number}행 품목명을 입력해줘.` };
      names[item.id] = after;
      changes.push({ label: `${item.number}행 품목명`, before: item.name, after });
    }
    if (Object.keys(names).length) input.patch.itemNames = names;
  }
  if (batch) {
    const purposes: Record<string, string> = {};
    for (const item of items) {
      const before = item.purpose ?? "";
      const after = String(form.get(`item:${item.id}`) ?? "").trim();
      if (after === before.trim()) continue;
      if (!after) return { error: `${item.number}행 업무목적을 입력해줘.` };
      purposes[item.id] = after;
      changes.push({ label: `${item.number}행 업무목적`, before, after });
    }
    if (Object.keys(purposes).length) input.patch.itemPurposes = purposes;
  }
  if (option) {
    input.patch.classification = { accountId: option.accountId, budgetId: option.budgetId, detailId: option.detailId };
    changes.push({
      label: "계정과목 · 예산 · 세부항목",
      before: [getResolutionAccountTitle(resolution), resolution.budgetItem, resolution.operationExpenseDetail].filter(Boolean).join(" · "),
      after: [option.accountName, option.budgetName, option.detailName].join(" · "),
    });
    if (accountingReview && options?.bank) {
      input.patch.bank = options.bank;
      if (options.bank.accountId !== option.accountId || options.bank.status !== "CONFIRMED") {
        changes.push({ label: "통장 계정 · 최종 승인 시 전표 차변", before: options.bank.name, after: option.accountName });
      }
    }
    if (accountingReview && options?.banks) {
      const total = options.banks.reduce((sum, bank) => sum + bank.amount, 0);
      if (options.bank || options.banks.length < 2 || new Set(options.banks.map(bank => bank.id)).size !== options.banks.length
        || options.banks.some(bank => bank.amount <= 0) || total !== resolution.totalPaymentAmount) {
        return { error: "출금 연결과 결의금액을 다시 확인해 주세요." };
      }
      input.patch.banks = options.banks;
      options.banks.forEach((bank, index) => {
        changes.push({
          label: `출금 ${index + 1} · ${bank.transactionDate} · ${bank.amount.toLocaleString("ko-KR")}원`,
          before: bank.name,
          after: bank.accountId === option.accountId && bank.status === "CONFIRMED" ? `${option.accountName} (유지)` : option.accountName,
        });
      });
    }
  }
  if (!changes.length) return { error: "변경된 항목이 없어." };
  if (input.reason.length < 2) return { error: `${operation} 사유를 두 글자 이상 입력해줘.` };
  if (input.patch.subject === "" || input.patch.reason === "") return { error: "건명과 업무목적은 비울 수 없어." };
  return { input, changes };
}

export function preserveReviewedAccountId(existing: ManagedExpenseResolution | undefined, next: ManagedExpenseResolution) {
  if (!existing?.correctedAccountSubjectId || existing.budgetId !== next.budgetId
    || existing.budgetMonth !== next.budgetMonth || existing.expenseDetailId !== next.expenseDetailId
    || existing.representativeAccountTitle !== next.representativeAccountTitle || existing.budgetItem !== next.budgetItem) return undefined;
  const classifications = (resolution: ManagedExpenseResolution) => [
    ...(resolution.accountAllocations ?? []).map(item => [item.accountTitle, item.budgetItem]),
    ...(resolution.expenseItems ?? []).map(item => [item.accountTitle, item.budgetItem]),
  ];
  return JSON.stringify(classifications(existing)) === JSON.stringify(classifications(next))
    ? existing.correctedAccountSubjectId
    : undefined;
}

export function canCorrectExpense(resolution: ManagedExpenseResolution, viewer?: ReimbursementMember) {
  return Boolean(viewer?.active && resolution.approvalStatus === "승인완료"
    && !isLegacySmallExpenseResolution(resolution)
    && (canManageAccounting(viewer.permissions) || resolution.authorization?.author_user_id === viewer.user_id));
}
