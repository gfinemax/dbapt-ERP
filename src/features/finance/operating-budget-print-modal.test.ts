import { describe, expect, it } from "vitest";

import type { BudgetProfile } from "./expense-resolution-page";
import { getOperatingBudgetPrintRows } from "./operating-budget-print-modal";
import { budgetProfilePeriodKey } from "./budget-profile-lookup";

describe("operating budget print rows", () => {
  it("prints the July salary change once without duplicating month-specific profiles", () => {
    const profile = { monthlyBudgetAmount: 2300000, currentAnnualBudgetAmount: 34800000 } as BudgetProfile;
    const profiles: Record<string, BudgetProfile> = { 직원: profile };
    for (let month = 7; month <= 12; month++) {
      profiles[budgetProfilePeriodKey("직원", "2026-" + String(month).padStart(2, "0"))] = { ...profile, monthlyBudgetAmount: 3500000 };
    }
    expect(getOperatingBudgetPrintRows(profiles)).toMatchObject([{
      annualAmount: 34800000, monthlyAmount: 2900000, quarterlyAmounts: [6900000, 6900000, 10500000, 10500000],
    }]);
  });
  it("keeps monthly, quarterly, and annual budget amounts aligned", () => {
    const profile = {
      calculationBasis: "월 100만원",
      currentAnnualBudgetAmount: 12_000_000,
      monthlyBudgetAmount: 1_000_000,
      previousAnnualBudgetAmount: 9_000_000,
    } as BudgetProfile;

    expect(getOperatingBudgetPrintRows({ "운영비 > 사무용품비": profile })).toEqual([
      expect.objectContaining({
        annualAmount: 12_000_000,
        itemLabel: "사무용품비",
        monthlyAmounts: Array.from({ length: 12 }, () => 1_000_000),
        previousAnnualAmount: 9_000_000,
        quarterlyAmounts: [3_000_000, 3_000_000, 3_000_000, 3_000_000],
      }),
    ]);
  });
});
