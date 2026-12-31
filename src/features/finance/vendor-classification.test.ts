import { expect, it } from "vitest";
import { suggestVendor, vendorForEntry, type VendorContext } from "./vendor-classification";
import { resolveWithdrawalDraftClassification } from "./expense-withdrawal-draft";

const vendor = "옛골식당";
const meal = { detailId: "meal", accountTitle: "복리후생비", budgetId: "welfare", budgetItem: "복리후생비", name: "복리후생비", code: "OP26-7" };
const other = { detailId: "other", accountTitle: "회의비", budgetId: "meeting", budgetItem: "회의비", name: "이사회", code: "OP26-9" };
const context: VendorContext = { year: 2026, choices: [meal, other], history: [{ vendor: " 옛골식당 ", kind: "draft", accountTitle: meal.accountTitle }] };
const options = { vendorContext: context, expenseDetails: [meal, other].map(d => ({ ...d, id: d.detailId, status: "CONFIRMED" as const, groupName: "", quickExpenseEligible: false })) };
const bank = { id: "bank", resolutionStatus: "UNLINKED", counterparty: vendor, description: vendor, withdrawalAmount: 165000, transactedAt: "2026-12-22" };

it("matches legacy restaurant approvals and drafts to the official meal detail only", () => {
  const food = { ...meal, code: "WELFARE-MEAL", name: "식대·간식비" };
  const drink = { ...meal, code: "WELFARE-DRINK", name: "음료", detailId: "drink" };
  const accountTitle = "복리후생비(식대)";
  const catalog: VendorContext = { year: 2026, choices: [food, drink, other], history: [
    { vendor, kind: "confirmed", accountTitle, detailId: food.detailId },
    { vendor, kind: "draft", accountTitle },
  ] };
  expect(suggestVendor(catalog, vendor, vendor, accountTitle)).toMatchObject({ kind: "confirmed", choice: food });
  expect(suggestVendor(catalog, vendor, vendor).choice).toEqual(food);
  expect(suggestVendor({ ...catalog, history: [] }, vendor, vendor, accountTitle).choice).toEqual(food);
  expect(suggestVendor({ ...catalog, choices: [drink] }, vendor, vendor, accountTitle).choice).toBeUndefined();
  expect(suggestVendor(catalog, vendor, "이사회 식사", accountTitle).choice).toBeUndefined();
  catalog.history.push({ vendor, kind: "confirmed", accountTitle: "복리후생비", detailId: drink.detailId });
  expect(suggestVendor(catalog, vendor, vendor, accountTitle).choice).toBeUndefined();
});

it("suggests the official welfare allocation from account-only drafts and respects explicit withdrawal edits", () => {
  expect(vendorForEntry(options, vendor, "", "2026-12")).toMatchObject({ auto: false, choice: meal, kind: "draft" });
  expect(resolveWithdrawalDraftClassification(bank, { subject: vendor }, options)).toMatchObject({ accountTitle: meal.accountTitle, detail: { id: "meal" } });
  expect(resolveWithdrawalDraftClassification(bank, { subject: vendor, detailId: "other" }, options)).toMatchObject({ accountTitle: other.accountTitle });
  expect(resolveWithdrawalDraftClassification(bank, { subject: vendor, detailId: "", accountTitle: "" }, options).detail).toBeUndefined();
  expect(vendorForEntry(options, vendor, "", "2025-12")).toBeUndefined();
  expect(suggestVendor(context, vendor + " 별관", "").choice).toBeUndefined();
});

it("prefers a saved rule and a consistent approved history and blocks conflicting purposes", () => {
  const confirmed: VendorContext = { ...context, history: [...context.history, { vendor, kind: "confirmed", detailId: other.detailId }] };
  expect(vendorForEntry({ ...options, vendorContext: confirmed }, vendor, "")).toMatchObject({ auto: true, choice: other });
  confirmed.history.push({ vendor, kind: "confirmed", detailId: meal.detailId });
  expect(suggestVendor(confirmed, vendor, "직원 식대").choice).toBeUndefined();
  confirmed.history.push({ vendor, kind: "rule", detailId: meal.detailId });
  expect(suggestVendor(confirmed, vendor, "")).toMatchObject({ choice: meal, kind: "rule" });
  expect(suggestVendor(confirmed, vendor, "이사회 식대").choice).toBeUndefined();
  expect(suggestVendor(confirmed, vendor, "", other.accountTitle).choice).toBeUndefined();
  expect(suggestVendor({ ...context, history: [] }, vendor, "직원 식대")).toMatchObject({ choice: meal, kind: "keyword" });
});
