import { isPaidReview } from "./expense-payment-review";
import { normalizeExpenseTiming } from "./expense-resolution-domain";
import { validateExpenseCompliance, type ExpenseComplianceSettings } from "./expense-compliance";
import type { ApprovalStep, ExpenseResolutionHistoryItem, ManagedExpenseResolution, PaymentStatus, SettlementStatus } from "./expense-resolution-types";
import { getOrganizationExpenseApprovalLine } from "@/features/approval/organization-approval-line";

export type ApprovalWorkflowCommand = "REQUEST" | "APPROVE" | "REJECT" | "CANCEL";

export type ApprovalTransitionRequest = {
  expectedAuthorizationVersion?: number;
  actorLabel: string;
  command: ApprovalWorkflowCommand;
  expectedCurrentApprover?: string;
  expectedStatus: ManagedExpenseResolution["approvalStatus"];
  reason?: string;
  resolutionId: string;
};

export type ApprovalTransitionResult =
  | { ok: true; data: ManagedExpenseResolution }
  | { ok: false; error: string };

export type BatchApprovalTransitionRequest = {
  idempotencyKey: string;
  items: Array<Pick<ApprovalTransitionRequest,
    "expectedAuthorizationVersion" | "expectedCurrentApprover" | "expectedStatus" | "resolutionId">>;
  reason: string;
  referenceDate: string;
};

export type ApprovalWorkflowInput = {
  actorLabel: string;
  command: ApprovalWorkflowCommand;
  reason?: string;
  resolution: ManagedExpenseResolution;
  settings?: ExpenseComplianceSettings;
  transitionedAt?: string;
};

export class ApprovalWorkflowError extends Error {}

export function transitionExpenseApproval({ actorLabel, command, reason, resolution, settings, transitionedAt = currentSeoulDateTime() }: ApprovalWorkflowInput) {
  if (command === "REQUEST") return requestApproval(resolution, actorLabel, transitionedAt, settings);
  if (command === "APPROVE") return approveCurrentStep(resolution, actorLabel, transitionedAt, reason);
  if (command === "CANCEL") return cancelFinalApproval(resolution, actorLabel, reason, transitionedAt);
  return rejectCurrentStep(resolution, actorLabel, reason, transitionedAt);
}

function cancelFinalApproval(resolution: ManagedExpenseResolution, actorLabel: string, reason: string | undefined, transitionedAt: string) {
  if (resolution.approvalStatus !== "승인완료") throw new ApprovalWorkflowError("승인완료 문서만 승인취소할 수 있습니다.");
  if (resolution.paymentStatus === "지급완료" || resolution.voucherNo) throw new ApprovalWorkflowError("지급 또는 전표 생성 후에는 승인취소할 수 없습니다. 정정결의를 작성해주세요.");
  const comment = reason?.trim();
  if (!comment) throw new ApprovalWorkflowError("승인취소 사유를 입력해주세요.");
  return { ...resolution, approvalLine: resetApprovalLine(resolution.approvalLine), approvalStatus: "작성중" as const, approvedAt: undefined, currentApprover: undefined, history: [...resolution.history, createHistory(transitionedAt, "승인취소", "UPDATED", actorLabel, comment)], paymentStatus: "지급전" as PaymentStatus };
}

