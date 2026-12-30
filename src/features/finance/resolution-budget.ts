import { isIsoDay } from "@/features/approval/approval-effective-policy";

export type UsageDetail = {
  date: string;
  label: string;
  amount: number;
  people: string[];
  note: string;
  quantity: number;
};

export type LedgerLine = {
  kind: string;
  id: string;
  title: string;
  month?: string;
  spent?: string;
  number?: string;
  author?: string;
  vendor?: string;
  linked?: string;
  version?: string;
  usage?: UsageDetail[];
  amount: number;
  state: "USED" | "PENDING" | "RESERVED" | "DRAFT" | "UNLINKED";
};

export type Ledger = {
  year: number;
  name: string;
  limit: number;
  monthly: number;
  rows: LedgerLine[];
  pendingChange?: string;
  staff: string[];
  funding?: { ceiling: number; approved: number; pending: number; external?: number | null } | null;
};

export const won = (amount: number) => amount.toLocaleString("ko-KR") + "원";
export const stateNames = { USED: "집행 완료", RESERVED: "예약", PENDING: "결재 대기", DRAFT: "작성 중", UNLINKED: "귀속 미확정" };
export const total = (rows: { amount: number }[]) => rows.reduce((sum, line) => sum + line.amount, 0);

export function projectLedger(ledger: Pick<Ledger, "limit" | "rows">, amount: number, currentId?: string, linked?: string, candidates: string[] = []) {
  const rows = ledger.rows;
  const used = total(rows.filter(row => row.state === "USED"));
  const pending = total(rows.filter(row => row.state === "PENDING" || row.state === "RESERVED"));
  const available = ledger.limit - used - pending;
  const credits = new Map<string, number>();
  for (const row of rows) {
    if (row.state === "RESERVED" && row.linked) credits.set(row.linked, (credits.get(row.linked) ?? 0) + row.amount);
  }
  function consume(id: string | undefined, value: number) {
    const credit = id && credits.get(id);
    if (!id || !credit) return 0;
    const taken = Math.min(value, credit);
    credits.set(id, credit - taken);
    return taken;
  }
  const already = total(rows.filter(r => r.kind === "RESOLUTION" && r.id === currentId && ["USED", "PENDING"].includes(r.state)));
  const credit = already || consume(linked, amount);
  const after = available + credit - amount;
  const drafts = rows.filter(row => row.id !== currentId && (row.state === "DRAFT" || (row.state === "UNLINKED" && candidates.includes(row.id))));
  const additional = drafts.reduce((sum, d) => sum + d.amount - consume(d.linked, d.amount), 0);
  const projected = after - additional;
  const rate = ledger.limit > 0 ? (ledger.limit - projected) / ledger.limit * 100 : 0;
  return { used, pending, available, credit, after, drafts, additional, projected, rate,
    status: projected < 0 ? "부족" : rate >= 80 ? "주의" : "정상" };
}

export function usageError(details: UsageDetail[], amount: number, staff?: string[]) {
  if (!Array.isArray(details) || details.length > 200) return "한 결의서에 사용 내역을 200건까지 등록할 수 있습니다.";
  for (const d of details) {
    if (!d || typeof d.date !== "string" || !isIsoDay(d.date) || typeof d.label !== "string" || !d.label.trim()
      || d.label.length > 60 || typeof d.note !== "string" || d.note.length > 200
      || !Number.isSafeInteger(d.quantity) || d.quantity <= 0 || !Number.isSafeInteger(d.amount) || d.amount <= 0)
      return "사용일, 구분, 수량과 금액을 확인해 주세요.";
    if (!Array.isArray(d.people) || new Set(d.people).size !== d.people.length ||
      d.people.some(name => typeof name !== "string" || !name.trim() || (staff && !staff.includes(name))))
      return "직원 명단과 참여자 중복을 확인해 주세요.";
    if (["조식", "중식", "석식", "회의 식사", "식대"].includes(d.label) && !d.people.length)
      return "식사 참여자를 선택해 주세요.";
  }
  if (details.length && total(details) !== amount) return "사용 내역 합계와 결의금액이 일치해야 합니다.";
}

export function importUsage(rows: unknown[][], staff: string[]) {
  const items = rows.slice(1).filter(row => row.some(Boolean)).map(([date, label, amount, people, note, qty]) => ({
    date: date instanceof Date ? date.toISOString().slice(0, 10) : String(date ?? "").trim(),
    label: String(label ?? "").trim(), amount: Number(String(amount).replaceAll(",", "")),
    people: String(people ?? "").split(/[,;·]/).map(s => s.trim()).filter(Boolean),
    note: String(note ?? "").trim(), quantity: Number(qty ?? 1),
  }));
  const error = usageError(items, total(items), staff);
  if (error || !items.length) throw new Error(error || "가져올 행이 없습니다.");
  return items;
}

export function byParticipant(rows: LedgerLine[]) {
  const people = new Map<string, { name: string; count: number; amount: number }>();
  for (const row of rows) {
    for (const d of row.usage ?? []) {
      d.people.forEach((name, i) => {
        const p = people.get(name) ?? { name, count: 0, amount: 0 };
        p.count++;
        p.amount += Math.floor(d.amount / d.people.length) + Number(i < d.amount % d.people.length);
        people.set(name, p);
      });
    }
  }
  return [...people.values()].sort((a,b) => b.amount - a.amount);
}
