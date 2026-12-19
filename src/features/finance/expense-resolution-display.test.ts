import { describe, expect, it } from "vitest";

import {
  getBudgetOverageAmount,
  getExpensePurposeDraft,
  getExpenseSubjectPresentation,
  getResolutionAccountTitle,
  getResolutionSubject,
  getResolutionOverBudgetAmount,
  isPostApprovalResolution,
} from "./expense-resolution-display";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

describe("expense resolution purpose draft", () => {
  const importedPurpose = "2026-10-27 조합 운영계좌에서 지급된 쿠팡 거래를 개별 사후결의함.";
  const importedDraft: Parameters<typeof getExpensePurposeDraft>[0] = {
    actualExpenseDate: "2026-10-27",
    vendorName: "쿠팡",
    expenseKind: "BANK_POST_APPROVAL",
    expenseTiming: "REIMBURSEMENT",
    paymentFlowType: "사후정산",
    reason: importedPurpose,
    resolutionType: "SINGLE",
    batchItems: [],
    singleItems: [{ id: "item", itemName: "소모품비 / 쿠팡", quantity: "1", unitPrice: "27440", supplyAmount: 27440, vatAmount: 0, totalAmount: 27440, memo: "조합통장 계좌이체 원본 연결." }],
    accountAllocations: [{ id: "allocation", accountTitle: "소모품비", budgetItem: "소모품비", amount: "27440", description: importedPurpose }],
  };

  it("does not invent a purpose from imported labels alone", () => {
    expect(getExpensePurposeDraft(importedDraft)).toBe("");
  });

  it("includes a distinct item name and leaves the post-approval wording to post-approval resolutions", () => {
    const draft = {
      ...importedDraft,
      expenseKind: "GENERAL",
      expenseTiming: "ADVANCE",
      paymentFlowType: "사전결의",
      singleItems: [{ ...importedDraft.singleItems[0], itemName: "라벨 용지" }],
      accountAllocations: [{ ...importedDraft.accountAllocations[0], description: "문서 분류용 물품 구입" }],
    } satisfies Parameters<typeof getExpensePurposeDraft>[0];
    expect(getExpensePurposeDraft(draft)).toBe("문서 분류용 물품 구입\n품목 라벨 용지");
  });

  it("keeps the automatic post-approval note out of the suggested title", () => {
    const reason = getExpensePurposeDraft({
      ...importedDraft,
      singleItems: [{ ...importedDraft.singleItems[0], itemName: "카누(원두커피믹스)" }],
      accountAllocations: [{ ...importedDraft.accountAllocations[0], description: "카누 미니 원두커피믹스 150개 구입" }],
    });
    expect(reason).toBe("카누 미니 원두커피믹스 150개 구입\n이미 집행된 지출에 대한 사후결의임.");
    expect(getExpenseSubjectPresentation(expenseResolutionFixture({
      ...importedDraft, reason, subject: "2026-10-27 쿠팡 사후결의",
    }))).toEqual({ title: "2026-10-27 쿠팡 사후결의", suggestion: "카누 미니 원두커피믹스 150개 구입" });
  });
});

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

  it("preserves an existing title when the original expense date is missing", () => {
    expect(getResolutionSubject({
      expenseKind: "BANK_POST_APPROVAL",
      isPostApproval: undefined,
      operationExpenseDetail: "업무추진비",
      projectName: "사무국 운영관리",
      reason: "",
      resolutionType: "SINGLE",
      subject: "2026-10-31 축하화환 사후결의",
      vendorName: "축하화환",
    })).toBe("2026-10-31 축하화환 사후결의");
  });

  const importedBankExpense = {
    actualExpenseDate: "2026-10-28",
    expenseKind: "BANK_POST_APPROVAL" as const,
    subject: "2026-10-28 쿠팡 사후결의",
    vendorName: "쿠팡",
  };
  const importedPurpose = "2026-10-28 조합 운영계좌에서 지급된 쿠팡 거래를 개별 사후결의함.";

  it("keeps the stored subject until the writer applies a suggested purpose", () => {
    const row = expenseResolutionFixture({ ...importedBankExpense, reason: "복사지 구입" });
    expect(getResolutionSubject(row)).toBe(importedBankExpense.subject);
    expect(getExpenseSubjectPresentation(row)).toEqual({ title: importedBankExpense.subject, suggestion: "복사지 구입" });
  });

  it("uses a specific allocation memo when the purpose starts with imported boilerplate", () => {
    expect(getExpenseSubjectPresentation(expenseResolutionFixture({
      ...importedBankExpense,
      reason: `${importedPurpose} (롤화장지 지반조사 협조 지주 감사물품 구입)`,
      accountAllocations: [{
        id: "allocation", accountTitle: "업무추진비", amount: "57270", budgetItem: "업무추진비",
        description: "롤화장지 구입 (지반조사 협조 지주 감사물품 구입)",
      }],
    }))).toEqual({ title: importedBankExpense.subject, suggestion: "롤화장지 구입 (지반조사 협조 지주 감사물품 구입)" });
  });

  it("extracts the purpose added to an imported description", () => {
    expect(getExpenseSubjectPresentation(expenseResolutionFixture({
      ...importedBankExpense, reason: `${importedPurpose} (지주 감사물품 구입)`,
    }))).toEqual({ title: importedBankExpense.subject, suggestion: "지주 감사물품 구입" });
  });

  it("marks an imported title with no specific expense description for review", () => {
    expect(getExpenseSubjectPresentation(expenseResolutionFixture({
      ...importedBankExpense, reason: importedPurpose, operationExpenseDetail: "소모품비",
    }))).toEqual({ title: importedBankExpense.subject, needsDetail: true });
  });

  it("preserves manually written and batch titles", () => {
    expect(getResolutionSubject(expenseResolutionFixture({
      ...importedBankExpense, subject: "사무국 복사지 구입", reason: "회의 자료 인쇄",
    }))).toBe("사무국 복사지 구입");
    expect(getResolutionSubject(expenseResolutionFixture({
      ...importedBankExpense, resolutionType: "BATCH", reason: "회의 자료 인쇄",
    }))).toBe("2026-10-28 쿠팡 사후결의");
  });

  it("keeps the saved heading on a completed approval", () => {
    expect(getResolutionSubject(expenseResolutionFixture({
      ...importedBankExpense, approvalStatus: "승인완료", reason: "복사지 구입",
    }))).toBe(importedBankExpense.subject);
  });

  it("preserves a regular resolution title that happens to contain the same wording", () => {
    expect(getResolutionSubject({
      expenseKind: "GENERAL",
      isPostApproval: false,
      operationExpenseDetail: "회의비",
      projectName: "사무국 운영관리",
      reason: "",
      resolutionType: "SINGLE",
      subject: "사후결의 운영기준 검토",
      vendorName: "",
    })).toBe("사후결의 운영기준 검토");
  });
});
