import type { ManagedExpenseResolution } from "./expense-resolution-types";

export const reviewCategories = ["정상 거래", "주의 필요", "소명 필요"] as const;
export type ReviewCategory = typeof reviewCategories[number];
export type PaymentReview = { category: ReviewCategory; reason: string | null; paid: boolean };
export type ReviewChecks = Record<string, PaymentReview>;
export const reviewRequests = ["보완 요청", "정정 요청", "부적정 검토"] as const;

export function isPaidReview(row: Pick<ManagedExpenseResolution, "expenseKind" | "expenseTiming" | "expenseBurdenType">) {
  return row.expenseKind === "BANK_POST_APPROVAL" || (row.expenseTiming === "REIMBURSEMENT"
    && (row.expenseBurdenType === "CORPORATE_CARD" || row.expenseBurdenType === "ORGANIZATION_PAID"));
}

export function reviewFor(checks: ReviewChecks, id: string): PaymentReview {
  return checks[id] ?? { category: "주의 필요", reason: "원본 검증 필요", paid: false };
}

export function reviewGroups<T extends { id: string; totalPaymentAmount: number }>(rows: T[], checks: ReviewChecks) {
  return reviewCategories.map(category => {
    const items = rows.filter(row => reviewFor(checks, row.id).category === category);
    return { category, items, total: items.reduce((sum, row) => sum + row.totalPaymentAmount, 0) };
  });
}
