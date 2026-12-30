import { expenseDb } from "./expense-authorization";
import { usageError } from "./resolution-budget";
import type { ManagedExpenseResolution } from "./expense-resolution-types";

export async function expenseStaff(org: string) {
  const { data, error } = await expenseDb().schema("finance").from("reimbursement_members")
    .select("display_name").eq("organization_id", org).eq("active", true).order("display_name");
  if (error) throw new Error("직원 명단을 불러오지 못했습니다.");
  const names = (data ?? []).map(row => String(row.display_name).trim()).filter(Boolean);
  return names.filter(name => names.indexOf(name) === names.lastIndexOf(name));
}

export async function validateUsage(resolution: ManagedExpenseResolution, org: string) {
  const details = resolution.usageDetails;
  if (details === undefined) return;
  const error = usageError(details, resolution.totalPaymentAmount, await expenseStaff(org));
  if (error) throw new Error(error);
  resolution.usageDetails = details.map(({ date, label, people, amount, note, quantity }) =>
    ({ date, label: label.trim(), people, amount, note: note.trim(), quantity }));
}
