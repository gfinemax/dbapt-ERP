import type { ManagedExpenseResolution } from "./expense-resolution-types";

type Status = Pick<ManagedExpenseResolution, "approvalStatus" | "paymentStatus">;

// Inbox includes approved items awaiting payment scheduling. Partial payments
// remain actionable only in the payment workflow.
export function awaitingPayment(row: { approvalStatus: string; paymentStatus: string }) {
  return row.approvalStatus === "승인완료" && (row.paymentStatus === "지급전" || row.paymentStatus === "지급대기");
}

export function canProcessPayment(row: Status & Pick<ManagedExpenseResolution, "expenseKind">) {
  return row.expenseKind !== "BANK_POST_APPROVAL" && row.approvalStatus === "승인완료"
    && (row.paymentStatus === "지급대기" || row.paymentStatus === "부분지급");
}
