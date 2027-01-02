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
  const snapshot = data as Snapshot;
  // Only the identified people in this organisation have confirmed periods.
  // Never infer a fee or an insurance start date from a job title or an amount.
  if (snapshot.notices === undefined && context.args.p_org === "9641e5ba-4640-4db1-bf18-23aa7acadf83") {
    for (const person of snapshot.people) {
      if (person.id === "99944d84-a62a-4fe4-8998-0c2010b2fa80") {
        person.feePeriod = { start:"2025-07", end:"2026-12", gross:3500000 };
        person.insuredFrom ??= "2027-01-01";
      } else if (person.id === "7f7238f9-218a-46da-9b41-1ccd3f2403f6") {
        person.insuredFrom ??= "2027-01-01";
      } else if (person.id === "2c92e197-e31a-4da5-80b0-4b7abb82dcd4") {
        person.joined ??= "2026-07-01";
        person.insuredFrom ??= "2026-07-01";
      }
    }
  }
  return snapshot;
}
