"use server";

import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { expenseStaff } from "@/features/finance/resolution-usage.server";
import { businessBudgetOrganization, loadIncidentalFunding, projectApprovalIssue } from "@/features/finance/incidental-funding";
import { projectLedger, type Ledger } from "@/features/finance/resolution-budget";

export async function loadProjectFundingStatus() {
  const actor = await requireExpenseActor();
  const data = await loadIncidentalFunding(actor.organization_id);
  return {
    issue: projectApprovalIssue(data),
    available: actor.permissions.includes("ADMIN") && data?.external != null
      ? data.ceiling - data.approved - data.pending - data.external : null,
  };
}

async function readLedger(org: string, budgetId: string): Promise<Omit<Ledger, "staff" | "funding">> {
  const { data, error } = await expenseDb().schema("finance").rpc("resolution_budget_ledger", {
    p_org: org, p_budget: budgetId,
  });
  if (error || !data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.limit))
    throw new Error("예산 집행 내역을 확인할 수 없습니다.");
  return data;
}

async function readFunding(actor: Awaited<ReturnType<typeof requireExpenseActor>>, year: number) {
  if (year === 2026 && actor.organization_id === businessBudgetOrganization && actor.permissions.includes("ADMIN"))
    return loadIncidentalFunding(actor.organization_id);
}

export async function loadResolutionLedger(budgetId: string): Promise<Ledger> {
  const actor = await requireExpenseActor();
  const [data, staff] = await Promise.all([
    readLedger(actor.organization_id, budgetId),
    expenseStaff(actor.organization_id),
  ]);
  return { ...data, staff, funding: await readFunding(actor, data.year) };
}

// The saved ledger already includes the selected resolution in its actual state.
// Only send totals on selection. Detailed entries and participants are loaded on demand.
export async function loadSavedBudgetSummary(budgetId: string, resolutionId: string) {
  const actor = await requireExpenseActor();
  const ledger = await readLedger(actor.organization_id, budgetId);
  const totals = projectLedger(ledger, 0);
  const current = ledger.rows.find(row => row.kind === "RESOLUTION" && row.id === resolutionId);
  return {
    year: ledger.year, name: ledger.name, limit: ledger.limit,
    used: totals.used, pending: totals.pending, available: totals.available,
    projected: totals.projected, rate: totals.rate, status: totals.status,
    draftCount: totals.drafts.length, additional: totals.additional,
    unlinkedCount: ledger.rows.filter(row => row.state === "UNLINKED").length,
    currentState: current?.state,
  };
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
