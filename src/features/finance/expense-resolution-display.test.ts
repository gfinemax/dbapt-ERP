import { describe, expect, it } from "vitest";

import {
  getBudgetOverageAmount,
  getResolutionAccountTitle,
  getResolutionListSubject,
  getResolutionOverBudgetAmount,
  isPostApprovalResolution,
} from "./expense-resolution-display";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

describe("expense resolution account display", () => {
  const allocation = { id: "travel", accountTitle: "여비교통비", amount: "12000", budgetItem: "제세공과금>여비교통비", description: "" };

  it("preserves a linked detail and a legacy account subtype", () => {
    expect(getResolutionAccountTitle(expenseResolutionFixture({
      accountAllocations: [allocation], expenseDetailId: "travel-detail", operationExpenseDetail: "여비·교통·주차비",
    }))).toBe("여비·교통·주차비");
    expect(getResolutionAccountTitle(expenseResolutionFixture({
      accountAllocations: [allocation], operationExpenseDetail: "여비교통비(주차료)",
    }))).toBe("여비교통비(주차료)");
  });

  it("displays multiple saved accounts as a split expense", () => {
    expect(getResolutionAccountTitle(expenseResolutionFixture({
      accountAllocations: [allocation, { ...allocation, id: "supplies", accountTitle: "소모품비" }],
      operationExpenseDetail: "여비교통비",
    }))).toBe("복합계정");
  });
});

describe("expense resolution budget overage display", () => {
  it("treats a positive remaining budget as available balance, not an overage", () => {
    expect(getBudgetOverageAmount(470_000)).toBe(0);
    expect(getResolutionOverBudgetAmount({
      budgetSnapshot: { remainingBudgetAmount: 470_000 },
      resolutionType: "SINGLE",
      totalOverBudgetAmount: 470_000,
    })).toBe(0);
  });

  it("converts only a negative remaining budget to a positive overage amount", () => {
    expect(getBudgetOverageAmount(-70_000)).toBe(70_000);
    expect(getResolutionOverBudgetAmount({
      budgetSnapshot: { remainingBudgetAmount: -70_000 },
      resolutionType: "SINGLE",
      totalOverBudgetAmount: 0,
    })).toBe(70_000);
  });

  it("preserves the summed overage amount for batch resolutions", () => {
    expect(getResolutionOverBudgetAmount({
      budgetSnapshot: { remainingBudgetAmount: 470_000 },
      resolutionType: "BATCH",
      totalOverBudgetAmount: 125_000,
    })).toBe(125_000);
  });
});

describe("expense resolution list display", () => {
  it("uses the canonical expense kind when an older JSON snapshot omits the post-approval flag", () => {
    expect(isPostApprovalResolution({
      expenseKind: "BANK_POST_APPROVAL",
      isPostApproval: undefined,
    })).toBe(true);
  });

  it("removes the duplicate post-approval suffix only from the list title", () => {
    expect(getResolutionListSubject({
      expenseKind: "BANK_POST_APPROVAL",
      isPostApproval: undefined,
      operationExpenseDetail: "업무추진비",
      projectName: "사무국 운영관리",
      resolutionType: "SINGLE",
      subject: "2026-10-31 축하화환 사후결의",
    })).toBe("2026-10-31 축하화환");
  });

  it("preserves a regular resolution title that happens to contain the same wording", () => {
    expect(getResolutionListSubject({
      expenseKind: "GENERAL",
      isPostApproval: false,
      operationExpenseDetail: "회의비",
      projectName: "사무국 운영관리",
      resolutionType: "SINGLE",
      subject: "사후결의 운영기준 검토",
    })).toBe("사후결의 운영기준 검토");
  });
});
