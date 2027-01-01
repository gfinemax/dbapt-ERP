import { getSupabaseServerClient } from "@/lib/supabase/server";
import { listExpenseBudgetProfiles } from "./budget-profile-repository";
import { resolveBudgetProfileById } from "./budget-profile-lookup";
import { recommendExpenseBudget } from "./expense-budget-recommendation";
import { getExpenseBudgetPeriod, getExpenseResolutionBudgetLinkError, type ExpenseBudgetLookupStatus } from "./expense-resolution-budget-link";
import { normalizeFinanceMonth } from "./expense-resolution-list";
import { refreshOpenExpenseResolutionBudgetSnapshots } from "./expense-resolution-budget-refresh";
import { listOperatingExpenseDetails } from "./operating-budget-repository";
import { operatingDraftMatch } from "./vendor-classification";
import { loadVendorContext } from "./vendor-context.server";
import type { BudgetProfile, ManagedExpenseResolution } from "./expense-resolution-types";

export { getExpenseResolutionBudgetLinkError } from "./expense-resolution-budget-link";
export type { ExpenseBudgetLookupStatus } from "./expense-resolution-budget-link";
export const expenseBudgetReadError = "공식 예산을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.";

export type ExpenseBudgetDecisionSnapshot = {
  annualBudgetAmount?: number;
  annualUsedAmount?: number;
  annualReservedAmount?: number;
  annualPendingAmount?: number;
  annualPaidPending?: number;
  annualRemainingAmount?: number;
  budgetCheckStatus: string;
  budgetId?: string;
  budgetItem: string;
  budgetPeriod: string;
  checkedAt: string;
  currentRequestAmount: number;
  expectedUsedAmount: number;
  lookupStatus: ExpenseBudgetLookupStatus;
  monthlyBudgetAmount: number;
  remainingBudgetAmount: number;
  source: "OFFICIAL_BUDGET";
};

export type ExpenseResolutionBudgetView = {
  budgetProfiles: Record<string, BudgetProfile>;
  lookupStatuses: Record<string, ExpenseBudgetLookupStatus>;
  resolutions: ManagedExpenseResolution[];
};

async function loadDraftReservationCredits(organizationId: string, resolutions: ManagedExpenseResolution[]) {
  const documentIds = Array.from(new Set(resolutions.flatMap((resolution) =>
    resolution.approvalStatus === "작성중" && resolution.approvalDocumentId ? [resolution.approvalDocumentId] : [])));
  const supabase = documentIds.length ? getSupabaseServerClient() : null;
  if (!supabase) return {};
  const { data, error } = await supabase.schema("finance").rpc("expense_draft_annual_reservation_credits", {
    p_org: organizationId, p_documents: documentIds,
  });
  if (error) throw new Error("연결 기안의 연간 예산예약을 조회하지 못했습니다.");
  return Object.fromEntries((data ?? []).map((row: { document_id: string; budget_id: string; amount: number }) =>
    [`${row.document_id}:${row.budget_id}`, Number(row.amount)]));
}

