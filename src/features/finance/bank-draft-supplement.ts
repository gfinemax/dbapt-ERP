import { approvalSkipReasons, normalizeExpenseProjectName } from "./expense-resolution-options";

export type BankDraftSupplement = {
  projectName: string;
  approvalSkipReason: string;
  postApprovalReason: string;
  missingEvidenceReason: string;
};

export const salaryReasons = {
  approvalSkipReason: "정기·반복 지출",
  postApprovalReason: "조합 계좌에서 급여를 먼저 지급하여 연결된 출금내역을 근거로 사후결의함.",
  missingEvidenceReason: "급여 계좌이체 건으로 별도 영수증 없이 연결된 통장 출금내역을 대체증빙으로 사용함.",
};

export function parseBankDraftSupplement(fields: BankDraftSupplement) {
  const projectName = normalizeExpenseProjectName(fields.projectName);
  const approvalSkipReason = fields.approvalSkipReason.trim();
  const postApprovalReason = fields.postApprovalReason.trim();
  const missingEvidenceReason = fields.missingEvidenceReason.trim();
  if (!projectName || !approvalSkipReasons.includes(approvalSkipReason)
    || !postApprovalReason || postApprovalReason.length > 500 || !missingEvidenceReason || missingEvidenceReason.length > 500) return;
  return { projectName, approvalSkipReason, postApprovalReason, missingEvidenceReason };
}
