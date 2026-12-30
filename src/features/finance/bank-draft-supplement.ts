import { normalizeExpenseProjectName } from "./expense-resolution-options";

export const skipReasons = ["승인 예산 내 일상 지출", "정기·반복 지출", "기존 계약에 따른 지급"];

export type BankDraftSupplement = {
  projectName: string;
  approvalSkipReason: string;
  postApprovalReason: string;
  missingEvidenceReason: string;
};

export function parseBankDraftSupplement(fields: BankDraftSupplement) {
  const projectName = normalizeExpenseProjectName(fields.projectName);
  const approvalSkipReason = fields.approvalSkipReason.trim();
  const postApprovalReason = fields.postApprovalReason.trim();
  const missingEvidenceReason = fields.missingEvidenceReason.trim();
  if (!projectName || !skipReasons.includes(approvalSkipReason)
    || !postApprovalReason || postApprovalReason.length > 500 || !missingEvidenceReason || missingEvidenceReason.length > 500) return;
  return { projectName, approvalSkipReason, postApprovalReason, missingEvidenceReason };
}
