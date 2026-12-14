import type { ApprovalDocument } from "./approval-domain";

export type ApprovalDashboardRole =
  "DRAFTER" | "APPROVER" | "CHAIR" | "ACCOUNTING" | "AUDITOR";
export type ApprovalAlert = {
  title?: string;
  documentId: string;
  href: string;
  label: string;
  severity: "긴급" | "주의";
  detail: string;
};

export type DashboardDocument = Pick<ApprovalDocument,
  "id" | "documentNo" | "title" | "amount" | "approvalStatus" | "executionStatus" |
  "meetingStatus" | "drafterLabel" | "paymentDueDate" | "desiredExecutionDate" |
  "expenseResolutionId" | "isUrgent" | "isOutOfBudget" | "evidenceKind"
> & {
  approvalSteps: Pick<ApprovalDocument["approvalSteps"][number], "status" | "approverLabel">[];
  documentType?: ApprovalDocument["documentType"];
  canResubmit?: boolean;
  attachments?: { id: string }[];
};

export const approvalViews = {
  meeting: "의결 대기",
  execution: "집행 대기",
  attention: "확인 필요",
} as const;

function missingEvidence(document: DashboardDocument) {
  return ["BUDGET_RESERVED", "EXECUTION_READY", "EXPENSE_DRAFT"].includes(document.executionStatus) &&
    !document.evidenceKind && !document.attachments?.length;
}

export function matchesApprovalView(document: DashboardDocument, view: string) {
  switch (view) {
    case approvalViews.meeting:
      return ["REQUIRED", "SCHEDULED", "DEFERRED"].includes(document.meetingStatus);
    case approvalViews.execution:
      return document.approvalStatus === "APPROVED" &&
        ["BUDGET_RESERVED", "EXECUTION_READY", "EXPENSE_DRAFT", "EXPENSE_APPROVED"].includes(document.executionStatus);
    case approvalViews.attention:
      return ["REVISION_REQUESTED", "REJECTED"].includes(document.approvalStatus) ||
        (document.approvalStatus === "APPROVED" && document.meetingStatus === "REQUIRED") || missingEvidence(document);
    default:
      return false;
  }
}

export function buildApprovalDashboard(
  documents: DashboardDocument[] | null,
  actorLabel?: string,
  roles: ApprovalDashboardRole[] = ["DRAFTER", "APPROVER", "ACCOUNTING"],
  inbox?: { all: number | null; generalIds: string[] | null },
) {
  const unique = [
    ...new Map((documents ?? []).map((document) => [document.id, document])).values(),
  ];
  const assigned = new Set(inbox?.generalIds);
  const pendingMine = inbox ? unique.filter(document => assigned.has(document.id)) : unique.filter((document) =>
    document.approvalSteps.some(
      (step) =>
        step.status === "PENDING" &&
        (!actorLabel || step.approverLabel === actorLabel),
    ),
  );
  const meetingPending = unique.filter(document => matchesApprovalView(document, approvalViews.meeting));
  const executionPending = unique.filter(document => matchesApprovalView(document, approvalViews.execution));
  const attention = unique.filter(document => matchesApprovalView(document, approvalViews.attention));
  const visible = unique.filter((document) =>
    roles.some(
      (role) =>
        role === "AUDITOR" ||
        (role === "DRAFTER" &&
          (!actorLabel || document.drafterLabel === actorLabel)) ||
        (role === "APPROVER" &&
          document.approvalSteps.some(
            (step) => !actorLabel || step.approverLabel === actorLabel,
          )) ||
        (role === "ACCOUNTING" && document.approvalStatus === "APPROVED") ||
        (role === "CHAIR" && document.amount >= 100_000_000),
    ),
  );
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Seoul",
  });
  const alerts: ApprovalAlert[] = [];
  for (const document of visible) {
    const href = `/approval/${document.id}`;
    if (
      document.paymentDueDate &&
      document.paymentDueDate < today &&
      !["PAID", "VOUCHER_POSTED", "CLOSED"].includes(document.executionStatus)
    )
      alerts.push({
        detail: `지급예정일 ${document.paymentDueDate} 경과`,
        title: document.title,
        documentId: document.id,
        href,
        label: "지급예정일 경과",
        severity: "긴급",
      });
    if (document.isOutOfBudget)
      alerts.push({
        detail: "예산 변경 또는 필요한 의결 전 집행 차단",
        title: document.title,
        documentId: document.id,
        href,
        label: "예산 초과",
        severity: "긴급",
      });
    if (
      document.approvalStatus === "APPROVED" &&
      document.meetingStatus === "REQUIRED"
    )
      alerts.push({
        detail: "필요한 회의 안건이 연결되지 않음",
        title: document.title,
        documentId: document.id,
        href,
        label: "의결 없이 집행 시도",
        severity: "긴급",
      });
    if (missingEvidence(document))
      alerts.push({
        detail: "집행 전 증빙을 등록해야 함",
        title: document.title,
        documentId: document.id,
        href,
        label: "증빙 누락",
        severity: "주의",
      });
    if (document.approvalStatus === "REJECTED")
      alerts.push({
        detail: "반려 후 수정·재상신이 필요함",
        title: document.title,
        documentId: document.id,
        href,
        label: "반려 후 미수정",
        severity: "주의",
      });
  }
  const actionable = new Set([...pendingMine, ...meetingPending, ...executionPending, ...attention]);
  return {
    documentsUnavailable: documents === null,
    cards: [
      {
        count: inbox ? inbox.all : pendingMine.length,
        href: "/approval/inbox?type=all",
        label: "내 결재 대기",
        note: "기안·지출결의·소액지출",
      },
      {
        count: documents ? meetingPending.length : null,
        href: "/approval?view=meeting",
        label: "의결 대기",
        note: "안건 연결 확인",
      },
      {
        count: documents ? executionPending.length : null,
        href: "/approval?view=execution",
        label: "집행 대기",
        note: "예산·회계 처리",
      },
      {
        count: documents ? attention.length : null,
        href: "/approval?view=attention",
        label: "확인 필요",
        note: "반려·보완·증빙·의결 누락",
      },
    ],
    tasks: visible.filter(document => actionable.has(document)),
    alerts: [
      ...new Map(
        alerts.map((alert) => [`${alert.documentId}-${alert.label}`, alert]),
      ).values(),
    ],
  };
}
