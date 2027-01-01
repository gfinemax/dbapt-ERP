import { measureServerRead } from "@/lib/measure-server-read";
import { cache } from "react";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { budgetUsed, type ReimbursementBudget } from "./reimbursement-domain";
import type { BudgetMappingStatus } from "./operating-budget-classification";
import { listApprovalBudgets } from "@/features/approval/approval-settings-repository";
import type { BudgetProfile } from "./expense-resolution-types";
import { budgetProfilePeriodKey } from "./budget-profile-lookup";

function toBudgetProfile(budget: Awaited<ReturnType<typeof listApprovalBudgets>>[number], budgetPeriod: string): BudgetProfile {
  return {
    budgetId: budget.id,
    budgetPeriod,
    mappingStatus: budget.mappingStatus,
    calculationBasis: budget.calculationBasis ?? "",
    currentAnnualBudgetAmount: budget.approvedAmount,
    annualUsedAmount: budget.executedAmount,
    annualReservedAmount: budget.annualReservedAmount ?? 0,
    annualPendingAmount: budget.annualPendingAmount ?? 0,
    monthlyBudgetAmount: budget.monthlyBudgetAmount ?? 0,
    paymentWaitingAmount: budget.unpaidAmount ?? 0,
    pendingApprovalAmount: budget.pendingAmount ?? 0,
    previousAnnualBudgetAmount: 0,
    reservedAmount: budget.reservedAmount,
    unresolvedCount: budget.unresolvedCount ?? 0,
    usedAmount: budget.monthlyUsedAmount ?? 0,
  };
}

type ProfileRow = ReimbursementBudget & {
  annual_paid_pending?: number;
  paid_ids?: string[];
  mapping_status: BudgetMappingStatus;
  calculation_basis: string | null;
};

// Only share reads within one React server render. Mutations always re-check live balances.
const loadPeriods = cache(async (organizationId: string, periodKey: string) => {
  const periods = periodKey.split(",");
  const db = getSupabaseServerClient();
  if (!db) throw new Error("예산 저장소가 설정되지 않았습니다.");
  const { data, error } = await db.schema("finance").rpc("expense_budget_profiles", {
    p_org: organizationId, p_months: periods.map(period => period + "-01"),
  });
  // An older database may still be waiting for the reporting migration.
  if (error?.code === "PGRST202") return null;
  if (error || periods.some(period => !Array.isArray(data?.[period]))) {
    throw new Error("월별 예산 집계 결과를 확인할 수 없습니다.");
  }
  return data as Record<string, ProfileRow[]>;
});

function fromProfileRow(row: ProfileRow, period: string): BudgetProfile {
  return {
    budgetId: row.id, budgetPeriod: period, mappingStatus: row.mapping_status,
    calculationBasis: row.calculation_basis ?? "",
    currentAnnualBudgetAmount: Number(row.approved_amount),
    annualUsedAmount: Number(row.annual_used_amount ?? 0),
    annualReservedAmount: Number(row.annual_reserved_amount ?? 0),
    annualPendingAmount: Number(row.annual_pending_amount ?? 0),
    annualPaidPending: Number(row.annual_paid_pending ?? 0),
    paidResolutionIds: row.paid_ids ?? [],
    monthlyBudgetAmount: Number(row.monthly_amount),
    paymentWaitingAmount: Number(row.unpaid_amount),
    pendingApprovalAmount: Number(row.pending_amount ?? 0),
    previousAnnualBudgetAmount: 0,
    reservedAmount: Number(row.reserved_amount),
    unresolvedCount: Number(row.unresolved_count ?? 0),
    usedAmount: budgetUsed(row),
  };
}

export function listExpenseBudgetProfiles(organizationId?: string, requestedPeriods: string[] = []) {
  return measureServerRead("expense-budget-profiles", () => readBudgetProfiles(organizationId, requestedPeriods));
}

async function readBudgetProfiles(organizationId: string | undefined, requestedPeriods: string[]): Promise<Record<string, BudgetProfile>> {
  const currentPeriod = new Intl.DateTimeFormat("en-CA", { month: "2-digit", timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
  const periods = Array.from(new Set([currentPeriod, ...requestedPeriods.filter((period) => /^\d{4}-(0[1-9]|1[0-2])$/.test(period))]));
  const profiles: Record<string, BudgetProfile> = {};
  const batch = organizationId ? await loadPeriods(organizationId, [...periods].sort().join(",")) : null;
  if (batch) {
    for (const period of periods) {
      for (const row of batch[period]) {
        const profile = fromProfileRow(row, period);
        profiles[budgetProfilePeriodKey(row.budget_item, period)] = profile;
        if (period === currentPeriod) profiles[row.budget_item] = profile;
      }
    }
    return profiles;
  }

  const budgetSets = await Promise.all(periods.map(async (period) => ({
    budgets: await listApprovalBudgets(organizationId, period, true), period,
  })));

  for (const { budgets, period } of budgetSets) {
    const fiscalYear = Number(period.slice(0, 4));
    for (const budget of budgets.filter((item) => item.fiscalYear === fiscalYear)) {
      const profile = toBudgetProfile(budget, period);
      profiles[budgetProfilePeriodKey(budget.budgetItem, period)] = profile;
      if (period === currentPeriod) profiles[budget.budgetItem] = profile;
    }
  }
  return profiles;
}
