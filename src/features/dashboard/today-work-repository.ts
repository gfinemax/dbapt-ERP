import { loadPaymentWorkspace } from "@/features/finance/fund-payment-repository";
import { reimbursementDb } from "@/features/finance/reimbursement-repository";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import type { ResolutionRow } from "./today-work";

async function pendingResolutions(viewer: ReimbursementMember, pay: boolean) {
  const rows: ResolutionRow[] = [];
  const size = 500;
  for (let from = 0; ; from += size) {
    let query = reimbursementDb().schema("finance").from("expense_resolutions")
      .select("id,approval_status,binding:expense_authorization_bindings(author_user_id),subject,resolution_no,total_payment_amount,payment_status,voucher_no,voucher_status,expense_kind,approval_document_id,due:resolution_data->>plannedPaymentDate")
      .eq("organization_id", viewer.organization_id).eq("binding.organization_id", viewer.organization_id)
      .is("deleted_at", null);
    query = pay
      ? query.or("approval_status.eq.반려,and(approval_status.eq.승인완료,or(payment_status.in.(지급대기,부분지급),and(payment_status.eq.지급완료,voucher_no.is.null)))")
      : query.eq("approval_status", "반려");
    const { data, error } = await query.order("id").range(from, from + size - 1);
    if (error || !data) throw new Error("지출결의 후속 업무 조회 실패");
    for (const { binding, ...row } of data) {
      const author = Array.isArray(binding) ? binding[0] : binding;
      if (row.approval_status === "반려" && author?.author_user_id !== viewer.user_id) continue;
      rows.push(row);
    }
    if (data.length < size) return rows;
  }
}

export async function loadFinanceWork(viewer: ReimbursementMember) {
  const staff = viewer.active && viewer.permissions.some(p => ["ADMIN", "APPROVE", "PAY", "CLOSE", "SENIOR"].includes(p));
  const pay = viewer.permissions.some(p => ["ADMIN", "PAY"].includes(p));
  const read = viewer.active && viewer.permissions.some(p => ["ADMIN", "APPROVE", "PAY", "EXPENSE_EDIT"].includes(p));
  if (!staff && !read) return { payments: null, resolutions: [], unavailable: [] };
  const [payments, resolutions] = await Promise.all([
    staff ? loadPaymentWorkspace().catch(() => null) : null,
    read ? pendingResolutions(viewer, pay).catch(() => null) : [],
  ]);
  const unavailable = [];
  if (staff && !payments) unavailable.push("지출 분류·지급");
  if (!resolutions || (pay && !payments)) unavailable.push("지출결의 후속 업무");
  return { payments, resolutions: resolutions ?? [], unavailable };
}
