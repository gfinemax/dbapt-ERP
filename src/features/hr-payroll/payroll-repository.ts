import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import type { Snapshot } from "./hr-payroll-data";

export async function payrollContext() {
  const actor = await requireExpenseActor("ADMIN");
  return { actor, db: expenseDb().schema("finance"), args: { p_actor: actor.user_id, p_org: actor.organization_id } };
}
export async function readPayroll(context: Awaited<ReturnType<typeof payrollContext>>, year: number): Promise<Snapshot> {
  const { data, error } = await context.db.rpc("payroll_snapshot", { ...context.args, p_year: year });
  if (error || !data || !Array.isArray(data.bank) || !Array.isArray(data.people) ||
    !Array.isArray(data.entries) || !Array.isArray(data.rates) || !Array.isArray(data.budgets) ||
    !Array.isArray(data.history) || !Number.isSafeInteger(data.revision)) {
    throw new FinanceAccessError("UNAVAILABLE", "급여대장 자료를 확인할 수 없습니다.");
  }
  return data as Snapshot;
}
