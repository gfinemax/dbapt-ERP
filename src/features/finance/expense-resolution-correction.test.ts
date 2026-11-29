import { expect, it } from "vitest";
import { preserveReviewedAccountId } from "./expense-resolution-correction";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

it("keeps a reviewed ledger account across text edits and clears it if classification changes", () => {
  const allocation = { id: "allocation", accountTitle: "소모품비", budgetItem: "운영비", amount: "100", description: "" };
  const existing = expenseResolutionFixture({ budgetId: "operating-budget", budgetMonth: "2026-10-01", expenseDetailId: "supplies",
    correctedAccountSubjectId: "supplies-account", representativeAccountTitle: "소모품비", accountAllocations: [allocation] });
  expect(preserveReviewedAccountId(existing, { ...existing, subject: "사무용품 구입" })).toBe("supplies-account");
  expect(preserveReviewedAccountId(existing, { ...existing, budgetMonth: "2026-11-01" })).toBeUndefined();
  expect(preserveReviewedAccountId(existing, { ...existing, accountAllocations: [{ ...allocation, accountTitle: "인쇄비" }] })).toBeUndefined();
  expect(preserveReviewedAccountId(undefined, existing)).toBeUndefined();
});
