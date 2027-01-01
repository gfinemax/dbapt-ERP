import type { ManagedExpenseResolution } from "./expense-resolution-types";

type Result = Pick<ManagedExpenseResolution, "approvalStatus" | "paymentStatus" | "voucherStatus" | "workflowTransactionId">;

export function voucherOutcome(row: Result) {
  if (row.approvalStatus !== "승인완료") return "";
  if (row.voucherStatus === "전표확정") return "전표 자동확정 완료";
  if (row.workflowTransactionId) return "통합 전표관리";
  if (row.paymentStatus !== "지급완료") return "지급 완료 후 전표 검증";
  return "회계 확인 필요";
}

export function approvalOutcome(rows: Result[]) {
  const summary = new Map<string, number>();
  for (const row of rows) {
    const outcome = voucherOutcome(row);
    if (outcome) summary.set(outcome, (summary.get(outcome) ?? 0) + 1);
  }
  const multiple = rows.length > 1;
  return [multiple ? `${rows.length}건을 승인했어.` : "승인 완료",
    ...Array.from(summary, ([label, count]) => multiple ? `${label} ${count}건` : label)].join(" · ");
}
