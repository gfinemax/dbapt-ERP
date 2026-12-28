// Local User Timing entries only. Never include amounts, query text or IDs.
type Task = "withdrawals" | "edit" | "drafts";
const starts = new Map<Task, number>();

export function startFinanceTask(task: Task) {
  starts.set(task, performance.now());
}

export function finishFinanceTask(task: Task, failed = false) {
  const start = starts.get(task);
  starts.delete(task);
  if (start !== undefined && !failed) performance.measure?.("erp:" + task, { start });
}
