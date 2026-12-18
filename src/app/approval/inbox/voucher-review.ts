"use server";

import { expenseDb, requireExpenseRecord } from "@/features/finance/expense-authorization";

type VoucherLine = { debit_amount: number; credit_amount: number; account_subject_id: string | null };
type VoucherRow = {
  id: string;
  voucher_no: string;
  approval_status: string;
  lines: VoucherLine[];
};

export type BankVoucherReview =
  | { state: "accounts"; missingDebit: boolean; missingCredit: boolean }
  | { state: "vouchers"; vouchers: {
      id: string; number: string; amount: number; confirmed: boolean; missingDebit: boolean; missingCredit: boolean;
    }[] }
  | { state: "unavailable" | "unlinked" };

export async function loadBankVoucherReview(id: string): Promise<BankVoucherReview> {
  const { actor, resolution } = await requireExpenseRecord(id);
  if (!actor.active || !actor.permissions.some(p => ["ADMIN", "PAY", "APPROVE"].includes(p))
    || resolution.expenseKind !== "BANK_POST_APPROVAL") return { state: "unavailable" };
  const db = expenseDb().schema("finance");
  const org = actor.organization_id;
  // The bank trigger runs after the approval UPDATE. Its vouchers may be absent
  // from the command response, so read the committed ledger independently.
  if (resolution.approvalStatus === "승인완료") {
    const { data, error } = await db.from("vouchers")
      .select("id,voucher_no,approval_status,lines:voucher_lines(debit_amount,credit_amount,account_subject_id)")
      .eq("organization_id", org).eq("expense_resolution_id", id).is("deleted_at", null)
      .order("voucher_no");
    if (error || !data) return { state: "unavailable" };
    if (!data.length) return { state: "unlinked" };
    const rows = data as VoucherRow[];
    if (rows.some(row => !["승인완료", "승인대기"].includes(row.approval_status) || !row.lines.length)) {
      return { state: "unavailable" };
    }
    return {
      state: "vouchers",
      vouchers: rows.map(row => ({
        id: row.id, number: row.voucher_no, confirmed: row.approval_status === "승인완료",
        amount: row.lines.reduce((sum, line) => sum + Number(line.debit_amount), 0),
        missingDebit: row.lines.some(line => line.debit_amount > 0 && !line.account_subject_id),
        missingCredit: row.lines.some(line => line.credit_amount > 0 && !line.account_subject_id),
      })),
    };
  }
  if (resolution.approvalStatus !== "승인대기") return { state: "unavailable" };

  // Match the trigger's sources: confirmed transaction classifications and
  // bank account links, not the resolution's suggested expense/budget labels.
  const ids = [...new Set([resolution.bankTransactionId, ...resolution.expenseItems.map(item => item.bankTransactionId)]
    .filter((value): value is string => Boolean(value)))];
  if (!ids.length) return { state: "unlinked" };
  const { data: banks, error } = await db.from("bank_transactions")
    .select("bank_account_id,confirmed_account_subject_id")
    .eq("organization_id", org).is("deleted_at", null).in("id", ids);
  if (error || !banks || banks.length !== ids.length) return { state: "unavailable" };
  const accounts = [...new Set(banks.map(row => row.bank_account_id).filter(Boolean))];
  const { data: links, error: linkError } = accounts.length ? await db.from("bank_account_subject_links")
    .select("bank_account_id,account_subject_id").eq("organization_id", org).in("bank_account_id", accounts)
    : { data: [], error: null };
  if (linkError || !links) return { state: "unavailable" };
  const credits = new Map(links.map(link => [link.bank_account_id, link.account_subject_id]));
  const subjects = [...new Set([...banks.map(row => row.confirmed_account_subject_id), ...credits.values()].filter(Boolean))];
  const { data: active, error: subjectError } = subjects.length ? await db.from("account_subjects")
    .select("id").eq("organization_id", org).eq("is_active", true).in("id", subjects)
    : { data: [], error: null };
  if (subjectError || !active) return { state: "unavailable" };
  const valid = new Set(active.map(row => row.id));
  return {
    state: "accounts",
    missingDebit: banks.some(row => !valid.has(row.confirmed_account_subject_id)),
    missingCredit: banks.some(row => !valid.has(credits.get(row.bank_account_id))),
  };
}
