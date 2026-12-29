import { canManageAccounting, type ReimbursementMember } from "./reimbursement-domain";

export const bankDraftSubmissionChunkSize = 5;

export function canPrepareBankDraftSubmissions(member: Pick<ReimbursementMember, "active" | "display_name" | "permissions"> | null | undefined) {
  return Boolean(member?.active && canManageAccounting(member.permissions) && member.display_name.trim() === "오학동");
}

export type BankDraftPreparationSelection = {
  id: string;
  version: number;
  updatedAt: string;
  referenceDate: string;
  budgetId?: string;
  budgetMonth?: string;
  detailId?: string;
};

export type BankDraftBudget = {
  id: string;
  name: string;
  month: string;
  detailId: string;
  remaining: number;
};

export type BankDraftBudgetShortage = {
  budgetId: string;
  budgetName: string;
  month: string;
  amount: number;
  monthlyShortage: number;
  annualShortage: number;
  annualLimit?: number;
  annualLoad?: number;
  monthlyLimit: number;
  monthlyLoad: number;
  additional: number;
  draftCount: number;
  adjustmentId?: string | null;
  adjustmentNumber?: string | null;
  adjustmentStatus?: "DRAFT" | "SUBMITTED" | "REJECTED" | null;
  reflected?: { id: string; resolutionId?: string | null; number?: string | null; title: string; amount: number; state: "USED" | "RESERVED" | "PENDING" }[];
  sources: {
    id: string;
    name: string;
    type: "RESERVE_USE" | "TRANSFER";
    monthlyAvailable: number;
    annualAvailable: number;
  }[];
};

export function bankDraftPreparationSelection(
  row: { id: string; version: number; updatedAt: string; budget?: BankDraftBudget | null },
  referenceDate: string,
): BankDraftPreparationSelection {
  return {
    id: row.id, version: row.version, updatedAt: row.updatedAt, referenceDate,
    ...(row.budget ? { budgetId: row.budget.id, budgetMonth: row.budget.month, detailId: row.budget.detailId } : {}),
  };
}

export type BankDraftSubmissionOutcome =
  | { id: string; submitted: true }
  | { id: string; submitted: false; message: string };
