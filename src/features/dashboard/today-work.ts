import { matchesApprovalView, approvalViews, type DashboardDocument } from "@/features/approval/approval-dashboard";
import type { InboxTask } from "@/features/approval/unified-inbox-model";
import { expenseResolutionHref } from "@/features/finance/expense-entry";
import { paymentRows } from "@/features/finance/fund-payment-domain";
import type { PaymentWorkspace } from "@/features/finance/fund-payment-repository";
import { koreaDate, type ReimbursementMember } from "@/features/finance/reimbursement-domain";

export type WorkRow = {
  key: string; title: string; number?: string; amount: number; due?: string;
  status: string; action: string; href: string; owner: string;
  attention?: boolean;
  group?: "내 결재" | "의결" | "집행" | "확인 필요";
  priority: "긴급" | "주의" | "일반";
};
export type WorkList = { rows: WorkRow[]; unavailable: string[] };
export type ResolutionRow = {
  id: string; approval_status: string; subject: string | null; resolution_no: string; total_payment_amount: number;
  payment_status: string; voucher_no: string | null; voucher_status: string | null;
  expense_kind: string; due?: string; approval_document_id?: string;
};

export function todayWork(
  viewer: ReimbursementMember, documents: DashboardDocument[], inbox: InboxTask[],
  payments: PaymentWorkspace | null, resolutions: ResolutionRow[], today = koreaDate(),
) {
  const admin = viewer.permissions.includes("ADMIN");
  const pay = admin || viewer.permissions.includes("PAY");
  const rows = new Map<string, WorkRow & { mine: boolean }>();
  const byId = new Map(documents.map(d => [d.id, d]));
  function add(row: Omit<WorkRow, "priority">, mine: boolean, urgent = false, warning = false) {
    if (rows.has(row.key)) return;
    const priority = urgent || (row.due && row.due < today) ? "긴급" : warning ? "주의" : "일반";
    rows.set(row.key, { group: warning ? "확인 필요" : "집행", ...row, priority, mine });
  }

  const labels = {
    general: ["기안 결재대기", "결재하기"],
    expense: ["지출결의 승인대기", "승인하기"],
    small: ["소액지출 확인대기", "확인하기"],
  };
  for (const task of inbox) {
    const doc = task.kind === "general" ? byId.get(task.key.slice("general:".length)) : undefined;
    const [status, action] = labels[task.kind];
    add({ group: "내 결재", attention: doc && matchesApprovalView(doc,approvalViews.attention), key: task.key, title: task.title, number: task.number, amount: task.amount, href: task.href,
      due: doc?.paymentDueDate || doc?.desiredExecutionDate || task.due,
      status, action, owner: viewer.display_name }, true, doc?.isUrgent || doc?.isOutOfBudget);
  }

  for (const r of resolutions) {
    if (r.approval_status !== "반려") continue;
    add({ key: "expense:" + r.id, title: r.subject || r.resolution_no, number: r.resolution_no,
      amount: Number(r.total_payment_amount), due: r.due, owner: viewer.display_name,
      status: "지출결의 반려", action: "수정·재상신", href: expenseResolutionHref({ resolutionId: r.id, mode: "edit" }) },
      true, false, true);
  }
  const linked = new Set<string>();
  const resolutionById = new Map(resolutions.map(r => [r.id, r]));
  if (payments) {
    const ready = new Set(paymentRows(payments, "READY", "").map(t => t.id));
    for (const tx of payments.transactions) {
      const isResolution = tx.source_kind === "RESOLUTION";
      if (isResolution) linked.add(tx.source_id);
      const resolution = isResolution ? resolutionById.get(tx.source_id) : undefined;
      const number = String(tx.source_snapshot.number || resolution?.resolution_no || "");
      const base = { key: isResolution ? "expense:" + tx.source_id : "workflow:" + tx.id,
        title: tx.title, number, amount: Number(tx.amount) };
      if (tx.route === "UNKNOWN") {
        add({ ...base, status: "처리 경로 미분류", action: admin ? "지출 분류" : "경로 확인", owner: "관리자",
          href: "/finance/trust?transaction=" + encodeURIComponent(tx.id) + "#route-" + encodeURIComponent(tx.id) },
          admin, false, true);
      } else if (pay && ready.has(tx.id)) {
        add({ ...base, status: Number(tx.amounts.paid) > 0 ? "부분지급" : "지급대기", action: "지급 처리",
          due: resolution?.due, owner: "지급 담당", href: "/finance/payments?" + new URLSearchParams({ tab: "READY", q: number || tx.title }) }, true);
      }
    }
    // Linked transactions follow the payment workspace, never the standalone payment flow.
    if (pay) for (const r of resolutions) {
      if (r.approval_status !== "승인완료" || linked.has(r.id)) continue;
      const paid = r.payment_status === "지급완료";
      if (paid ? r.voucher_no || r.voucher_status === "전표확정"
        : r.expense_kind === "BANK_POST_APPROVAL" || !["부분지급", "지급대기"].includes(r.payment_status)) continue;
      add({ key: "expense:" + r.id, title: r.subject || r.resolution_no, number: r.resolution_no,
        amount: Number(r.total_payment_amount), due: paid ? undefined : r.due, owner: "지급 담당",
        status: paid ? "지급완료 · 전표 미작성" : r.payment_status, action: paid ? "전표 생성" : "지급 처리",
        href: expenseResolutionHref({ resolutionId: r.id }) }, true);
    }
  }

  const handedOff = new Set(resolutions.map(r => r.approval_document_id));
  for (const doc of documents) {
    const key = "general:" + doc.id;
    if (rows.has(key) || ["WITHDRAWN", "CANCELLED"].includes(doc.approvalStatus) ||
        ["PAID", "VOUCHER_POSTED", "CLOSED"].includes(doc.executionStatus)) continue;
    const base = { key, attention: matchesApprovalView(doc,approvalViews.attention), title: doc.title, number: doc.documentNo, amount: doc.amount,
      href: "/approval/" + doc.id, due: doc.paymentDueDate || doc.desiredExecutionDate };
    const urgent = doc.isUrgent || doc.isOutOfBudget;
    if (["REJECTED", "REVISION_REQUESTED"].includes(doc.approvalStatus)) {
      if (doc.canResubmit) add({ ...base, status: "반려·보완", action: "수정·재상신", owner: viewer.display_name }, true, urgent, true);
    } else if (["REQUIRED", "SCHEDULED", "DEFERRED"].includes(doc.meetingStatus)) {
      const connect = doc.meetingStatus === "REQUIRED";
      add({ ...base, group: "의결", status: connect ? "안건 미연결" : doc.meetingStatus === "DEFERRED" ? "의결 보류" : "의결 대기",
        action: admin && connect ? "안건 연결" : "안건 확인", owner: "의결 담당" }, admin, urgent, true);
    } else if (doc.approvalStatus === "APPROVED" && !doc.expenseResolutionId && !handedOff.has(doc.id)
        && ["BUDGET_RESERVED", "EXECUTION_READY"].includes(doc.executionStatus) && doc.meetingStatus !== "REJECTED") {
      const contract = doc.documentType === "CONTRACT";
      add({ ...base, status: contract ? "계약 집행 대기" : "결의서 미작성",
        action: admin && !contract ? "결의서 작성" : "집행 확인", owner: "집행 담당" }, admin, urgent);
    }
  }
  const rank = { 긴급: 0, 주의: 1, 일반: 2 };
  return [...rows.values()].sort((a, b) => Number(b.mine) - Number(a.mine) ||
    rank[a.priority] - rank[b.priority] || (a.due || "9999").localeCompare(b.due || "9999"));
}
