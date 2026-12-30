"use server";

import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { expenseStaff } from "@/features/finance/resolution-usage.server";
import { businessBudgetOrganization, loadIncidentalFunding } from "@/features/finance/incidental-funding";
import type { Ledger } from "@/features/finance/resolution-budget";

export async function loadResolutionLedger(budgetId: string): Promise<Ledger> {
  const actor = await requireExpenseActor();
  const org = actor.organization_id;
  const [{ data, error }, staff] = await Promise.all([
    expenseDb().schema("finance").rpc("resolution_budget_ledger", { p_org: org, p_budget: budgetId }),
    expenseStaff(org),
  ]);
  if (error || !data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.limit))
    throw new Error("예산 집행 내역을 확인할 수 없습니다.");
  const funding = data.year === 2026 && org === businessBudgetOrganization && actor.permissions.includes("ADMIN")
    ? await loadIncidentalFunding(org) : undefined;
  return { ...data, staff, funding };
}

export async function requestResolutionFunding(input: {
  id: string; version: string; budget: string; month: string; amount: number;
  external: number; authority: string; reason: string;
}) {
  const actor = await requireExpenseActor("ADMIN");
  if (actor.organization_id !== businessBudgetOrganization || !/^2026-(0[1-9]|1[0-2])-01$/.test(input.month)
    || !Number.isSafeInteger(input.amount) || input.amount <= 0 || !Number.isSafeInteger(input.external)
    || input.external < 0 || input.amount + input.external > 1_000_000_000 || !input.version
    || !input.authority.trim() || !input.reason.trim()) return { error: "예산항목과 사용 근거, 금액을 확인해 주세요." };
  const { data, error } = await expenseDb().schema("finance").rpc("create_resolution_incidental_adjustment", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: input.id, p_version: input.version,
    p_budget: input.budget, p_month: input.month, p_amount: input.amount, p_external: input.external,
    p_authority: input.authority.trim(), p_reason: input.reason.trim(),
  });
  if (error || !data?.adjustment_no) return { error: error?.code === "P0001" ? error.message :
    "저장 결과를 확인하지 못했습니다. 예산변경 내역을 확인한 뒤 다시 조회해 주세요." };
  revalidatePath("/basic-info/approval");
  revalidatePath("/finance/reports/business-budget");
  revalidatePath("/finance/expense-authorizations");
  return { number: String(data.adjustment_no) };
}
