import { paymentLabel, taxValid, vatReady, type Treatment } from "./expense-tax";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";

export type ReviewItem = { id: string; name: string; gross: number; vat: number; category: Treatment };
export type VatDocument = {
  id: string; version: string; number: string; vendor: string; date: string; method: string;
  gross: number; vat: number; voucher: string; reviewed: boolean; locked: boolean;
  items: ReviewItem[]; files: ExpenseEvidenceAttachment[]; history: string[];
};
export type VatEdit = { items: ReviewItem[]; files: ExpenseEvidenceAttachment[] };
export type VatRequest = Pick<VatDocument, "id"|"version"|"gross"> & {
  items: ReviewItem[]; attachments: { id: string; fileSize: number }[]; openPeriod: boolean;
};

export function vatDocument(r: ManagedExpenseResolution, version: string, locked: boolean): VatDocument {
  const batch = r.resolutionType === "BATCH";
  const items = (batch ? r.expenseItems : r.singleItems ?? []).map((item): ReviewItem => {
    const tax = item as { taxCategory?: Treatment; vatMode?: string };
    return { id: item.id, name: "itemName" in item ? item.itemName : item.itemTitle || item.description,
      gross: Number(item.totalAmount), vat: Number(item.vatAmount),
      category: tax.vatMode && tax.taxCategory ? tax.taxCategory : "PENDING" };
  });
  return {
    id: r.id, version, number: r.resolutionNo, vendor: r.vendorName || r.subject, date: r.actualExpenseDate || r.accountingDate || "",
    method: paymentLabel(r), gross: Number(r.totalPaymentAmount), vat: Number(r.vat),
    voucher: r.voucherStatus || "미생성", reviewed: !!r.vatReviewedAt || (!batch && vatReady(r) && !!r.evidenceFiles?.length),
    items, files: r.evidenceFiles ?? [], locked,
    history: (r.history ?? []).filter(h => h.actionLabel === "부가세 검토·보완").map(h => h.actionAt + " · " + h.actorName + " · " + h.comment),
  };
}

export function vatIssue(row: VatDocument, draft: VatEdit, hasSubject: boolean) {
  if (row.locked) return "마감·신고 또는 별도 검토 대상";
  if (!draft.items.length || draft.items.reduce((sum,i) => sum+i.gross,0) !== row.gross) return "품목 합계 확인 필요";
  if (draft.items.some(i => !taxValid(i.gross,i.vat,i.category,i.category === "NO_VAT" ? "EXEMPT" : "MANUAL"))) return "품목 세액·공제 구분 확인 필요";
  if (!hasSubject && draft.items.some(i => i.category === "TAXABLE")) return "부가세대급금 계정 필요";
  const files = [...row.files,...draft.files];
  if (!files.length) return "증빙 미첨부";
  return "";
}

export function compareReceipts(files: ExpenseEvidenceAttachment[], gross: number, vat: number) {
  if (!files.length) return "증빙 미첨부";
  if (files.some(f => f.ocrData?.totalAmount == null)) return "원본 대조 필요";
  if (files.reduce((n,f) => n + Number(f.ocrData.totalAmount),0) !== gross) return "증빙 총액 불일치";
  if (files.some(f => f.ocrData?.vatAmount == null)) return "증빙 총액 일치 · 세액 대조 필요";
  if (files.reduce((n,f) => n + Number(f.ocrData.vatAmount),0) !== vat) return "증빙 부가세 불일치";
  if (files.some(f => f.ocrData.supplyAmount != null && f.ocrData.supplyAmount + Number(f.ocrData.vatAmount) !== f.ocrData.totalAmount)) return "증빙 공급가액 대조 필요";
  return "증빙 금액 일치";
}
