export const expenseApprovalChangedEvent = "erp-expense-approval-changed";

export function notifyExpenseApprovalChanged() {
  window.dispatchEvent(new Event(expenseApprovalChangedEvent));
}
