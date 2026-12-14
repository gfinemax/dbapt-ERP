import type { CollectionAssessment } from "@/features/finance/collection-ledger-repository";
import type { ApprovalBudgetSummary } from "@/features/approval/approval-repository";

export type Rate = { percent: number; total: number; used: number; note?: string }
  | { percent: null; reason: string };
export type Rates = Record<"collection" | "budget" | "land", Rate | Promise<Rate>>;
export const unavailable: Rate = { percent: null, reason: "조회 실패" };
export const restricted: Rate = { percent: null, reason: "조회 권한 없음" };
export const disconnected: Rate = { percent: null, reason: "미연동" };

function ratio(used: number, total: number, empty: string, note?: string): Rate {
  if (![used, total].every(value => Number.isFinite(value) && value >= 0)) return unavailable;
  if (!total) return { percent: null, reason: empty };
  return { used, total, percent: Math.round(used / total * 1000) / 10, note };
}

type Assessment = Pick<CollectionAssessment, "status" | "due_date" | "assessed_amount" | "satisfied_amount">;
export function collectionRate(rows: Assessment[], today: string, memberOnly = 0): Rate {
  let paid = 0, total = 0, undated = 0;
  for (const row of rows) {
    if (row.status !== "ACTIVE") continue;
    if (!row.due_date) { undated++; continue; }
    if (row.due_date > today) continue;
    const amount = Number(row.assessed_amount);
    const satisfied = Number(row.satisfied_amount);
    if (row.assessed_amount == null || row.satisfied_amount == null ||
        ![amount, satisfied].every(v => Number.isSafeInteger(v) && v >= 0)) return unavailable;
    total += amount;
    // Overpayment on one assessment must not offset arrears on another.
    paid += Math.min(amount, satisfied);
  }
  const notes = [];
  if (undated) notes.push("납기 미지정 " + undated + "건 제외");
  if (memberOnly) notes.push("조합원 단위 인정 " + memberOnly + "건 제외");
  return ratio(paid, total, undated ? "납기일 확인 필요" : "납기 도래분 없음", notes.join(" · "));
}

export function budgetRate(summary: ApprovalBudgetSummary | null): Rate {
  if (!summary) return unavailable;
  return ratio(summary.executed, summary.approved, "편성예산 없음",
    summary.unresolvedCount ? "귀속 미확인 " + summary.unresolvedCount + "건 제외" : undefined);
}

export function landRate(data: { securedAreaM2: number; totalAreaM2: number }): Rate {
  if (data.securedAreaM2 > data.totalAreaM2) return unavailable;
  return ratio(data.securedAreaM2, data.totalAreaM2, "대상 면적 없음");
}

export function formatMeasure(value: number, area: boolean) {
  return value.toLocaleString("ko-KR", { maximumFractionDigits: area ? 2 : 0 }) + (area ? "㎡" : "원");
}
