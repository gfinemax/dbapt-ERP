"use server";

import { revalidatePath } from "next/cache";
import type { ExpenseResolutionListItem } from "@/features/finance/expense-resolution-list";
import type { DisbursementTransitionRequest, DisbursementTransitionResult } from "@/features/finance/expense-disbursement-workflow";
import { expenseDb, requireExpenseRecord, requireExpenseActor } from "@/features/finance/expense-authorization";
import { expenseResolutionListPageSize } from "@/features/finance/expense-resolution-list";

export type VoucherReview = { id: string; updatedAt: string; voucherNo: string; amount: number; reason?: string };

export async function previewExpenseVouchers(ids: string[]): Promise<VoucherReview[]> {
  const actor = await requireExpenseActor("MANAGE");
  if (!Array.isArray(ids) || !ids.length || ids.length > expenseResolutionListPageSize
    || new Set(ids).size !== ids.length || ids.some(id => typeof id !== "string" || !id.trim() || id.length > 200)) {
    throw new Error("선택한 결의서를 확인해 주세요.");
  }
  const rows = await readQueue(actor, ids);
  return rows.filter(row => row.voucherStatus !== "전표확정" && row.voucherStatus !== "전표취소")
    .map(row => ({ id: row.id, amount: row.totalPaymentAmount, updatedAt: row.updatedAt, voucherNo: row.voucherNo ?? "",
      reason: row.reason === "확인완료" ? undefined : row.reason || "계정 확인 필요" }));
}

export type VoucherQueueRow = Pick<ExpenseResolutionListItem, "id" | "resolutionNo" | "subject" | "totalPaymentAmount" | "resolutionType" | "expenseKind" | "voucherStatus"> & {
  date: string;
  updatedAt: string;
  voucherNo: string | null;
  automatic: boolean;
  revision: number;
  memoChanges: number;
  reason: string | null;
};

async function readQueue(actor: Awaited<ReturnType<typeof requireExpenseActor>>, ids?: string[]) {
  const { data, error } = await expenseDb().schema("finance").rpc("expense_voucher_queue", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_ids: ids ?? null,
  });
  if (error || !Array.isArray(data)) throw new Error("전표 검증 결과를 조회하지 못했습니다.");
  return data as VoucherQueueRow[];
}

export async function readExpenseVoucherQueue() {
  return readQueue(await requireExpenseActor("MANAGE"));
}

export async function retryExpenseVoucher(input: DisbursementTransitionRequest): Promise<DisbursementTransitionResult> {
  const actor = await requireExpenseActor("MANAGE");
  const review = input.expectedVoucherReview;
  if (input.command !== "VOUCHER_CONFIRM" || !review) return { ok: false, error: "전표를 다시 검토해 주세요." };
  const { data, error } = await expenseDb().schema("finance").rpc("retry_expense_voucher", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: input.resolutionId, p_version: review.updatedAt,
    p_amount: review.amount, p_no: review.voucherNo || null,
  });
  if (error || !data?.linked_count || data.linked_count !== data.completed_count) {
    return { ok: false, error: error?.code === "P0001" ? error.message : "전표 확정 결과를 다시 확인해 주세요." };
  }
  for (const path of ["/finance","/finance/expense-vouchers","/finance/expense-resolutions","/finance/vat-review"]) revalidatePath(path);
  const { resolution } = await requireExpenseRecord(input.resolutionId, false, actor);
  return { ok: true, data: resolution };
}
