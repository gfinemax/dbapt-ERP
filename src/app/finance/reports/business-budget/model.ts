import { standardProject } from "@/features/finance/expense-project";
import type { IncidentalFunding } from "@/features/finance/bank-draft-submission";

export const meetings = ["2026년 정기총회", "2026년 임시총회"];
export const tabs = {
  overview: "집행현황",
  projects: "프로젝트별 관리",
  expenses: "지출 상세내역",
  original: "예산 원본",
  history: "배정·조정 이력",
};
export type Tab = keyof typeof tabs;
export type Entry = {
  id: string | null;
  number: string | null;
  project: string;
  date: string | null;
  account: string;
  subject: string | null;
  vendor: string | null;
  approval: string;
  amount: number;
  gross: number;
  source: "INCIDENTAL" | "REVIEW" | "CANDIDATE";
  state: "APPROVED" | "PENDING" | "DRAFT";
  evidence: boolean;
  paid: boolean;
  returned: number;
  issue: string | null;
  version: number | null;
  updatedAt: string | null;
  suggestion: string | null;
};
export type Change = {
  at: string;
  kind: "CLASSIFY" | "EXTERNAL" | "TARGET" | "ADJUSTMENT";
  label: string;
  revision: number | null;
  amount: number | null;
  by: string | null;
  note: string | null;
};
export type Report = {
  asOf: string;
  documents: Entry[];
  history: Change[];
  summary: IncidentalFunding & { revision: number; projectPending: number; projectApproved: number };
};
export type Expected = { id: string; version: number; updatedAt: string; amount: number };
export const won = (value: number) => value.toLocaleString("ko-KR") + "원";
export const stamp = (date: string) =>
  new Date(date).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const nameOf = (name: string) => standardProject(name, "2026") || name.trim();
export const counted = (row: Entry) => (row.source === "INCIDENTAL" && row.state !== "DRAFT" ? row.amount : 0);
export const payment = (row: Entry) =>
  row.issue ||
  (row.paid ? (row.returned ? (row.amount ? "일부 환수" : "전액 환수") : "출금 확인") : "출금 미확인");
export function totals(rows: Entry[]) {
  const amount = (test: (row: Entry) => boolean) => rows.reduce((sum, r) => sum + (test(r) ? r.amount : 0), 0);
  const approved = amount((r) => r.source === "INCIDENTAL" && r.state === "APPROVED");
  const pending = amount((r) => r.source === "INCIDENTAL" && r.state === "PENDING");
  return {
    approved,
    pending,
    total: approved + pending,
    paid: amount((r) => r.paid),
    unpaidDrafts: amount((r) => r.state === "DRAFT" && r.source === "INCIDENTAL"),
    missing: rows.filter((r) => !r.evidence).length,
    returned: rows.reduce((n, r) => n + r.returned, 0),
  };
}
export function projects(report: Report) {
  const current = new Map<string, Change>();
  for (const change of report.history) {
    if (change.kind === "TARGET" && (current.get(change.label)?.revision ?? 0) < (change.revision ?? 0))
      current.set(change.label, change);
  }
  const grouped = new Map<string, Entry[]>();
  for (const name of meetings) grouped.set(name, []);
  for (const entry of report.documents) {
    if (entry.source !== "INCIDENTAL") continue;
    const key = nameOf(entry.project);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(entry);
  }
  for (const [name, c] of current) if (c.amount != null && !grouped.has(name)) grouped.set(name, []);
  return Array.from(grouped, ([name, rows]) => {
    const target = current.get(name)?.amount ?? null;
    const sum = totals(rows);
    return {
      name,
      rows,
      ...sum,
      target,
      revision: current.get(name)?.revision ?? 0,
      balance: target == null ? null : target - sum.total,
    };
  });
}
export type Project = ReturnType<typeof projects>[number];
export function accounts(rows: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const r of rows) {
    if (!groups.has(r.account)) groups.set(r.account, []);
    groups.get(r.account)!.push(r);
  }
  return Array.from(groups, ([name, items]) => ({ name, count: items.length, ...totals(items) })).sort(
    (a, b) => b.total - a.total,
  );
}

export function matchesSummary(report: Report | null): report is Report {
  if (!report || !Array.isArray(report.documents) || !Array.isArray(report.history) || !report.summary)
    return false;
  const s = report.summary;
  if (
    s.ceiling !== 1_000_000_000 ||
    ![s.pending, s.approved, s.revision, s.external ?? 0, s.projectApproved, s.projectPending].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    (s.revision === 0 ? s.external !== null : s.external == null)
  )
    return false;
  if (
    report.documents.some(
      (r) =>
        !Number.isSafeInteger(r.amount) ||
        r.amount < 0 ||
        !["INCIDENTAL", "CANDIDATE", "REVIEW"].includes(r.source) ||
        !["APPROVED", "PENDING", "DRAFT"].includes(r.state),
    )
  )
    return false;
  if (s.reviewCount != null && s.reviewCount !== report.documents.filter((r) => r.source === "REVIEW").length)
    return false;
  const sum = totals(report.documents);
  const ids = report.documents.flatMap((r) => (r.id ? [r.id] : []));
  return (
    new Set(ids).size === ids.length &&
    sum.pending === s.projectPending &&
    sum.approved === s.projectApproved &&
    s.pending >= sum.pending &&
    s.approved >= sum.approved
  );
}
