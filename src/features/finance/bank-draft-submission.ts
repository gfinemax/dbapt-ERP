import { canManageAccounting, type ReimbursementMember } from "./reimbursement-domain";
import type { ExpenseResolutionListItem } from "./expense-resolution-list";

export function isOwnBankDraft(row: ExpenseResolutionListItem, userId: string) {
  return row.approvalStatus === "작성중" && row.expenseKind === "BANK_POST_APPROVAL"
    && row.authorization?.author_user_id === userId;
}

export const bankDraftSubmissionChunkSize = 5;

export const bankDraftStates = {
  PREPARE: "상신 가능 · 자동 준비",
  READY: "상신 가능",
  BUDGET_REVIEW: "공식 예산·귀속월 확인 필요",
  CLASSIFICATION_REVIEW: "공식 예산 후보 여러 개",
  ALLOCATION_REVIEW: "계정 배분 확인 필요",
  BUDGET_SHORTAGE: "예산 조정 필요",
  BUDGET_EXCLUDED: "이번 반영에서 제외",
  MONTH_REVIEW: "귀속월 마감 확인 필요",
  EVIDENCE_REVIEW: "증빙 정책 확인 필요",
  GOVERNANCE_REVIEW: "승인된 기안 연결 확인 필요",
  BANK_REVIEW: "통장 출금 원본 확인 필요",
  ACCOUNT_REVIEW: "기존 결재자 계정 확인 필요",
  RECORD_REVIEW: "기존 결재·지급 이력 확인 필요",
} as const;

export type BankDraftPreparationRow = {
  id: string;
  number: string;
  date: string;
  subject: string | null;
  state: keyof typeof bankDraftStates;
  /** Returned only for verified withdrawals already counted in this budget. */
  shortageSubmissionState?: "PREPARE" | "READY" | null;
  version: number;
  updatedAt: string;
  budget?: BankDraftBudget | null;
  reviewDetail?: {
    amount: number;
    accountTitle: string;
    detailName: string;
    vendor?: string | null;
    reason?: string | null;
    bankDescription?: string | null;
    canExclude: boolean;
    evidenceCount: number;
  } | null;
};

export type BankDraftPreparation = { date: string; rows: BankDraftPreparationRow[]; prepared: number; shortages?: BankDraftBudgetShortage[] };

export function canPrepareBankDraftSubmissions(member: Pick<ReimbursementMember, "active" | "display_name" | "permissions" | "expense_writer_route"> | null | undefined) {
  return Boolean(member?.active && canManageAccounting(member.permissions) && (member.expense_writer_route === undefined
    ? ["오학동", "장현제"].includes(member.display_name.trim()) : member.expense_writer_route));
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
  projectFund?: "INCIDENTAL" | "REVIEW" | null;
  id: string;
  name: string;
  month: string;
  detailId: string;
  remaining: number;
};

export function draftBudgetLabel(budget: BankDraftBudget) {
  return budget.projectFund === "INCIDENTAL" ? "사업비 › 부대비용" : budget.projectFund ? "사업비 항목 확인 필요" : budget.name;
}

export type IncidentalFunding = {
  ceiling: number; external: number | null; approved: number; pending: number;
  projectApproved?: number; projectPending?: number; projectCount?: number; reviewCount?: number;
  revision?: number; confirmedAt?: string | null; externalFloor?: number;
};
export type IncidentalDocument = Pick<BankDraftPreparationRow, "id" | "number" | "updatedAt" | "version"> & { amount: number };

export type AdjustmentInput = {
  budgetId: string; month: string; sourceId: string; amount: number; reason: string; authority: string;
  incidental?: { external: number; documents: IncidentalDocument[] };
};

export type BankDraftBudgetShortage = {
  incidental?: (IncidentalFunding & { documents: IncidentalDocument[] }) | null;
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
