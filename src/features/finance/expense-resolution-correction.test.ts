import { expect, it } from "vitest";
import { groupCorrectionChoices, preserveReviewedAccountId } from "./expense-resolution-correction";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

it("groups by account and official budget, preserving distinct details and original selection indices", () => {
  const meal = { accountId: "welfare", accountName: "복리후생비", budgetId: "w", budgetName: "복리후생비",
    detailId: "meal", detailName: "식대·간식비" };
  const staff = { accountId: "pay", accountName: "급여", budgetId: "s", budgetName: "직원",
    detailId: "staff", detailName: "급여(직원)" };
  const groups = groupCorrectionChoices([meal, staff, meal, { ...meal, detailId: "health", detailName: "건강검진비" },
    { ...staff, budgetId: "c", budgetName: "조합장", detailId: "chair", detailName: "급여(조합장)" }]);
  expect(groups.size).toBe(2);
  expect(groups.get("welfare")?.budgets.get("w")?.details).toEqual(new Map([["meal", 0], ["health", 3]]));
  expect(groups.get("pay")?.budgets.size).toBe(2);
  expect(groups.get("pay")?.budgets.get("c")?.details.get("chair")).toBe(4);
});

it("keeps a reviewed ledger account across text edits and clears it if classification changes", () => {
  const allocation = { id: "allocation", accountTitle: "소모품비", budgetItem: "운영비", amount: "100", description: "" };
  const existing = expenseResolutionFixture({ budgetId: "operating-budget", budgetMonth: "2026-10-01", expenseDetailId: "supplies",
    correctedAccountSubjectId: "supplies-account", representativeAccountTitle: "소모품비", accountAllocations: [allocation] });
  expect(preserveReviewedAccountId(existing, { ...existing, subject: "사무용품 구입" })).toBe("supplies-account");
  expect(preserveReviewedAccountId(existing, { ...existing, budgetMonth: "2026-11-01" })).toBeUndefined();
  expect(preserveReviewedAccountId(existing, { ...existing, accountAllocations: [{ ...allocation, accountTitle: "인쇄비" }] })).toBeUndefined();
  expect(preserveReviewedAccountId(undefined, existing)).toBeUndefined();
});
