import { describe, expect, it } from "vitest";
import { evaluateDirectExpensePolicy } from "./direct-expense-policy";
import { defaultExpenseComplianceSettings } from "./expense-compliance";

describe("direct expense governance", () => {
  it("allows routine expenses within the configured limit", () => {
    expect(evaluateDirectExpensePolicy({ amount: 300_000, budgetItem: "사무용품비", reason: "정기 사무용품", source: "DIRECT" }).decision).toBe("ALLOWED");
  });

  it("requires an approval document for contracts, out-of-budget expenses, and high amounts", () => {
    expect(evaluateDirectExpensePolicy({ amount: 100_000, budgetItem: "용역비", reason: "신규 계약 용역비", source: "DIRECT" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ amount: 100_000, budgetItem: "운영비", budgetOverReason: "예산 부족", source: "DIRECT" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ amount: 5_000_001, budgetItem: "운영비", source: "DIRECT" }).decision).toBe("REQUIRED");
  });

  it.each(["축하화환 사후결의", "근조화환 구입", "조화 구입"])("allows %s without treating the recipient's affiliation as a service purchase", (subject) => {
    const input = {
      subject,
      amount: 130_000,
      budgetItem: "업무추진비",
      source: "DIRECT" as const,
      reason: "토지용역사 김민수 이사 자녀 경조사에 화환 전달",
    };
    expect(evaluateDirectExpensePolicy(input).decision).toBe("ALLOWED");
    expect(evaluateDirectExpensePolicy({ ...input, relatedContract: "조경 관리" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ ...input, memo: "용역비 지급 포함" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ ...input, budgetOverReason: "예산 부족" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy(input, { ...defaultExpenseComplianceSettings, directExpenseRequiredKeywords: ["용역사"] }).decision).toBe("REQUIRED");
  });

  it("continues to require a draft for payments to a service provider", () => {
    expect(evaluateDirectExpensePolicy({ amount: 100_000, budgetItem: "운영비", subject: "토지용역사 정산", source: "DIRECT" }).decision).toBe("REQUIRED");
  });

  it("recognizes approval-linked and small-expense flows as already governed", () => {
    expect(evaluateDirectExpensePolicy({ amount: 30_000_000, source: "APPROVAL_LINKED" }).decision).toBe("ALLOWED");
    expect(evaluateDirectExpensePolicy({ amount: 200_000, source: "SMALL_EXPENSE" }).decision).toBe("ALLOWED");
  });

  it("waives only the amount threshold for bank post-approval with both review steps", () => {
    const input = {
      amount: 5_000_001,
      budgetItem: "운영비",
      expenseKind: "BANK_POST_APPROVAL",
      source: "DIRECT" as const,
      approvalLine: [{ approver: "장현제", role: "회계검토" }, { approver: "안동연", role: "최종결재" }],
    };
    expect(evaluateDirectExpensePolicy(input).decision).toBe("ALLOWED");
    expect(evaluateDirectExpensePolicy({ ...input, approvalLine: input.approvalLine.slice(1) }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ ...input, relatedContract: "기존 계약" }).decision).toBe("REQUIRED");
    expect(evaluateDirectExpensePolicy({ ...input, budgetOverReason: "예산 외" }).decision).toBe("REQUIRED");
  });

  it("recommends linking a draft for configured advisory work", () => {
    expect(evaluateDirectExpensePolicy({ amount: 300_000, budgetItem: "운영비", reason: "신규 거래처 등록비", source: "DIRECT" }).decision).toBe("RECOMMENDED");
  });

  it("limits quick expenses to explicitly configured budget items", () => {
    const settings = { ...defaultExpenseComplianceSettings, quickExpenseAllowedBudgetItems: ["일반운영비>소모품비"] };
    expect(evaluateDirectExpensePolicy({ amount: 14_000, budgetItem: "일반운영비>소모품비", quickExpense: true, source: "DIRECT" }, settings).decision).toBe("ALLOWED");
    expect(evaluateDirectExpensePolicy({ amount: 14_000, budgetItem: "사업비>용역비", quickExpense: true, source: "DIRECT" }, settings).decision).toBe("REQUIRED");
  });
});
