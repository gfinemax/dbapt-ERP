import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listExpenseBudgetProfiles } from "./budget-profile-repository";
import { budgetProfilePeriodKey } from "./budget-profile-lookup";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), legacy: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: () => ({ schema: () => ({ rpc: mocks.rpc }) }),
}));
vi.mock("@/features/approval/approval-settings-repository", () => ({ listApprovalBudgets: mocks.legacy }));

describe("expense budget reporting", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T15:01:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("reads distinct periods once and keeps the Seoul current month as the default", async () => {
    const row = {
      id: "new", budget_item: "운영", approved_amount: 200, monthly_amount: 20,
      quick_amount: 2, personal_amount: 3, resolution_amount: 4, manual_amount: 1,
      annual_used_amount: 60, annual_reserved_amount: 7, annual_pending_amount: 9,
      unpaid_amount: 5, reserved_amount: 6, pending_amount: 4, mapping_status: "CONFIRMED",
    };
    mocks.rpc.mockResolvedValue({ data: { "2026-12": [{ ...row, id: "old" }], "2027-01": [row] } });
    const profiles = await listExpenseBudgetProfiles("org", ["2026-12", "2026-12", "bad", "2027-01"]);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("expense_budget_profiles", {
      p_org: "org", p_months: ["2026-12-01", "2027-01-01"],
    });
    expect(profiles["운영"]).toMatchObject({
      budgetId: "new", usedAmount: 10, annualUsedAmount: 60, annualReservedAmount: 7,
      annualPendingAmount: 9, paymentWaitingAmount: 5, reservedAmount: 6, pendingApprovalAmount: 4,
    });
    expect(profiles[budgetProfilePeriodKey("운영", "2026-12")].budgetId).toBe("old");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("uses the existing scoped query when the reporting function is unavailable", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
    mocks.legacy.mockResolvedValue([]);
    await listExpenseBudgetProfiles("org");
    expect(mocks.legacy).toHaveBeenCalledWith("org", "2027-01", true);
  });

  it("does not interpret permission errors or missing months as empty budgets", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } }).mockResolvedValueOnce({ data: {} });
    await expect(listExpenseBudgetProfiles("org")).rejects.toThrow("월별 예산");
    await expect(listExpenseBudgetProfiles("org")).rejects.toThrow("월별 예산");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});