function requestApproval(resolution: ManagedExpenseResolution, actorLabel: string, transitionedAt: string, settings?: ExpenseComplianceSettings) {
  if (resolution.approvalStatus !== "작성중" && resolution.approvalStatus !== "반려") {
    throw new ApprovalWorkflowError("작성중 또는 반려 문서만 승인요청할 수 있습니다.");
  }
  if (resolution.author !== actorLabel) throw new ApprovalWorkflowError("작성자만 승인요청 또는 재상신할 수 있습니다.");
  if (resolution.expenseKind) {
    const compliance = validateExpenseCompliance({
      beforeExpense: normalizeExpenseTiming(resolution) === "ADVANCE",
      actualExpenseDate: resolution.actualExpenseDate,
      bankTransactionId: resolution.bankTransactionId,
      bankTransactionCount: resolution.bankTransactions?.length,
      evidenceKind: resolution.evidenceKind ?? "NONE",
      evidenceStatus: resolution.evidenceStatus ?? "NONE",
      expenseKind: resolution.expenseKind,
      missingEvidenceReason: resolution.missingEvidenceReason,
      pettyCashItems: resolution.pettyCashTransactions,
      postApprovalReason: resolution.postApprovalReason,
      settings,
    });
    if (compliance.errors.length) throw new ApprovalWorkflowError(compliance.errors.join(" "));
  }
  const isResubmission = resolution.approvalStatus === "반려";
  const approvalLine = resetApprovalLine(resolution.approvalLine);
  const firstApprover = approvalLine[0];
  if (!firstApprover) throw new ApprovalWorkflowError("결재선이 설정되지 않았습니다.");
  const authorConfirmed = resolution.expenseKind === "BANK_POST_APPROVAL" && resolution.approvalRoute === "SECRETARY_CHAIR";
  const requestLabel = authorConfirmed ? "작성자 1차결재·상신" : isResubmission ? "재상신" : "승인요청";
  return {
    ...resolution,
    approvalLine,
    approvalStatus: "승인대기" as const,
    currentApprover: getApproverLabel(firstApprover),
    history: [...resolution.history, createHistory(transitionedAt, requestLabel, "REQUESTED_APPROVAL", actorLabel, isResubmission ? resolution.rejectionReason : undefined)],
    paymentStatus: "지급전" as PaymentStatus,
    rejectionReason: undefined,
  };
}

function approveCurrentStep(resolution: ManagedExpenseResolution, actorLabel: string, transitionedAt: string, reason?: string) {
  assertCurrentApprover(resolution, actorLabel);
  const currentStepIndex = resolution.approvalLine.findIndex((step) => getApproverLabel(step) === actorLabel);
  if (currentStepIndex < 0) throw new ApprovalWorkflowError("현재 결재자를 결재선에서 찾을 수 없습니다.");
  if (resolution.approvalLine[currentStepIndex].status === "승인완료") throw new ApprovalWorkflowError("이미 승인한 결재 단계입니다.");

  const approvalLine = resolution.approvalLine.map((step, index) => {
    if (index === currentStepIndex) return { ...step, processedAt: transitionedAt, status: "승인완료" as const };
    if (index === currentStepIndex + 1) return { ...step, status: "결재대기" as const };
    return step;
  });
  const nextStep = approvalLine[currentStepIndex + 1];
  const approvedHistory = createHistory(transitionedAt, isPaidReview(resolution) ? "지출 적정 확인" : "결재승인", "APPROVED", actorLabel, reason?.trim() || `${actorLabel} 승인`);
  if (nextStep) {
    return { ...resolution, approvalLine, currentApprover: getApproverLabel(nextStep), history: [...resolution.history, approvedHistory] };
  }

  const { paymentStatus, settlementStatus } = getFinalApprovalStatuses(resolution);
  return {
    ...resolution,
    approvedAt: transitionedAt,
    disbursedAt: resolution.expenseKind === "BANK_POST_APPROVAL" ? resolution.actualExpenseDate : resolution.disbursedAt,
    approvalLine,
    approvalStatus: "승인완료" as const,
    currentApprover: undefined,
    expenseItems: resolution.resolutionType === "BATCH" ? resolution.expenseItems.map((item) => ({ ...item, paymentStatus })) : resolution.expenseItems,
    history: [
      ...resolution.history,
      approvedHistory,
      createHistory(transitionedAt, resolution.expenseKind === "BANK_POST_APPROVAL" ? "기존 출금 확인" : paymentStatus === "지급대기" ? "지급대기 전환" : "지급상태 확인", paymentStatus === "지급대기" ? "PAYMENT_PENDING" : "PAYMENT_COMPLETED", "시스템"),
    ],
    paymentStatus,
    settlementStatus,
  };
}

