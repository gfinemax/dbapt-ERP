import { approvalSkipReasons, normalizeExpenseProjectName } from "./expense-resolution-options";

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
  if (!projectName || !approvalSkipReasons.includes(approvalSkipReason)
    || !postApprovalReason || postApprovalReason.length > 500 || !missingEvidenceReason || missingEvidenceReason.length > 500) return;
  return { projectName, approvalSkipReason, postApprovalReason, missingEvidenceReason };
}
