import type { Notice, NoticeCommand, Settlement } from "./settlement";
import type { BonusRound } from "./bonus";

export const sections = {
  summary: "인건비 현황", employees: "사원 관리", "payroll-entry": "급여 계산",
  bonus: "상여금 관리", "payroll-ledger": "급여대장", settlement: "4대보험 정산", matching: "출금 대조",
};
export type HrPayrollSection = keyof typeof sections;
export const kinds = { salary: "급여", bonus: "상여금", insurance: "보험료", reserve: "퇴직예치금", severance: "퇴직금 지급" };
export type Kind = keyof typeof kinds;
export const budgets = {
  "LABOR-CHAIR": "조합장", "LABOR-EXEC": "사무장", "LABOR-STAFF": "사무직원",
  "LABOR-BONUS": "상여금", "LABOR-STATUTORY": "보험료", "LABOR-RETIREMENT": "퇴직예치금",
};
export type Code = keyof typeof budgets;
export type Person = {
  id: string; name: string; title: string; active: boolean; aliases: string; self: boolean;
  insuredFrom?: string | null; joined?: string | null;
  feePeriod?: { start: string; end: string; gross: number } | null;
};
export type Rate = { person: string; effective: string; code: Code; gross: number; basis: string };
export type Entry = {
  notice_id?: string | null;
  id: string; person: string; period: string; kind: Kind; installment: number; budget_code: Code;
  gross: number; tax: number; insurance: number; other: number; prior_ref: string; note: string;
};
export type Part = { entry: string; amount: number };
type Doc = { id: string; no: string; updated: string; subject: string; author: boolean; status: string;
  voucher: string | null; budget: string | null; account: string | null; amount: number; direct: boolean };
export type Source = {
  settlement?: Settlement | null;
  id: string; date: string; description: string | null; recipient: string | null; stamp: string; valid: boolean;
  amount: number; account: string | null; documents: Doc[];
  links: (Part & { checked: boolean; mine: boolean; changed: boolean })[];
};
export type Snapshot = {
  notices?: Notice[];
  revision: number; people: Person[]; rates: Rate[]; entries: Entry[]; bank: Source[];
  budgets: { id: string; code: Code; amount: number; used: number; status: string }[];
  proposal: { status: "PENDING" | "APPROVED" | "REJECTED"; lines: Record<Code, number> } | null;
  history: { revision: number; created_at: string; display_name: string; action: string; target: string }[];
};
export type Command =
  | NoticeCommand
  | BonusRound
  | { op: "month"; month: string; rows: {person:string; gross:number; tax:number; insurance:number; other:number}[] }
  | { op: "person"; name: string; title: string; id?: string; active: boolean; aliases: string }
  | { op: "rate"; person: string; month: string; code: string; gross: number; basis: string }
  | { op: "entry"; person: string; month: string; kind: Kind; gross: number; tax: number; insurance: number;
      other: number; prior: string; note: string; installment: number }
  | { op: "remove"; id: string }
  | { op: "match"; id: string; stamp: string; parts: Part[] }
  | { op: "unmatch" | "review" | "draft"; id: string; stamp: string };
export type Result = { ok: boolean; message: string; resolutionId?: string; refresh?: boolean };
export const won = (n: number) => n.toLocaleString("ko-KR") + "원";
export const amount = <T,>(rows: T[], value: (row: T) => number) => rows.reduce((sum, r) => sum + value(r), 0);
export const net = (e: Pick<Entry,"gross"|"tax"|"insurance"|"other">) => e.gross - e.tax - e.insurance - e.other;

export function rateAt(rates: Rate[], person: string, month: string) {
  return rates.filter(r => r.person === person && r.effective.slice(0,7) <= month)
    .sort((a,b) => b.effective.localeCompare(a.effective))[0];
}

export function ledger(data: Snapshot) {
  const payments = new Map<string, { source: Source; value: number }[]>();
  for (const source of data.bank) for (const part of source.links) {
    const list = payments.get(part.entry) ?? [];
    list.push({ source, value: part.amount });
    payments.set(part.entry, list);
  }
  return data.entries.map(e => {
    const paidBy = payments.get(e.id) ?? [];
    const conflict = paidBy.some(p => !p.source.valid || p.source.links.some(l => l.changed));
    const paid = amount(paidBy.filter(p => p.source.valid && !p.source.links.some(l => l.changed)), p => p.value);
    const remaining = net(e) - paid;
    const name = data.people.find(p => p.id === e.person)?.name ?? "미확인";
    const label = kinds[e.kind] + (e.kind === "bonus" ? " " + e.installment + "회" : "");
    return { ...e, name, label, paidBy, paid, remaining, conflict,
      status: conflict ? "원본 확인" : remaining === 0 ? "지급완료" : paid ? "일부 지급" : "미지급" };
  });
}
export type Line = ReturnType<typeof ledger>[number];

const compact = (v: string) => v.replace(/\s+/g, "");
export function classify(source: Source, people: Person[]) {
  const text = compact([source.description, source.recipient, source.account, ...source.documents.flatMap(d=>[d.subject,d.account])].join(" "));
  const loan = /차[입용]|대여금|원금상환/.test(text);
  const overdue = /미지급|체불|밀린/.test(text);
  const kind: Kind = /퇴직/.test(text) ? (/예치|적립/.test(text) ? "reserve" : "severance")
    : /4대보험|사회보험|통합징수|건강보험|국민연금|산재보험|고용보험/.test(text) ? "insurance"
    : /상여|보너스/.test(text) ? "bonus" : "salary";
  const matches = people.filter(p => [p.name, ...p.aliases.split(",")].some(a => compact(a).length >= 2 && text.includes(compact(a))));
  const person = matches.length === 1 ? matches[0] : undefined;
  const reason = loan ? "차입금 상환 · 급여 제외" : overdue ? "미지급급여 · 기존 반영 확인"
    : !person ? (matches.length ? "수취인 중복" : "수취인 확인") : person.name + " · " + kinds[kind];
  return { person, kind, loan, overdue, reason };
}