export async function prepareAutomaticExpenseBudgetLink(
  resolution: ManagedExpenseResolution,
  organizationId: string,
  loadedProfiles?: Record<string, BudgetProfile>,
  actorId?: string,
) {
  if (resolution.approvalStatus !== "작성중" || resolution.resolutionType !== "SINGLE"
    || resolution.representativeAccountTitle === "급여" || resolution.accountAllocations?.[0]?.accountTitle === "급여"
    || resolution.budgetId || resolution.correctedAccountSubjectId || resolution.approvalPolicy?.kind === "HISTORICAL"
    || (resolution.accountAllocations?.length ?? 0) > 1
    || !getExpenseResolutionBudgetLinkError(resolution, undefined)) return undefined;

  const period = normalizeFinanceMonth(resolution.budgetMonth?.slice(0, 7))
    || normalizeFinanceMonth(resolution.actualExpenseDate?.slice(0, 7))
    || getExpenseBudgetPeriod(resolution);
  if (!period) return undefined;
  const recommendation = resolution.expenseDetailId ? undefined : recommendExpenseBudget({
    evidenceText: resolution.evidenceFiles?.flatMap(({ ocrData }) => [
      ocrData?.itemName,
      ocrData?.recognizedText,
      ...(ocrData?.items?.map(({ itemName }) => itemName) ?? []),
    ]).join(" "),
    itemName: resolution.singleItems?.map(({ itemName }) => itemName).join(" "),
    memo: resolution.memo,
    reason: resolution.reason,
    subject: resolution.subject,
  }, { requireUnambiguous: true });
  const vendorDraft = !resolution.expenseDetailId && resolution.expenseKind === "BANK_POST_APPROVAL"
    && resolution.creationSource === "DIRECT" && resolution.expenseType === "운영비" && !resolution.approvalDocumentId;
  if (!vendorDraft && !resolution.expenseDetailId && !recommendation?.detailCode) return undefined;
  const year = Number(period.slice(0, 4));
  const [details, context] = await Promise.all([
    listOperatingExpenseDetails(organizationId, year),
    vendorDraft && actorId && resolution.vendorName?.trim() ? loadVendorContext(organizationId, year, actorId) : undefined,
  ]);
  const match = operatingDraftMatch(resolution, period, details, context);
  if (match?.review) return undefined;
  const matches = match ? [match.detail] : details.filter((detail) => resolution.expenseDetailId
    ? detail.id === resolution.expenseDetailId
    : detail.code === recommendation?.detailCode);
  const [detail] = matches;
  if (matches.length !== 1 || detail.status !== "CONFIRMED" || !detail.budgetId) return undefined;

  const candidate = {
    ...resolution,
    budgetId: detail.budgetId,
    budgetItem: detail.budgetItem,
    expenseDetailId: detail.id,
    operationExpenseDetail: detail.name,
    representativeAccountTitle: match?.accountTitle ?? resolution.representativeAccountTitle,
    accountAllocations: resolution.accountAllocations?.map((allocation) => ({ ...allocation,
      accountTitle: match?.accountTitle ?? allocation.accountTitle, budgetItem: detail.budgetItem })),
    budgetSnapshot: { ...resolution.budgetSnapshot, budgetPeriod: period },
  };
  const [profiles, reservationCredits] = await Promise.all([
    loadedProfiles && getExpenseBudgetPeriod(resolution) === period ? loadedProfiles : listExpenseBudgetProfiles(organizationId, [period]),
    loadDraftReservationCredits(organizationId, [candidate]),
  ]);
  const profile = resolveBudgetProfileById(detail.budgetId, period, profiles);
  if (profile?.mappingStatus !== "CONFIRMED" || (profile.monthlyBudgetAmount <= 0 && profile.currentAnnualBudgetAmount <= 0)) return undefined;

  // The live totals have not counted this draft against the newly linked budget yet.
  const [refreshed] = refreshOpenExpenseResolutionBudgetSnapshots([{ ...candidate, budgetMonth: undefined }], profiles, reservationCredits);
  return { ...refreshed, budgetMonth: `${period}-01` };
}

export async function loadExpenseDetailBudget(resolution: ManagedExpenseResolution, actor: { organization_id: string; user_id: string }) {
  const view = await loadExpenseResolutionBudgetView([resolution], actor.organization_id);
  const automatic = resolution.expenseKind === "BANK_POST_APPROVAL" && resolution.approvalPolicy?.kind !== "HISTORICAL"
    && resolution.authorization?.author_user_id === actor.user_id
    ? await prepareAutomaticExpenseBudgetLink(resolution, actor.organization_id, view.budgetProfiles, actor.user_id)
      .catch(() => undefined)
    : undefined;
  return {
    resolution: view.resolutions[0],
    budgetLookupStatus: view.lookupStatuses[resolution.id],
    automaticBudget: automatic && createExpenseBudgetDecisionSnapshot(automatic, "LINKED"),
    budgetProfiles: view.budgetProfiles,
  };
}

