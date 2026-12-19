import type { ManagedExpenseResolution, SingleExpenseItem } from "./expense-resolution-page";

export type VatMode = "INCLUDED" | "EXCLUSIVE" | "MANUAL" | "EXEMPT" | "UNKNOWN";
export type Treatment = "TAXABLE" | "NON_DEDUCTIBLE" | "NO_VAT" | "PENDING";
export const taxLabels = {
  PENDING: "확인 필요", TAXABLE: "부가세 공제", NON_DEDUCTIBLE: "부가세 불공제", NO_VAT: "면세·부가세 없음",
};
export const cardMethods = ["캐시카드(즉시출금)", "체크카드(즉시출금)", "계좌이체", "신용카드(후불결제)", "현금지급", "개인카드(환급대상)"] as const;

export function paymentLabel(row: Pick<ManagedExpenseResolution, "paymentMethod" | "cardSettlementMode" | "reason" | "postApprovalReason" | "expenseKind" | "singleItems" | "expenseItems" | "expenseBurdenType">) {
  const text = [row.reason, row.postApprovalReason, ...row.singleItems?.map(i => i.memo) ?? [], ...row.expenseItems?.map(i => i.description) ?? []].join(" ");
  if (row.cardSettlementMode === "CARD_BILLING") return cardMethods[3];
  if (row.expenseKind === "PERSONAL_REIMBURSEMENT") return cardMethods[5];
  if (row.paymentMethod && cardMethods.includes(row.paymentMethod as typeof cardMethods[number]) && row.paymentMethod !== "계좌이체") return row.paymentMethod;
  if (/현금카드|캐시카드/.test(text) && !/신용카드|후불/.test(text)) return cardMethods[0];
  if (row.cardSettlementMode === "BANK_DIRECT" || /체크카드/.test(text)) return cardMethods[1];
  if (row.expenseBurdenType === "CASH") return cardMethods[4];
  return row.paymentMethod || "결제수단 확인 필요";
}

export function splitGross(gross: number, mode: VatMode, manual = 0) {
  const vat = mode === "INCLUDED" ? Math.round(gross / 11) : mode === "MANUAL" ? manual : 0;
  return { supply: gross - vat, vat };
}

export function calculateTax(item: SingleExpenseItem, base: number, recalculate: boolean): SingleExpenseItem {
  const { vatMode: mode } = item;
  if (mode === "INCLUDED" || mode === "MANUAL" || mode === "EXEMPT" || mode === "UNKNOWN") {
    const { supply, vat } = splitGross(base, mode, item.vatAmount);
    return { ...item, supplyAmount: supply, vatAmount: vat, totalAmount: base };
  }
  const vat = item.taxCategory === "NO_VAT" ? 0 : recalculate || mode === "EXCLUSIVE" ? Math.round(base * .1) : Math.max(0, item.vatAmount);
  return { ...item, supplyAmount: base, vatAmount: vat, totalAmount: base + vat };
}

export function changeTaxMode(item: SingleExpenseItem, mode: VatMode): SingleExpenseItem {
  const previousGross = item.vatMode && item.vatMode !== "EXCLUSIVE";
  const amount = mode === "EXCLUSIVE" ? item.supplyAmount : item.totalAmount;
  return {
    ...item, vatMode: mode,
    unitPrice: previousGross === (mode !== "EXCLUSIVE") ? item.unitPrice : String(amount / (Number(item.quantity) || 1)),
    taxCategory: mode === "EXEMPT" ? "NO_VAT" : "PENDING",
  };
}

export function vatReady(row: Pick<ManagedExpenseResolution,"singleItems"|"vat"|"supplyAmount"|"totalPaymentAmount">) {
  const items = row.singleItems ?? [];
  return items.length > 0 && items.every(i => taxValid(i.totalAmount, i.vatAmount, i.taxCategory, i.vatMode)
    && i.supplyAmount + i.vatAmount === i.totalAmount)
    && items.reduce((a,i) => a + i.vatAmount,0) === row.vat
    && items.reduce((a,i) => a + i.totalAmount,0) === row.totalPaymentAmount
    && row.vat + row.supplyAmount === row.totalPaymentAmount;
}

export function taxValid(gross: number, vat: number, category?: Treatment, mode?: VatMode) {
  if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(vat) || gross <= 0 || vat < 0 || vat >= gross) return false;
  if (mode === "EXEMPT") return category === "NO_VAT" && vat === 0;
  return !!mode && mode !== "UNKNOWN" && (category === "TAXABLE" || category === "NON_DEDUCTIBLE") &&
    vat > 0 && vat <= Math.ceil(gross / 11) + 1;
}

export function accountDisplay(parent: string, detail?: string) {
  const name = parent.split(">").pop()?.trim() || parent;
  if (!detail || name === detail || name.endsWith(")")) return name;
  return name + "(" + (name === "복리후생비" && detail === "식대·간식비" ? "식대" : detail) + ")";
}
