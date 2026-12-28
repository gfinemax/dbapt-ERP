import { awaitingPayment } from "./expense-payment-status";

export type InboxDateSort = {
  direction: "asc" | "desc";
  key: "createdAt" | "actualExpenseDate";
};

export const defaultInboxSort: InboxDateSort = { key: "actualExpenseDate", direction: "asc" };

export function compareInboxDates(sort: InboxDateSort) {
  type Dates = Pick<InboxIndexRow, InboxDateSort["key"]>;
  return (a: Dates, b: Dates) => {
    const left = a[sort.key], right = b[sort.key];
    if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
    return sort.direction === "asc" ? left.localeCompare(right) : right.localeCompare(left);
  };
}

export type InboxQuery = { view?: string; period?: string; filter?: string; q?: string; sort?: string; page?: string; id?: string };
export const inboxFilters = ["전체", "내 결재대기", "결재완료", "반려", "지급대기"];

export type InboxIndexRow = {
  id: string;
  approvalStatus: string;
  paymentStatus: string;
  resolutionNo: string;
  subject?: string;
  author: string;
  representativeVendorName?: string;
  currentApprover?: string;
  createdAt?: string;
  actualExpenseDate?: string;
};

export function inboxPage(index: InboxIndexRow[], pending: { id: string; totalPaymentAmount: number }[], query: InboxQuery) {
  const filter = inboxFilters.find(label => label === query.filter) ?? "내 결재대기";
  const search = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";
  const [key, direction] = String(query.sort).split(".");
  const sort: InboxDateSort = (key === "createdAt" || key === "actualExpenseDate") &&
    (direction === "asc" || direction === "desc") ? { key, direction } : defaultInboxSort;
  const mine = new Set(pending.map(row => row.id));
  const view = query.view === "monthly" ? "monthly" : "list";
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.period ?? "") ? query.period! : "";
  const months = new Set<string>();
  const matches = index.filter(row => {
    if (filter === "내 결재대기" && !mine.has(row.id)) return false;
    if (filter === "결재완료" && row.approvalStatus !== "승인완료") return false;
    if (filter === "반려" && row.approvalStatus !== "반려") return false;
    if (filter === "지급대기" && !awaitingPayment(row)) return false;
    const month = row.actualExpenseDate?.slice(0, 7);
    if (month) months.add(month);
    if (period && month !== period) return false;
    return !search || [row.resolutionNo, row.subject, row.author, row.representativeVendorName, row.currentApprover]
      .join(" ").toLowerCase().includes(search);
  });
  const compare = compareInboxDates(sort);
  matches.sort((a, b) => {
    if (view === "monthly" && sort.key === "createdAt") {
      const month = (a.actualExpenseDate?.slice(0, 7) || "9999-99").localeCompare(b.actualExpenseDate?.slice(0, 7) || "9999-99");
      if (month) return month;
    }
    return compare(a, b);
  });
  const amounts = new Map(pending.map(row => [row.id, row.totalPaymentAmount]));
  const groups: Record<string, { amount: number; count: number }> = {};
  let amount = 0;
  for (const row of matches) {
    const key = row.actualExpenseDate?.slice(0, 7) || "미입력";
    const group = groups[key] ??= { count: 0, amount: 0 };
    group.count++;
    group.amount += amounts.get(row.id) ?? 0;
    amount += amounts.get(row.id) ?? 0;
  }
  const size = 30;
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const linkedIndex = query.id && !query.page ? matches.findIndex(row => row.id === query.id) : -1;
  const page = linkedIndex >= 0 ? Math.floor(linkedIndex / size) + 1
    : Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
  const offset = (page - 1) * size;
  const nextPendingIndex = matches.findIndex((row, index) => index >= page * size && mine.has(row.id));
  const ids = matches.slice(offset, page * size).map(row => row.id);
  const detailId = query.id && !ids.includes(query.id) && index.some(row => row.id === query.id) ? query.id : undefined;
  return {
    view, period, months: [...months].sort(), groups, amount,
    offset, previousId: matches[offset - 1]?.id, nextId: matches[page * size]?.id,
    nextPending: nextPendingIndex < 0 ? undefined : {
      id: matches[nextPendingIndex].id,
      // Approval removes one preceding row from the pending list.
      page: Math.floor((nextPendingIndex - (filter === "내 결재대기" ? 1 : 0)) / size) + 1,
    },
    ids, detailId, page, pages, total: matches.length, filter, sort, search: typeof query.q === "string" ? query.q : "",
    summary: {
      myPendingCount: pending.length,
      completedCount: index.filter(row => row.approvalStatus === "승인완료").length,
      rejectedCount: index.filter(row => row.approvalStatus === "반려").length,
      waitingAmount: pending.reduce((sum, row) => sum + row.totalPaymentAmount, 0),
    },
  };
}

export type InboxPagination = ReturnType<typeof inboxPage>;
