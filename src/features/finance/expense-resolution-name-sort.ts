import { getResolutionSubject, type ExpenseSubjectFields } from "./expense-resolution-display";
import { expenseProject } from "./expense-project";
import type { ExpenseNameSort, ExpenseResolutionListItem, ExpenseResolutionSort } from "./expense-resolution-list";

export type ExpenseNameRow = ExpenseSubjectFields & Pick<ExpenseResolutionListItem, "id" | "resolutionNo" | "representativeVendorName">;

export function isExpenseNameSort(sort: ExpenseResolutionSort): sort is ExpenseNameSort {
  return sort.startsWith("subject_") || sort.startsWith("vendor_") || sort.startsWith("project_");
}

export function expenseVendorName(row: Pick<ExpenseNameRow, "representativeVendorName" | "vendorName">) {
  return row.representativeVendorName?.trim() || row.vendorName?.trim() || "";
}

const collator = new Intl.Collator("ko-KR", { numeric: true });

export function sortExpenseNames<T extends ExpenseNameRow>(rows: T[], sort: ExpenseNameSort): T[] {
  const direction = sort.endsWith("_asc") ? 1 : -1;
  const bySubject = sort.startsWith("subject_");
  const byProject = sort.startsWith("project_");
  // Calculate each displayed title once. Imported bank drafts can show a memo instead of their stored title.
  return rows.map(row => {
    if (byProject) return { row, vendor: "", key: expenseProject(row) };
    const vendor = expenseVendorName(row);
    const title = bySubject ? getResolutionSubject(row) : "";
    return { row, vendor, key: bySubject ? (title === "건명 미입력" ? "" : title) : vendor };
  }).sort((a, b) => {
    if (!a.key !== !b.key) return a.key ? -1 : 1;
    return direction * (collator.compare(a.key, b.key) || collator.compare(a.vendor, b.vendor))
      || collator.compare(a.row.resolutionNo, b.row.resolutionNo) || a.row.id.localeCompare(b.row.id);
  }).map(entry => entry.row);
}
