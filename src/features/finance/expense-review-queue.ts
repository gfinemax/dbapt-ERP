import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { getExpenseSubjectPresentation } from "./expense-resolution-display";

export function reviewEntry(row: ManagedExpenseResolution) {
  return {
    id: row.id, number: row.resolutionNo, date: row.actualExpenseDate ?? "",
    vendor: row.vendorName?.trim() || row.representativeVendorName?.trim() || row.resolutionNo,
    amount: row.totalPaymentAmount, needsDetail: !!getExpenseSubjectPresentation(row).needsDetail,
  };
}

export type ReviewEntry = ReturnType<typeof reviewEntry>;
