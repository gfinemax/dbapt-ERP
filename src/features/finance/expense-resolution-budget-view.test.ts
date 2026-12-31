import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ budgets: vi.fn(), details: vi.fn(), vendor: vi.fn() }));
vi.mock("./vendor-context.server", () => ({ loadVendorContext: mocks.vendor }));
vi.mock("./budget-profile-repository", () => ({ listExpenseBudgetProfiles: mocks.budgets }));
vi.mock("./operating-budget-repository", () => ({ listOperatingExpenseDetails: mocks.details }));

import { budgetProfilePeriodKey } from "./budget-profile-lookup";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { createExpenseBudgetDecisionSnapshot, loadExpenseDetailBudget, loadExpenseResolutionBudgetView, prepareAutomaticExpenseBudgetLink } from "./expense-resolution-budget-view";
import { createEditFormState } from "./expense-resolution-form";
import { proposeExpenseBudgetLink } from "./expense-resolution-budget-link";
import type { VendorContext } from "./vendor-classification";

describe("expense resolution budget view", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["복리후생비(식대)", "운영비"])("uses the same welfare classification for editing and requesting a draft with %s", async accountTitle => {
    const vendor = "옛골식당";
    const budgetItem = accountTitle === "운영비" ? "" : "예산 미편성 > " + accountTitle;
    const doc = expenseResolutionFixture({
      subject: vendor, vendorName: vendor, actualExpenseDate: "2026-07-31", bankTransactionId: "bank",
      expenseKind: "BANK_POST_APPROVAL", creationSource: "DIRECT", totalPaymentAmount: 448000,
      budgetItem, operationExpenseDetail: accountTitle, representativeAccountTitle: accountTitle,
      accountAllocations: [{ accountTitle, amount: "448000", id: "a", description: vendor, budgetItem }],
    });
    const meal = { code: "WELFARE-MEAL", name: "식대·간식비", budgetId: "w", detailId: "m", budgetItem: "복리후생비", accountTitle: "복리후생비" };
    const drink = { ...meal, code: "WELFARE-DRINK", name: "음료", detailId: "d" };
    const context: VendorContext = { year: 2026, choices: [meal, drink], history: [
      { vendor, kind: "confirmed", accountTitle: "복리후생비(식대)", detailId: "m" },
    ] };
    const details = context.choices.map(c => ({ ...c, id: c.detailId, groupName: "복리후생비", status: "CONFIRMED" as const, quickExpenseEligible: false }));
    const profiles = { 복리후생비: { ...doc.budgetSnapshot, budgetId: "w", mappingStatus: "CONFIRMED" as const,
      currentAnnualBudgetAmount: 7800000, annualUsedAmount: 2768500, annualReservedAmount: 1746300 } };
    mocks.vendor.mockResolvedValue(context);
    mocks.details.mockResolvedValue(details);
    const predict = (row = doc) => prepareAutomaticExpenseBudgetLink(row, "org", profiles, "writer");
    const edit = (row = doc) => proposeExpenseBudgetLink(createEditFormState(row), details, profiles, context);
    const expected = { expenseDetailId: "m", budgetItem: "복리후생비", operationExpenseDetail: "식대·간식비",
      accountAllocations: [expect.objectContaining({ accountTitle: "복리후생비", budgetItem: "복리후생비" })] };
    expect(edit()).toMatchObject(expected);
    expect(await predict()).toMatchObject({ ...expected, representativeAccountTitle: "복리후생비", budgetId: "w", budgetMonth: "2026-07-01",
      budgetSnapshot: { annualRemainingAmount: 2837200 } });
    expect(mocks.vendor).toHaveBeenCalledWith("org", 2026, "writer");
    expect(doc.accountAllocations?.[0].accountTitle).toBe(accountTitle);
    expect(await predict({ ...doc, correctedAccountSubjectId: "reviewed" })).toBeUndefined();
    for (const change of [{ subject: "이사회 식대" }, { relatedMeeting: "제12차" }, { budgetOverReason: "별도 확인" }, { budgetItem: "회의비" },
      { accountAllocations: [...doc.accountAllocations!, ...doc.accountAllocations!] }]) {
      expect(edit({ ...doc, ...change })).toBeUndefined();
      expect(await predict({ ...doc, ...change })).toBeUndefined();
    }
    context.history.push({ vendor, kind: "confirmed", detailId: "d" });
    expect(edit()).toBeUndefined();
    expect(await predict()).toBeUndefined();
  });

  it("previews an unambiguous official budget for the draft author without replacing the stored link", async () => {
    const resolution = expenseResolutionFixture({
      actualExpenseDate: "2026-07-02", totalPaymentAmount: 55_000, expenseKind: "BANK_POST_APPROVAL",
      expenseDetailId: "detail", authorization: { author_user_id: "author", version: 1, steps: [] },
    });
    mocks.budgets.mockResolvedValue({ 통신비: {
      ...resolution.budgetSnapshot, budgetId: "budget", monthlyBudgetAmount: 100_000, mappingStatus: "CONFIRMED",
    } });
    mocks.details.mockResolvedValue([{ id: "detail", budgetId: "budget", budgetItem: "통신비", name: "인터넷 요금", status: "CONFIRMED" }]);

    const detail = await loadExpenseDetailBudget(resolution, { user_id: "author", organization_id: "org" });
    expect(detail.automaticBudget).toMatchObject({ budgetId: "budget", budgetItem: "통신비", lookupStatus: "LINKED", remainingBudgetAmount: 45_000 });
    expect(detail.resolution.budgetId).toBeUndefined();
    expect(detail.budgetLookupStatus).toBe("UNBUDGETED");
    expect(mocks.budgets).toHaveBeenCalledExactlyOnceWith("org", ["2026-07"]);
    expect((await loadExpenseDetailBudget(resolution, { user_id: "reviewer", organization_id: "org" })).automaticBudget).toBeUndefined();
    expect(mocks.details).toHaveBeenCalledOnce();
  });

  it("replaces a stale zero snapshot with the official period budget", async () => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인대기",
      budgetId: "budget-jan",
      budgetItem: "운영비 > 복리후생비(식대)",
      budgetMonth: "2026-01-01",
      id: "resolution-jan",
      totalPaymentAmount: 252_000,
    });
    resolution.budgetSnapshot = { ...resolution.budgetSnapshot, budgetPeriod: "2026-01", currentAnnualBudgetAmount: 0, monthlyBudgetAmount: 0 };
    const profile = {
      budgetId: "budget-jan",
      budgetPeriod: "2026-01",
      calculationBasis: "기존 편성예산",
      currentAnnualBudgetAmount: 7_800_000,
      monthlyBudgetAmount: 650_000,
      paymentWaitingAmount: 0,
      pendingApprovalAmount: 335_000,
      previousAnnualBudgetAmount: 0,
      reservedAmount: 0,
      usedAmount: 0,
    };
    mocks.budgets.mockResolvedValue({ 복리후생비: profile, [budgetProfilePeriodKey("복리후생비", "2026-01")]: profile });

    const result = await loadExpenseResolutionBudgetView([resolution], "org");

    expect(result.lookupStatuses).toEqual({ "resolution-jan": "LINKED" });
    expect(result.resolutions[0].budgetSnapshot).toMatchObject({
      budgetPeriod: "2026-01",
      expectedUsedAmount: 335_000,
      monthlyBudgetAmount: 650_000,
      remainingBudgetAmount: 315_000,
    });
  });

  it("distinguishes a completed lookup with no official budget from a lookup failure", async () => {
    const resolution = expenseResolutionFixture({ id: "unbudgeted" });
    mocks.budgets.mockResolvedValue({});
    const result = await loadExpenseResolutionBudgetView([resolution], "org");
    expect(result.lookupStatuses).toEqual({ unbudgeted: "UNBUDGETED" });
    expect(createExpenseBudgetDecisionSnapshot(result.resolutions[0], "UNBUDGETED")).toMatchObject({
      budgetId: undefined,
      lookupStatus: "UNBUDGETED",
      monthlyBudgetAmount: 0,
      source: "OFFICIAL_BUDGET",
    });
  });

  it("keeps a name-only match unbudgeted until an official budget ID is saved", async () => {
    const resolution = expenseResolutionFixture({
      budgetItem: "운영비 > 복리후생비(식대)",
      id: "name-only",
    });
    mocks.budgets.mockResolvedValue({ 복리후생비: {
      budgetId: "budget-jan",
      budgetPeriod: "2026-07",
      calculationBasis: "기존 편성예산",
      currentAnnualBudgetAmount: 7_800_000,
      monthlyBudgetAmount: 650_000,
      paymentWaitingAmount: 0,
      pendingApprovalAmount: 0,
      previousAnnualBudgetAmount: 0,
      reservedAmount: 0,
      usedAmount: 0,
    } });

    const result = await loadExpenseResolutionBudgetView([resolution], "org");

    expect(result.lookupStatuses).toEqual({ "name-only": "UNBUDGETED" });
    expect(result.resolutions[0]).toBe(resolution);
  });

  it("uses the approval-time official decision for an approved display without changing the stored record", async () => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인완료",
      budgetItem: "운영비 > 복리후생비(식대)",
      id: "approved-resolution",
    });
    resolution.budgetSnapshot = { ...resolution.budgetSnapshot, budgetPeriod: "2026-01", monthlyBudgetAmount: 0 };
    resolution.history = [{
      actionAt: "2026-01-30T09:00:00.000Z",
      actionLabel: "최종 승인",
      actionType: "APPROVED",
      actorName: "안동연",
      actorTitle: "조합장",
      budgetDecision: {
        budgetCheckStatus: "정상",
        budgetId: "budget-jan",
        budgetItem: resolution.budgetItem,
        budgetPeriod: "2026-01",
        checkedAt: "2026-01-30T09:00:00.000Z",
        currentRequestAmount: 252_000,
        expectedUsedAmount: 335_000,
        lookupStatus: "LINKED",
        monthlyBudgetAmount: 650_000,
        remainingBudgetAmount: 315_000,
        source: "OFFICIAL_BUDGET",
      },
      id: "history-1",
    }];
    mocks.budgets.mockResolvedValue({ 복리후생비: {
      budgetId: "budget-jan",
      budgetPeriod: "2026-01",
      calculationBasis: "기존 편성예산",
      currentAnnualBudgetAmount: 7_800_000,
      monthlyBudgetAmount: 650_000,
      paymentWaitingAmount: 0,
      pendingApprovalAmount: 0,
      previousAnnualBudgetAmount: 0,
      reservedAmount: 0,
      usedAmount: 335_000,
    } });

    const result = await loadExpenseResolutionBudgetView([resolution], "org");

    expect(resolution.budgetSnapshot.monthlyBudgetAmount).toBe(0);
    expect(result.resolutions[0].budgetSnapshot).toMatchObject({
      budgetUsageRate: 51.5,
      expectedUsedAmount: 335_000,
      monthlyBudgetAmount: 650_000,
      remainingBudgetAmount: 315_000,
    });
  });
});
