import { expect, it } from "vitest";
import { buildCorrectionPreview, groupCorrectionChoices, preserveReviewedAccountId } from "./expense-resolution-correction";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

it("keeps existing evidence explanations unless the reviewer explicitly revises them", () => {
  const row = expenseResolutionFixture({ subject: "식대", missingEvidenceReason: "영수증 분실" });
  const form = new FormData();
  form.set("subject", "식대");
  form.set("correctionReason", "증빙 확인");
  form.set("memo", "확인 완료");
  const preview = (review = true) => buildCorrectionPreview(row, review, undefined, form);
  expect(preview().input?.patch).toEqual({ memo: "확인 완료" });
  form.set("missingEvidenceReason", "  ");
  expect(preview().error).toContain("비울 수 없습니다");
  form.set("missingEvidenceReason", "이체확인증 대체");
  expect(preview().changes).toContainEqual({ label: "영수증 미첨부 사유", before: "영수증 분실", after: "이체확인증 대체" });
  expect(preview(false).input?.patch).toEqual({ memo: "확인 완료" });
});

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
