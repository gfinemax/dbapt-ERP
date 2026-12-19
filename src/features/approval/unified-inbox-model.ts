import type { ApprovalDocument } from "./approval-domain";
import { approvalTypeLabels } from "./approval-domain";
import { canDecideApproval, type DecisionDocument } from "./approval-access-model";
import { canApproveExpense } from "@/features/finance/expense-access-model";
import { getResolutionSubject } from "@/features/finance/expense-resolution-display";
import type { ManagedExpenseResolution } from "@/features/finance/expense-resolution-page";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";

export type InboxTask = { number?: string; due?: string; date?: string; search?: string; key: string; kind: "general" | "expense" | "small"; title: string; label: string; amount: number; href: string };

export function documentInboxTasks(viewer: ReimbursementMember, documents: (DecisionDocument & {createdAt?: string; documentNo?: string; drafterLabel?: string} & Pick<ApprovalDocument, "id" | "title" | "documentType" | "amount">)[], resolutions: ManagedExpenseResolution[]): InboxTask[] {
  return [
    ...documents.filter(d => canDecideApproval(d, viewer)).map(d => ({ key: `general:${d.id}`, kind: "general" as const, number: d.documentNo, title: d.title, date: d.createdAt?.slice(0,10), search: [d.documentNo,d.drafterLabel].join(" "), label: approvalTypeLabels[d.documentType], amount: d.amount, href: `/approval/${d.id}` })),
    ...resolutions.filter(r => canApproveExpense(r, viewer)).map(r => ({ key: `expense:${r.id}`, kind: "expense" as const, number: r.resolutionNo, due: r.plannedPaymentDate, title: r.subject ? getResolutionSubject(r) : r.resolutionNo, date: r.actualExpenseDate, search: [r.author,r.representativeVendorName,r.subject].join(" "), label: `지출결의 · ${r.resolutionNo}`, amount: r.totalPaymentAmount, href: `/approval/inbox?${new URLSearchParams({ type: "expense", id: r.id })}` })),
  ];
}

export function inboxTotals(values: Record<InboxTask["kind"], number | null>) {
  const { general, expense, small } = values;
  return { ...values, all: general === null || expense === null || small === null ? null : general + expense + small };
}
