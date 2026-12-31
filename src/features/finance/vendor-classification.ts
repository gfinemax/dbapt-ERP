import { recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { OperatingExpenseDetail } from "./operating-budget-classification";

export type VendorChoice = {
  detailId: string; budgetId: string; accountTitle: string; budgetItem: string; name: string; code: string;
};
export type VendorContext = {
  year: number;
  choices: VendorChoice[];
  history: { vendor: string; accountTitle?: string | null; detailId?: string | null; kind: "rule" | "confirmed" | "draft" }[];
};
export type VendorTarget = {
  id: string; version: number; updatedAt: string; referenceDate: string; vendor: string;
};
export type VendorSelection = VendorTarget & Pick<VendorChoice, "accountTitle" | "detailId" | "budgetId"> & { remember: boolean };
export type VendorDraft = VendorTarget & {
  number: string; subject: string; amount: number; account: string; suggestion?: VendorChoice; reason: string; requiresReview?: boolean;
};

export function vendorKey(name?: string) {
  return name?.normalize("NFKC").trim().toLowerCase() ?? "";
}

export function explicitAccount(name?: string | null) {
  return ["", "-", "미분류", "미지정", "운영비"].includes(name?.trim() ?? "") ? "" : name!.trim();
}

export const specialPurpose = /총회|이사회|대의원|회의|업무추진|접대|실태조사|사업부지|조합원 환불|예비비|사업비/;

// The historical account encodes the detail too. Never widen it to all welfare items.
export function matchesVendorAccount(account: string, choice: Pick<VendorChoice, "accountTitle" | "budgetItem" | "code">) {
  return !account || account === choice.accountTitle ||
    (account === "복리후생비(식대)" && choice.accountTitle === "복리후생비" &&
      choice.budgetItem === "복리후생비" && choice.code === "WELFARE-MEAL");
}

type DraftPurpose = Pick<ManagedExpenseResolution, "subject" | "reason" | "memo" | "projectName" | "singleItems" | "relatedMeeting">;

export function draftPurpose(doc: DraftPurpose) {
  return [doc.subject, doc.reason, doc.memo, doc.projectName, doc.relatedMeeting?.trim() && "회의",
    ...(doc.singleItems ?? []).map(item => item.itemName)].join(" ");
}

export function detailAccount(detail: OperatingExpenseDetail) {
  return detail.accountTitle || detail.budgetItem.split(">").at(-1)?.trim() || "";
}

export function matchesDetailAccount(account: string, detail: OperatingExpenseDetail) {
  return Boolean(account) && matchesVendorAccount(account, { ...detail, accountTitle: detailAccount(detail) });
}

// Only a confirmed merchant match or an explicit legacy subaccount can replace
// the draft account. Keywords and other drafts remain review suggestions.
export function operatingDraftMatch(doc: DraftPurpose & Pick<ManagedExpenseResolution,
  "accountAllocations" | "expenseType" | "vendorName" | "expenseDetailId" | "operationExpenseDetail" |
  "budgetItem" | "creationSource" | "resolutionType" | "approvalDocumentId" | "expenseKind">,
  period: string, details: OperatingExpenseDetail[], context?: VendorContext) {
  if (doc.expenseKind !== "BANK_POST_APPROVAL" || doc.expenseType !== "운영비" || doc.creationSource !== "DIRECT"
    || doc.approvalDocumentId || doc.resolutionType !== "SINGLE" || doc.accountAllocations?.length !== 1 || doc.expenseDetailId) return;
  const allocation = doc.accountAllocations[0];
  const account = explicitAccount(allocation.accountTitle);
  const purpose = draftPurpose(doc);
  const review = { review: true } as const;
  if (specialPurpose.test(purpose)) return review;
  const result = context && String(context.year) === period.slice(0, 4) && doc.vendorName?.trim()
    ? suggestVendor(context, doc.vendorName, purpose, account) : undefined;
  if (result?.kind === "review") return review;
  const choice = result?.kind === "rule" || result?.kind === "confirmed" ? result.choice : undefined;
  if (!choice && account !== "복리후생비(식대)") return;
  const matches = details.filter(d => d.status === "CONFIRMED" && d.budgetId && (choice
    ? d.id === choice.detailId && d.budgetId === choice.budgetId && d.budgetItem === choice.budgetItem
      && d.code === choice.code && (!d.accountTitle || d.accountTitle === choice.accountTitle)
    : matchesDetailAccount(account, d)));
  if (matches.length !== 1) return review;
  const detail = matches[0];
  const accountTitle = choice?.accountTitle ?? detailAccount(detail);
  const allowed = ["", "운영비", account, accountTitle, detail.budgetItem, "예산 미편성 > " + allocation.accountTitle?.trim()];
  if ([doc.budgetItem, allocation.budgetItem].some(item => !allowed.includes(item?.trim() ?? "")) ||
    !["", account, accountTitle, detail.name].includes(explicitAccount(doc.operationExpenseDetail))) return review;
  return { review: false, detail, accountTitle } as const;
}

export function suggestVendor(context: VendorContext, vendor: string, purpose: string, account = "") {
  const key = vendorKey(vendor);
  if (!key || specialPurpose.test(purpose)) return { kind: "review", reason: "사용 목적 확인 필요" };
  const history = context.history.filter(h => vendorKey(h.vendor) === key);
  const choices = context.choices.filter(c => matchesVendorAccount(account, c)
    && !/예비비|사업비/.test(c.budgetItem));
  for (const kind of ["rule", "confirmed", "draft"] as const) {
    const records = history.filter(h => h.kind === kind && (h.detailId || explicitAccount(h.accountTitle)));
    if (!records.length) continue;
    let matches = choices.filter(c => records.every(h => (!h.detailId || h.detailId === c.detailId) &&
      matchesVendorAccount(explicitAccount(h.accountTitle), c)));
    if (matches.length > 1 && matches.every(c => c.accountTitle === "복리후생비") && /식당|식대|식사|간식/.test(vendor + purpose)) {
      matches = matches.filter(c => ["OP26-7", "WELFARE-MEAL"].includes(c.code));
    }
    if (matches.length !== 1) return { kind: "review", reason: "거래처 이력 또는 계정·예산 확인 필요" };
    return { choice: matches[0], kind, reason: { rule: "저장된 거래처 규칙", confirmed: "승인·전표확정 이력", draft: "작성 중 이력 · 확인 필요" }[kind] };
  }
  if (account && choices.length === 1) return { choice: choices[0], kind: "account", reason: "기존 계정과 공식 예산 일치" };
  const result = recommendOperatingExpenseDetail(choices.map(c => ({ ...c, id: c.detailId, groupName: "", status: "CONFIRMED", quickExpenseEligible: false })), { subject: purpose, vendorName: vendor });
  const matches = choices.filter(c => c.detailId === result?.detail.id && c.accountTitle === result.recommendation.accountTitle);
  if (!matches.length && /식대|식사|간식/.test(purpose)) {
    matches.push(...choices.filter(c => c.accountTitle === "복리후생비" && ["OP26-7", "WELFARE-MEAL"].includes(c.code)));
  }
  if (matches.length === 1) return { choice: matches[0], kind: "keyword", reason: "지출 목적 추천 · 확인 필요" };
  return { kind: "manual", reason: "계정·예산 직접 선택" };
}

export function vendorForEntry(options: Pick<ExpenseResolutionFormOptions, "expenseDetails" | "vendorContext">, vendor: string, purpose: string, period?: string) {
  const context = options.vendorContext;
  if (!context || !vendor || period && String(context.year) !== period.slice(0, 4)) return;
  const result = suggestVendor(context, vendor, purpose);
  const choice = result.choice;
  const detail = choice && options.expenseDetails.find(d => d.id === choice.detailId && d.status === "CONFIRMED"
    && d.budgetId === choice.budgetId && (!d.accountTitle || d.accountTitle === choice.accountTitle));
  return { ...result, detail, auto: Boolean(detail && (result.kind === "confirmed" || result.kind === "rule")) };
}
