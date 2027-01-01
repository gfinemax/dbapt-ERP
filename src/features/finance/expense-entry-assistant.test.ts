import { describe, expect, it } from "vitest";
import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { applyPurpose, previousClassifications, purposeDetail, purposes, withOperatingDefaults } from "./expense-entry-assistant";
import { createBankTransactionDraftFormState } from "./expense-resolution-form";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";

const meal = { id: "meal", name: "복리후생비", code: "OP26-7", budgetId: "food", budgetItem: "복리후생비",
  groupName: "운영비", status: "CONFIRMED" as const, quickExpenseEligible: false, accountTitle: "복리후생비" };
const options: ExpenseResolutionFormOptions = { expenseDetails: [meal], bankTransactions: [], approvalDocuments: [],
  directExpenseSettings: defaultExpenseComplianceSettings, cardTransactions: [] };
const profile = { ...expenseResolutionFixture().budgetSnapshot, budgetPeriod: "2026-12", budgetId: "food", monthlyBudgetAmount: 32000 };
const budgets = { 복리후생비: profile };
const form = applyPurpose(createBankTransactionDraftFormState({
  id: "bank", resolutionStatus: "UNRESOLVED", description: "옛골식당", withdrawalAmount: 32000, transactedAt: "2026-12-29",
}, "지결-2026-0001", "오학동"), purposes[0], options.expenseDetails);

describe("operating expense assistance", () => {
  it("matches the approved 2026 detail and derives an editable office default at the exact limit", () => {
    expect(withOperatingDefaults(form, options, budgets)).toMatchObject({
      approvalSkipReason: "승인 예산 내 일상 지출", projectName: "2026년 일반운영", expenseDetailId: meal.id,
      accountAllocations: [expect.objectContaining({ accountTitle: "복리후생비", amount: "32000" })],
    });
    expect(form.projectName).toBe("");
    const manual = { ...form, projectName: "이사회 운영", approvalSkipReason: "정기·반복 지출" };
    expect(withOperatingDefaults(manual, options, budgets)).toEqual(manual);
  });

  it("does not infer a basis for an unapproved, over-budget, unrelated, or exceptional expense", () => {
    for (const change of [{ monthlyBudgetAmount: 31999 }, { budgetPeriod: "2025-12" }, { budgetId: "other" },
      { mappingStatus: "POLICY_REVIEW" as const }, { budgetId: undefined }]) {
      expect(withOperatingDefaults(form, options, { 복리후생비: { ...profile, ...change } })).toBe(form);
    }
    for (const change of [{ subject: "이사회 식대" }, { subject: "총회 식대" }, { relatedContract: "용역계약" },
      { approvalDocumentId: "approved" }, { budgetOverReason: "추가 지출" }, { resolutionType: "BATCH" as const },
      { expenseType: "총회비" as const }, { reason: "신규 계약" }]) {
      const original = { ...form, ...change };
      expect(withOperatingDefaults(original, options, budgets)).toBe(original);
    }
    expect(withOperatingDefaults(form, { ...options, directExpenseSettings: {
      ...options.directExpenseSettings, allowDirectExpense: false,
    } }, budgets)).toBe(form);
  });

  it("does not guess between conflicting official allocations or use a pending detail", () => {
    const pens = { ...meal, code: "OP26-14", budgetItem: "일반운영비>사무용품비" };
    const toner = { ...pens, budgetItem: "일반운영비>소모품비" };
    expect(purposeDetail("GENERAL-SUPPLIES", [pens, toner])).toEqual(pens);
    expect(purposeDetail("GENERAL-CONSUMABLE", [pens, toner])).toEqual(toner);
    expect(purposeDetail("GENERAL-CONSUMABLE", [toner, toner])).toBeUndefined();
    expect(purposeDetail("WELFARE-MEAL", [{ ...meal, status: "POLICY_REVIEW" }])).toBeUndefined();
  });

  it("limits history to distinct active classifications for the exact merchant", () => {
    const row = { vendor: " 옛골식당 ", detailId: "meal", projectName: "이사회 운영" };
    expect(previousClassifications("옛골식당", { ...options, recentWithdrawalClassifications: [
      row, row, { ...row, vendor: "옛골식당2" }, { ...row, detailId: "removed" }, { ...row, projectName: "사무국 운영관리" },
    ] }).map(v => v.projectName)).toEqual(["이사회 운영", "사무국 운영관리"]);
  });
});
