import { recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";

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
  number: string; subject: string; amount: number; account: string; suggestion?: VendorChoice; reason: string;
};

export function vendorKey(name?: string) {
  return name?.normalize("NFKC").trim().toLowerCase() ?? "";
}

export function explicitAccount(name?: string | null) {
  return ["", "-", "미분류", "미지정", "운영비"].includes(name?.trim() ?? "") ? "" : name!.trim();
}

export const specialPurpose = /총회|이사회|대의원|회의|업무추진|접대|실태조사|사업부지|조합원 환불|예비비|사업비/;

// The historical account encodes the detail too. Never widen it to all welfare items.
export function matchesVendorAccount(account: string, choice: VendorChoice) {
  return !account || account === choice.accountTitle ||
    (account === "복리후생비(식대)" && choice.accountTitle === "복리후생비" &&
      choice.budgetItem === "복리후생비" && choice.code === "WELFARE-MEAL");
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
