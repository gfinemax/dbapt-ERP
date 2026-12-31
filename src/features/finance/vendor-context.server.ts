import { expenseDb } from "./expense-authorization";
import type { VendorContext } from "./vendor-classification";

export async function loadVendorContext(organizationId: string, year: number, userId: string): Promise<VendorContext | undefined> {
  const db = expenseDb().schema("finance");
  if (!db.rpc) return;
  const { data, error } = await db.rpc("expense_vendor_context", { p_org: organizationId, p_year: year, p_actor: userId });
  if (error || !data || data.year !== year || !Array.isArray(data.choices) || !Array.isArray(data.history)) return;
  return data;
}
