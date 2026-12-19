export type ChartLine = {
  pos: number; code: string; section: string; account: string; detail: string;
  budget: string; budgetId: string; amount: number;
};
export type Decision = {
  status: "PENDING" | "APPROVED" | "REJECTED" | null;
  activated_at: string | null; minutes_url: string | null; decision_no: string | null;
};
export type Overview = { chart: ChartLine[]; total: number; mismatch: boolean; meetingReached: boolean; decision: Decision };
export type Resolution = {
  id: string; number: string; status: string; subject: string; amount: number; account: string | null;
  budget: string | null; budgetId: string | null; code: string | null; suggestion: number | null;
  batch: boolean; blocked: string | null; vouchers: number; banks: number; stamp: string; debits: string | null;
  withdrawals: { amount: number; account: string | null; voucher: string | null; status: string | null; debit: string | null }[];
  split?: { id: string; amount: number; budgetItem: string; budgetId: string }[] | null;
};
export type Change = Pick<Resolution, "id" | "stamp"> & { pos: number; budgetId: string | null };
export type Command =
  | { action: "PREPARE" }
  | { action: "APPROVE" | "REJECT"; reference: string; minutes: string; confirmed: boolean }
  | { action: "ACTIVATE"; confirmed: boolean }
  | { action: "TRANSFER"; changes: Change[]; reason: string; confirmed: boolean };

export function groupChart(lines: ChartLine[]) {
  const groups = new Map<number, ChartLine & { sources: string[] }>();
  for (const line of lines) {
    const group = groups.get(line.pos) ?? { ...line, amount: 0, sources: [] };
    group.amount += line.amount;
    group.sources.push(line.budget ?? line.code);
    groups.set(line.pos, group);
  }
  return Array.from(groups.values());
}

export function suggestedLine(row: Resolution, lines: ChartLine[]) {
  if (row.blocked || !row.suggestion || !row.budgetId) return;
  const match = lines.find(l => l.budgetId === row.budgetId && l.pos === row.suggestion);
  if (!match) return;
  const names = [row.account, ...row.withdrawals.map(t => t.account), ...(row.debits?.split(", ") ?? [])].filter(x => x && x !== "미연결");
  if (names.some(name => name !== match.account && !name?.startsWith(match.account + "("))) return;
  return match;
}
export const lineKey = (line: ChartLine) => line.budgetId + "/" + line.pos;
export const money = (n: number) => n.toLocaleString("ko-KR") + "원";
