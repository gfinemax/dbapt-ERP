import { beforeEach, describe, expect, it, vi } from "vitest";
const list = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/expense-resolution-repository", () => ({ listExpenseResolutionPageFromSupabase: list }));
const conversion = vi.hoisted(() => ({ load: vi.fn() }));
const formOptions = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: async () => ({ user_id: "user", organization_id: "org", display_name: "담당자", active: true, permissions: ["ADMIN"] }) }));
vi.mock("@/features/finance/quick-expense-conversion-repository", () => ({ loadQuickExpenseConversionDraft: conversion.load }));
vi.mock("@/features/finance/expense-resolution-form-options.server", () => ({ loadExpenseResolutionFormOptions: formOptions.load }));
import ExpenseResolutionsRoute, { selectExpenseResolutionBudgetItems } from "./page";

describe("expense resolutions route", () => {
  beforeEach(() => {
    list.mockReset().mockResolvedValue({ items: [], pagination: { page: 1 } });
    conversion.load.mockReset();
    formOptions.load.mockReset().mockResolvedValue({ bankTransactions: [] });
  });
  it("never presents a failed or unconfigured repository as zero resolutions", async () => {
    list.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      const page = await ExpenseResolutionsRoute();
      expect(page.props.title).toBe("지출결의서 관리");
      expect(page.props.initialResolutions).toBeUndefined();
    }
  });
  it("renders the expense resolution page component", async () => {
    expect(await ExpenseResolutionsRoute()).toMatchObject({
      type: expect.any(Function),
    });
  });
  it("opens the pending tab from the bank upload receipt without starting a draft", async () => {
    const page = await ExpenseResolutionsRoute({ searchParams: Promise.resolve({ view: "withdrawals" }) });
    expect(page.props.initialWithdrawalsOpen).toBe(true);
    expect(page.props.loadPendingWithdrawals).toBe("api");
    expect(formOptions.load).not.toHaveBeenCalled();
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
  it("refreshes the budget for the edit target when opening a direct edit link", () => {
    const target = { id: "target" };
    expect(selectExpenseResolutionBudgetItems([
      { id: "other-1" },
      target,
      { id: "other-2" },
    ] as never, "target")).toEqual([target]);
    expect(selectExpenseResolutionBudgetItems([target] as never)).toEqual([target]);
  });
});