function applyApprovedBudgetDecision(resolution: ManagedExpenseResolution): ManagedExpenseResolution {
  if (resolution.approvalStatus !== "승인완료") return resolution;
  const decision = [...resolution.history]
    .reverse()
    .find((item) => item.budgetDecision?.source === "OFFICIAL_BUDGET")
    ?.budgetDecision;
  if (!decision || decision.lookupStatus !== "LINKED") return resolution;
  const budgetUsageRate = decision.annualBudgetAmount && decision.annualRemainingAmount !== undefined
    ? Number((((decision.annualBudgetAmount - decision.annualRemainingAmount) / decision.annualBudgetAmount) * 100).toFixed(1))
    : decision.monthlyBudgetAmount > 0
    ? Number(((decision.expectedUsedAmount / decision.monthlyBudgetAmount) * 100).toFixed(1))
    : 0;
  return {
    ...resolution,
    budgetSnapshot: {
      ...resolution.budgetSnapshot,
      budgetCheckStatus: decision.budgetCheckStatus as ManagedExpenseResolution["budgetSnapshot"]["budgetCheckStatus"],
      budgetId: decision.budgetId,
      budgetPeriod: decision.budgetPeriod,
      budgetUsageRate,
      currentRequestAmount: decision.currentRequestAmount,
      expectedUsedAmount: decision.expectedUsedAmount,
      monthlyBudgetAmount: decision.monthlyBudgetAmount,
      remainingBudgetAmount: decision.remainingBudgetAmount,
      ...(decision.annualRemainingAmount === undefined ? {} : {
        currentAnnualBudgetAmount: decision.annualBudgetAmount ?? resolution.budgetSnapshot.currentAnnualBudgetAmount,
        annualUsedAmount: decision.annualUsedAmount,
        annualReservedAmount: decision.annualReservedAmount,
        annualPendingAmount: decision.annualPendingAmount,
        annualPaidPending: decision.annualPaidPending,
        annualRemainingAmount: decision.annualRemainingAmount,
      }),
    },
  };
}

export async function loadExpenseResolutionBudgetView(
  resolutions: ManagedExpenseResolution[],
  organizationId: string,
): Promise<ExpenseResolutionBudgetView> {
  if (!resolutions.length) return { budgetProfiles: {}, lookupStatuses: {}, resolutions: [] };
  const periods = Array.from(new Set(
    resolutions
      .map(getExpenseBudgetPeriod)
      .filter((period): period is string => Boolean(period)),
  ));
  const [budgetProfiles, reservationCredits] = await Promise.all([
    listExpenseBudgetProfiles(organizationId, periods),
    loadDraftReservationCredits(organizationId, resolutions),
  ]);
  const refreshed = refreshOpenExpenseResolutionBudgetSnapshots(resolutions, budgetProfiles, reservationCredits)
    .map(applyApprovedBudgetDecision);
  const lookupStatuses = Object.fromEntries(refreshed.map((resolution) => {
    const profile = resolveBudgetProfileById(
      resolution.budgetId,
      resolution.budgetSnapshot?.budgetPeriod,
      budgetProfiles,
    );
    const linked = Boolean(profile && (profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0));
    return [resolution.id, linked ? "LINKED" : "UNBUDGETED"];
  })) as Record<string, ExpenseBudgetLookupStatus>;

  return { budgetProfiles, lookupStatuses, resolutions: refreshed };
}

export function createExpenseBudgetDecisionSnapshot(
  resolution: ManagedExpenseResolution,
  lookupStatus: ExpenseBudgetLookupStatus,
  checkedAt = new Date().toISOString(),
): ExpenseBudgetDecisionSnapshot {
  const budget = resolution.budgetSnapshot;
  const linked = lookupStatus === "LINKED";
  return {
    budgetCheckStatus: linked ? budget.budgetCheckStatus : "예산항목 선택 필요",
    budgetId: linked ? budget.budgetId ?? resolution.budgetId : undefined,
    budgetItem: resolution.budgetItem,
    budgetPeriod: budget.budgetPeriod,
    checkedAt,
    currentRequestAmount: budget.currentRequestAmount,
    expectedUsedAmount: linked ? budget.expectedUsedAmount : resolution.totalPaymentAmount,
    lookupStatus,
    monthlyBudgetAmount: linked ? budget.monthlyBudgetAmount : 0,
    remainingBudgetAmount: linked ? budget.remainingBudgetAmount : 0,
    ...(linked && budget.annualRemainingAmount !== undefined ? {
      annualBudgetAmount: budget.currentAnnualBudgetAmount,
      annualUsedAmount: budget.annualUsedAmount,
      annualReservedAmount: budget.annualReservedAmount,
      annualPendingAmount: budget.annualPendingAmount,
      annualPaidPending: budget.annualPaidPending,
      annualRemainingAmount: budget.annualRemainingAmount,
    } : {}),
    source: "OFFICIAL_BUDGET",
  };
}
