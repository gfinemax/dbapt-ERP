import type { ReimbursementMember } from "./reimbursement-domain";

export const bankDraftSubmissionChunkSize = 5;

export function canPrepareBankDraftSubmissions(member: Pick<ReimbursementMember, "active" | "display_name" | "permissions"> | null | undefined) {
  return Boolean(member?.active && member.permissions.includes("ADMIN") && member.display_name.trim() === "오학동");
}

export type BankDraftPreparationSelection = {
  id: string;
  version: number;
  updatedAt: string;
  referenceDate: string;
};

export type BankDraftSubmissionOutcome =
  | { id: string; submitted: true }
  | { id: string; submitted: false; message: string };
