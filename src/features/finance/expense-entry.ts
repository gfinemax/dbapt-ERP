import type { ExpenseResolutionEditSection } from "./expense-resolution-types";

export type ExpenseEntryStart = "advance" | "reimbursement" | "simple";
type EditEntrySection = ExpenseResolutionEditSection | "budget";

const editEntrySections = { overview: "overview", evidence: "evidence", "1": 1, "2": 2, "3": 3, budget: "budget" } as const;

export function parseExpenseEntry(params: Record<string, string | string[] | undefined>) {
  const resolutionId = typeof params.resolutionId === "string" && params.resolutionId.trim()
    ? params.resolutionId : undefined;
  const editResolutionId = resolutionId && params.mode === "edit" ? resolutionId : undefined;
  const editSectionKey = params.editSection;
  const editSection = editResolutionId && typeof editSectionKey === "string" && Object.hasOwn(editEntrySections, editSectionKey)
    ? editEntrySections[editSectionKey as keyof typeof editEntrySections]
    : undefined;
  const quickExpenseId = !resolutionId && typeof params.quickExpenseId === "string" && params.quickExpenseId.trim()
    ? params.quickExpenseId.trim().slice(0, 100) : undefined;
  const bankTransactionId = !resolutionId && !quickExpenseId && typeof params.bankTransactionId === "string"
    ? params.bankTransactionId.trim().slice(0, 100) : undefined;
  const start: ExpenseEntryStart | undefined = !resolutionId &&
    !quickExpenseId && !bankTransactionId && (params.start === "advance" || params.start === "reimbursement" || params.start === "simple") ? params.start : undefined;
  return { ...(editResolutionId ? { editResolutionId, editSection } : {}), ...(bankTransactionId ? { bankTransactionId } : {}), quickExpenseId, resolutionId, start };
}

export function recoverExpenseEditAfterUpdate(
  error: unknown, resolutionId: string, editSection?: EditEntrySection, location: Pick<Location, "href" | "replace"> = window.location,
) {
  if (!(error instanceof Error) || !/Server Action.+not found on the server|Failed to find Server Action/i.test(error.message)) return false;
  const url = new URL(location.href);
  url.searchParams.set("resolutionId", resolutionId);
  url.searchParams.set("mode", "edit");
  if (editSection !== undefined) url.searchParams.set("editSection", String(editSection));
  else url.searchParams.delete("editSection");
  location.replace(url.href);
  return true;
}

export function expenseResolutionHref(entry: { bankTransactionId: string } | { resolutionId: string; mode?: "edit"; editSection?: "3"; scope?: "processed" } | { scope: "processed" } | { quickExpenseId: string } | { start: ExpenseEntryStart }) {
  return `/finance/expense-resolutions?${new URLSearchParams(entry)}`;
}