// An amount alone cannot establish a payee. Even an exact proposal requires an explicit save.
export function suggest(source: Source, people: Person[], lines: Line[]) {
  const { person, loan, overdue, kind } = classify(source, people);
  if (loan || !person || source.links.length || !source.valid) return [];
  const open = lines.filter(e => e.person === person.id && e.kind === kind && !e.conflict && e.remaining > 0
    && e.period.slice(0,7) <= source.date.slice(0,7));
  if (overdue) return allocate(open.filter(e => e.period.slice(0,7) < source.date.slice(0,7)), source.amount);
  const month = /(?:^|[^0-9])(0?[1-9]|1[0-2])월/.exec(source.description ?? "");
  const period = month ? source.date.slice(0,5) + month[1].padStart(2,"0") : source.date.slice(0,7);
  const candidates = open.filter(e => e.period.slice(0,7) === period && e.remaining >= source.amount && !e.prior_ref);
  return candidates.length === 1 ? [{ entry: candidates[0].id, amount: source.amount }] : [];
}

export function allocate(lines: Line[], value: number) {
  const parts: Part[] = [];
  for (const line of lines.slice().sort((a,b) => a.period.localeCompare(b.period))) {
    if (!value) break;
    if (line.conflict || line.remaining <= 0) continue;
    const applied = Math.min(line.remaining, value);
    parts.push({ entry: line.id, amount: applied });
    value -= applied;
  }
  return value ? [] : parts;
}

export function draftCheck(data: Snapshot, source: Source) {
  const doc = source.documents[0];
  if (source.documents.length > 1 || (doc && (!doc.direct || doc.amount !== source.amount))) return "복수 출금·결의서 확인";
  if (doc && (doc.status !== "작성중" || doc.voucher || doc.budget)) return "기존 결의서에서 처리";
  if (doc && !doc.author) return "원작성자만 반영 가능";
  if (classify(source, data.people).loan) return "차입금 상환 제외";
  if (!source.valid || source.links.some(l => l.changed)) return "통장 원본 변경";
  const s = source.settlement;
  if (s) {
    if (!s.checked || !source.links.length || source.links.some(link=>!link.checked)) return "독립 검토 대기";
    const entries = source.links.map(l=>data.entries.find(e=>e.id===l.entry));
    if (entries.some(e=>!e || e.notice_id!==s.notice || e.kind!==s.kind || e.prior_ref)) return "급여 고지 내역 확인";
    if (s.cash!==source.amount || amount(source.links,l=>l.amount)!==(s.kind==="insurance"?s.expense:s.cash)
      || (s.kind==="salary" && (source.links.length!==1 || s.expense!==s.cash+s.personal+s.tax+s.other))
      || (s.kind==="insurance" && s.expense+s.personal!==s.cash)) return "정산 금액 확인";
    const approved=data.budgets.filter(b=>b.code===entries[0]?.budget_code && b.status==="CONFIRMED");
    return approved.length===1 ? "" : "공식 예산 연결 기준 확인";
  }
  if (source.links.length !== 1) return "여러 귀속월 배분은 개별 검토";
  if (source.links[0].amount !== source.amount) return "출금 합계 확인";
  const entry = data.entries.find(e => e.id === source.links[0].entry);
  if (!entry || entry.prior_ref) return "기반영 급여 · 추가 예산 차감 제외";
  if (entry.kind==="bonus" && net(entry)!==entry.gross) return "상여금 세전액·공제액 분개 확인";
  if (entry.notice_id || (entry.kind==="salary" && net(entry)!==entry.gross)) return "4대보험 정산에서 공제액 확인";
  if (entry.period.slice(0,7) !== source.date.slice(0,7)) return "귀속월과 출금월이 달라 검토 필요";
  const budget = data.budgets.filter(b => b.code === entry.budget_code);
  if (budget.length !== 1 || budget[0].status !== "CONFIRMED") return "공식 예산 연결 기준 확인";
  if (entry.kind === "severance") return "퇴직급여 정산 검토";
  if (!source.links[0].checked) return "독립 검토 대기";
  return "";
}

export function workbook(lines: Line[], year: number) {
  return [{
    sheet: year + "년 급여대장",
    columns: [14,14,18,14,16,14,15,14,15,15,15,14,20].map(width => ({ width })),
    data: [
      ["귀속월","성명","항목","세목","총액","세금","본인 보험료","기타공제","실지급예정","출금액","미지급","상태","기존 반영 근거"],
      ...lines.map(e => [e.period.slice(0,7),e.name,e.label,budgets[e.budget_code],e.gross,e.tax,e.insurance,e.other,net(e),e.paid,e.remaining,e.status,e.prior_ref]),
      ["합계","","","",amount(lines,e=>e.gross),amount(lines,e=>e.tax),amount(lines,e=>e.insurance),amount(lines,e=>e.other),
        amount(lines,net),amount(lines,e=>e.paid),amount(lines,e=>e.remaining)],
    ],
  }, {
    sheet: "지급 내역", columns: [14,16,16,16,16,22,16,16].map(width => ({ width })),
    data: [
      ["귀속월","성명","항목","출금일","배분금액","결의서","결재상태","전표상태"],
      ...lines.flatMap(e => e.paidBy.map(({source:s,value}) => [e.period.slice(0,7),e.name,e.label,s.date,value,
        s.documents.map(d=>d.no).join(", "),s.documents.map(d=>d.status).join(", "),s.documents.map(d=>d.voucher).join(", ")])),
    ],
  }];
}