function rejectCurrentStep(resolution: ManagedExpenseResolution, actorLabel: string, reason: string | undefined, transitionedAt: string) {
  assertCurrentApprover(resolution, actorLabel);
  const rejectionReason = reason?.trim();
  if (!rejectionReason) throw new ApprovalWorkflowError("반려사유를 입력해주세요.");
  return {
    ...resolution,
    approvalLine: resolution.approvalLine.map((step) => getApproverLabel(step) === actorLabel ? { ...step, processedAt: transitionedAt, status: "반려" as const } : step),
    approvalStatus: "반려" as const,
    currentApprover: undefined,
    expenseItems: resolution.expenseItems.map((item) => ({ ...item, paymentStatus: "지급전" as const })),
    history: [...resolution.history, createHistory(transitionedAt, isPaidReview(resolution) ? rejectionReason.match(/^\[(보완 요청|정정 요청|부적정 검토)\]/)?.[1] ?? "보완 요청" : "반려", "REJECTED", actorLabel, rejectionReason)],
    paymentStatus: "지급전" as PaymentStatus,
    rejectionReason,
  };
}

function assertCurrentApprover(resolution: ManagedExpenseResolution, actorLabel: string) {
  if (resolution.approvalStatus !== "승인대기") throw new ApprovalWorkflowError("승인대기 문서만 결재할 수 있습니다.");
  if (!resolution.currentApprover || resolution.currentApprover !== actorLabel) throw new ApprovalWorkflowError("현재 결재자만 승인 또는 반려할 수 있습니다.");
}

function resetApprovalLine(existing: ApprovalStep[]) {
  const source = existing.length ? existing : defaultApprovalLine();
  return source.map((step, index) => ({ ...step, processedAt: undefined, status: index === 0 ? "결재대기" as const : "대기" as const }));
}

function defaultApprovalLine(): ApprovalStep[] {
  return getOrganizationExpenseApprovalLine().map((step, index) => ({
    ...step,
    status: index === 0 ? "결재대기" : "대기",
  }));
}

function getFinalApprovalStatuses(resolution: ManagedExpenseResolution): { paymentStatus: PaymentStatus; settlementStatus: SettlementStatus } {
  if (resolution.expenseKind === "BANK_POST_APPROVAL") return { paymentStatus: "지급완료", settlementStatus: "정산없음" };
  const timing = normalizeExpenseTiming(resolution);
  const alreadyPaid = timing === "REIMBURSEMENT" && (resolution.expenseBurdenType === "CORPORATE_CARD" || resolution.expenseBurdenType === "ORGANIZATION_PAID");
  const paymentStatus: PaymentStatus = timing === "SETTLEMENT" ? ((resolution.settlementDifference ?? 0) < 0 ? "지급대기" : "지급완료") : alreadyPaid ? "지급완료" : "지급대기";
  const settlementStatus: SettlementStatus = timing !== "SETTLEMENT"
    ? resolution.settlementStatus
    : (resolution.settlementDifference ?? 0) > 0
      ? "환급필요"
      : (resolution.settlementDifference ?? 0) < 0
        ? "추가지급"
        : "정산완료";
  return { paymentStatus, settlementStatus };
}

function getApproverLabel(step: ApprovalStep) {
  return `${step.approver} ${step.role}`;
}

function createHistory(actionAt: string, actionLabel: string, actionType: ExpenseResolutionHistoryItem["actionType"], actorLabel: string, comment?: string): ExpenseResolutionHistoryItem {
  const parts = actorLabel.trim().split(/\s+/);
  const actorTitle = parts.length > 1 ? parts.pop()! : "";
  const actorName = parts.join(" ") || actorLabel;
  return { actionAt, actionLabel, actionType, actorName, actorTitle, comment, id: `${actionType}-${actionAt}-${actorLabel}`.replace(/[^\dA-Za-z가-힣-]/g, "") };
}

function currentSeoulDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeStyle: "short", hour12: false, timeZone: "Asia/Seoul" }).format(new Date());
  return parts.replace(",", "");
}
