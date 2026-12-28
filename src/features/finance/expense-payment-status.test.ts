import { expect, it } from "vitest";
import { awaitingPayment, canProcessPayment } from "./expense-payment-status";

it.each([
  ["지급전", true, false],
  ["지급대기", true, true],
  ["부분지급", false, true],
  ["지급완료", false, false],
  ["보류", false, false],
] as const)("distinguishes inbox membership and disbursement for %s", (paymentStatus, inbox, payable) => {
  const row = { approvalStatus: "승인완료", paymentStatus } as const;
  expect(awaitingPayment(row)).toBe(inbox);
  expect(canProcessPayment(row)).toBe(payable);
  expect(canProcessPayment({ ...row, expenseKind: "BANK_POST_APPROVAL" })).toBe(false);
  const pending = { ...row, approvalStatus: "승인대기" } as const;
  expect(awaitingPayment(pending)).toBe(false);
  expect(canProcessPayment(pending)).toBe(false);
});
