import { beforeEach, describe, expect, it, vi } from "vitest";
const list = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/expense-resolution-repository", () => ({ listExpenseResolutionPageFromSupabase: list }));
const conversion = vi.hoisted(() => ({ load: vi.fn() }));
const formOptions = vi.hoisted(() => ({ load: vi.fn() }));
const loadBudget = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: async () => ({ user_id: "user", organization_id: "org", display_name: "담당자", active: true, permissions: ["ADMIN"] }) }));
vi.mock("@/features/finance/quick-expense-conversion-repository", () => ({ loadQuickExpenseConversionDraft: conversion.load }));
vi.mock("@/features/finance/expense-resolution-form-options.server", () => ({ loadExpenseResolutionFormOptions: formOptions.load }));
vi.mock("@/features/finance/expense-resolution-budget-view", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/finance/expense-resolution-budget-view")>(),
  loadExpenseDetailBudget: loadBudget,
}));
import ExpenseResolutionsRoute from "./page";

describe("expense resolutions route", () => {
  beforeEach(() => {
    list.mockReset().mockResolvedValue({ items: [], pagination: { page: 1 } });
    conversion.load.mockReset();
    formOptions.load.mockReset().mockResolvedValue({ bankTransactions: [] });
    loadBudget.mockReset();
  });
  it("never presents a failed or unconfigured repository as zero resolutions", async () => {
    list.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      const page = await ExpenseResolutionsRoute();
      expect(page.props.title).toBe("지출결의서 관리");
      expect(page.props.initialResolutions).toBeUndefined();
    }
  });
  it("renders a populated list without loading live budgets", async () => {
    const items = [{ id: "one" }, { id: "two" }];
    list.mockResolvedValue({ items, pagination: { page: 1 } });
    const page = await ExpenseResolutionsRoute();
    expect(page.props.initialResolutions).toBe(items);
    expect(loadBudget).not.toHaveBeenCalled();
  });
  it("opens the pending tab from the bank upload receipt without starting a draft", async () => {
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ view: "withdrawals" }) });
    expect(page.props.initialWithdrawalsOpen).toBe(true);
    expect(page.props.loadPendingWithdrawals).toBe("api");
    expect(formOptions.load).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    const detail = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ view: "withdrawals", resolutionId: "existing" }) });
    expect(detail.props.initialWithdrawalsOpen).toBe(false);
  });
  it("passes supported authoring intent without making it an approval command", async () => {
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ start: "reimbursement" }) });
    expect(page.props.initialEntryStart).toBe("reimbursement");
    expect(page.props.initialResolutionId).toBeUndefined();
  });
  it("opens the original ID instead of a second draft when both parameters are present", async () => {
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ start: "advance", resolutionId: "er_2026_0001" }) });
    expect(page.props.initialResolutionId).toBe("er_2026_0001");
    expect(page.props.initialEntryStart).toBeUndefined();
  });
  it("loads a quick source into the shared formal authoring screen", async () => {
    const draft = { sourceId: "quick-one", recordStatus: "NEEDS_RESOLUTION", evidenceFiles: [] };
    conversion.load.mockResolvedValue(draft);
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ quickExpenseId: "quick-one" }) });
    expect(conversion.load).toHaveBeenCalledWith("quick-one");
    expect(page.props.initialQuickExpense).toBe(draft);
    expect(page.props.initialResolutionId).toBeUndefined();
  });
  it("loads the source referenced by the bank upload link and reports previously linked sources", async () => {
    const params = { searchParams: Promise.resolve({ bankTransactionId: "bank-one" }) };
    formOptions.load.mockResolvedValueOnce({ bankTransactions: [{ id: "bank-one" }] });
    const available = await ExpenseResolutionsRoute(params);
    expect(available.props.initialBankTransactionId).toBe("bank-one");
    expect(formOptions.load).toHaveBeenCalledWith("bank-one", undefined, expect.objectContaining({ organization_id: "org" }));
    expect(available.props.initialFormOptions.bankTransactions).toEqual([{ id: "bank-one" }]);
    formOptions.load.mockResolvedValueOnce({ bankTransactions: [{ id: "bank-one", linkedResolutionId: "already-linked" }] });
    const linked = await ExpenseResolutionsRoute(params);
    expect(linked.props.dataLoadError).toContain("출금 및 결의 연결 상태");
  });
  it("opens an already linked resolution instead of creating another draft", async () => {
    conversion.load.mockResolvedValue({ sourceId: "quick-one", recordStatus: "CONVERTED", linkedResolutionId: "resolution-one", evidenceFiles: [] });
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ quickExpenseId: "quick-one" }) });
    expect(page.props.initialQuickExpense).toBeUndefined();
    expect(page.props.initialResolutionId).toBe("resolution-one");
  });
  it.each([undefined, "edit"])("refreshes only the opened document for a direct link (mode %s)", async (mode) => {
    const target = { id: "target" };
    const other = { id: "other" };
    const refreshedTarget = { ...target, budgetSnapshot: { remainingBudgetAmount: 100 } };
    list.mockResolvedValue({ items: [other, target], detail: target, pagination: { page: 1 } });
    loadBudget.mockResolvedValue({ resolution: refreshedTarget, budgetProfiles: {} });
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ resolutionId: target.id, mode }) });
    expect(loadBudget).toHaveBeenCalledExactlyOnceWith(target, expect.objectContaining({ organization_id: "org", user_id: "user" }));
    expect(page.props.initialResolutions).toEqual([other, refreshedTarget]);
  });
});
