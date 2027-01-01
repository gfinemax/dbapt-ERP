import { describe, expect, it } from "vitest";

import { budgetProfilePeriodKey } from "./budget-profile-lookup";
import { refreshOpenExpenseResolutionBudgetSnapshots } from "./expense-resolution-budget-refresh";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

describe("refreshOpenExpenseResolutionBudgetSnapshots", () => {
  it("counts a verified paid draft only once and excludes source IDs from saved snapshots", () => {
    const draft = expenseResolutionFixture({ id: "a", approvalStatus: "작성중", budgetId: "b", totalPaymentAmount: 500 });
    const [paid, other] = refreshOpenExpenseResolutionBudgetSnapshots([draft, { ...draft, id: "other" }], {
      b: { ...draft.budgetSnapshot, budgetId: "b", currentAnnualBudgetAmount: 1500, annualUsedAmount: 0,
        annualReservedAmount: 100, annualPendingAmount: 500, annualPaidPending: 500, paidResolutionIds: ["a"] },
    });
    expect(paid.budgetSnapshot.annualRemainingAmount).toBe(900);
    expect(other.budgetSnapshot.annualRemainingAmount).toBe(400);
    expect(paid.budgetSnapshot.paidResolutionIds).toBeUndefined();
  });

  it("uses the fiscal-year balance without adding a pending resolution twice", () => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인대기", budgetId: "communications", budgetMonth: "2026-07-01", totalPaymentAmount: 75_960,
    });
    const [projected] = refreshOpenExpenseResolutionBudgetSnapshots([resolution], {
      communications: {
        ...resolution.budgetSnapshot, budgetId: "communications", monthlyBudgetAmount: 100_000,
        currentAnnualBudgetAmount: 1_200_000, usedAmount: 39_780, pendingApprovalAmount: 75_960,
        annualUsedAmount: 500_000, annualReservedAmount: 24_040, annualPendingAmount: 75_960,
      },
    });
    expect(projected.budgetSnapshot).toMatchObject({
      remainingBudgetAmount: -15_740, annualRemainingAmount: 600_000, budgetCheckStatus: "정상", budgetUsageRate: 50,
    });
  });

  it("refreshes an unresolved zero snapshot from the matching live monthly budget", () => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "작성중",
      budgetId: "00000000-0000-4000-8000-000000000001",
      budgetItem: "운영비 > 복리후생비(식대)",
      budgetMonth: "2026-01-01",
      budgetSnapshot: { budgetCheckStatus: "주의", budgetPeriod: "2026-01", budgetUsageRate: 0, calculationBasis: "2026년도 총회 승인 운영비 예산안", currentAnnualBudgetAmount: 0, currentRequestAmount: 252_000, expectedUsedAmount: 252_000, monthlyBudgetAmount: 0, paymentWaitingAmount: 0, pendingApprovalAmount: 0, previousAnnualBudgetAmount: 0, remainingBudgetAmount: 0, usedAmount: 0 },
      totalPaymentAmount: 252_000,
    });
    const refreshed = refreshOpenExpenseResolutionBudgetSnapshots([resolution], {
      복리후생비: { budgetId: "00000000-0000-4000-8000-000000000001", budgetPeriod: "2026-11", calculationBasis: "식비 등", currentAnnualBudgetAmount: 7_800_000, monthlyBudgetAmount: 650_000, paymentWaitingAmount: 0, pendingApprovalAmount: 335_000, previousAnnualBudgetAmount: 0, reservedAmount: 0, usedAmount: 0 },
      [budgetProfilePeriodKey("복리후생비", "2026-01")]: { budgetId: "00000000-0000-4000-8000-000000000001", budgetPeriod: "2026-01", calculationBasis: "식비 등", currentAnnualBudgetAmount: 7_800_000, monthlyBudgetAmount: 650_000, paymentWaitingAmount: 0, pendingApprovalAmount: 335_000, previousAnnualBudgetAmount: 0, reservedAmount: 0, usedAmount: 0 },
    })[0];

    expect(refreshed.budgetSnapshot).toMatchObject({ budgetCheckStatus: "정상", budgetUsageRate: 51.5, currentAnnualBudgetAmount: 7_800_000, currentRequestAmount: 252_000, expectedUsedAmount: 335_000, monthlyBudgetAmount: 650_000, remainingBudgetAmount: 315_000 });
  });

  it("preserves approved historical snapshots", () => {
    const approved = expenseResolutionFixture({ approvalStatus: "승인완료" });
    expect(refreshOpenExpenseResolutionBudgetSnapshots([approved], {})[0]).toBe(approved);
  });

  it("does not infer an official link from a similar display name without a budget ID", () => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "작성중",
      budgetItem: "운영비 > 복리후생비(식대)",
    });
    const profile = { budgetId: "budget-1", budgetPeriod: "2026-07", calculationBasis: "식비 등", currentAnnualBudgetAmount: 7_800_000, monthlyBudgetAmount: 650_000, paymentWaitingAmount: 0, pendingApprovalAmount: 0, previousAnnualBudgetAmount: 0, reservedAmount: 0, usedAmount: 0 };

    expect(refreshOpenExpenseResolutionBudgetSnapshots([resolution], { 복리후생비: profile })[0]).toBe(resolution);
  });
});
