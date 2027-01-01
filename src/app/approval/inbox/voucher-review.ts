"use server";

import { expenseDb, requireExpenseRecord } from "@/features/finance/expense-authorization";
import { canManageAccounting } from "@/features/finance/reimbursement-domain";
import { canApproveExpense } from "@/features/finance/expense-access-model";
import { saveBankTransactionReview } from "@/features/finance/bank-transaction-repository";
import { revalidatePath } from "next/cache";

type VoucherLine = { debit_amount: number; credit_amount: number; account_subject_id: string | null };
type VoucherRow = {
  id: string;
  voucher_no: string;
  approval_status: string;
  lines: VoucherLine[];
};

type DebitAccount = { id: string; name: string; code: string };
type Withdrawal = {
  id: string; description: string; transacted_at: string; withdrawal_amount: number; classification_status: string;
  confirmed_account_subject_id: string | null; uploaded_account_title: string | null;
  recommended_account_subject_id: string | null; bank_account_id: string;
};
export type DebitSelection = {
  accounts: DebitAccount[];
  version: number;
  withdrawals: {
    id: string; description: string; amount: number;
    candidates: { id: string; reason: string }[];
  }[];
};
export type DebitLinkInput = { resolutionId: string; transactionId: string; accountId: string; version: number; amount: number };
export type BankVoucherReview =
  | { state: "accounts"; missingDebit: boolean; missingCredit: boolean; debitNames?: string[]; creditNames?: string[];
      automatic?: { name: string; budget: string; detail?: string }; selection?: DebitSelection; vatStatus?: string }
  | { state: "vouchers"; vouchers: {
      id: string; number: string; amount: number; confirmed: boolean; missingDebit: boolean; missingCredit: boolean;
    }[] }
  | { state: "unavailable" | "unlinked" };

type Access = Awaited<ReturnType<typeof requireExpenseRecord>>;

function transactionIds({ resolution }: Access) {
  return [...new Set([resolution.bankTransactionId, ...(resolution.bankTransactions ?? []).map(t => t.id), ...resolution.expenseItems.map(item => item.bankTransactionId)]
    .filter((value): value is string => Boolean(value)))];
}

function canLinkDebit({ actor, binding, resolution }: Access) {
  return canManageAccounting(actor.permissions) && resolution.expenseKind === "BANK_POST_APPROVAL"
    && !resolution.voucherNo && !resolution.voucherStatus && !!binding
    && canApproveExpense({ ...resolution, authorization: binding }, actor);
}

function unclassified(bank: Pick<Withdrawal, "confirmed_account_subject_id" | "withdrawal_amount" | "classification_status">) {
  return !bank.confirmed_account_subject_id && Number(bank.withdrawal_amount) > 0
    && ["UNREVIEWED", "RECOMMENDED"].includes(bank.classification_status);
}

function debitAccounts(org: string) {
  return expenseDb().schema("finance").from("account_subjects").select("id,name,code")
    .eq("organization_id", org).eq("is_active", true).eq("subject_type", "지출").eq("normal_balance", "차변");
}

async function debitSelection(access: Access, banks: Withdrawal[]): Promise<DebitSelection | undefined> {
  const { resolution, actor, binding } = access;
  if (!canLinkDebit(access) || !binding || !banks.some(unclassified)) return;
  const org = actor.organization_id;
  // A resolution-wide budget or title may not apply to every withdrawal.
  const single = banks.length === 1;
  const [subjects, links] = await Promise.all([
    debitAccounts(org).order("name"),
    single && resolution.budgetId ? expenseDb().schema("finance").from("account_subject_budget_links")
      .select("account_subject_id").eq("organization_id", org).eq("budget_id", resolution.budgetId).eq("status", "ACTIVE")
      : { data: [], error: null },
  ]);
  if (subjects.error || links.error || !subjects.data || !links.data) throw new Error("계정과목 조회 실패");
  const accounts = subjects.data as DebitAccount[];
  if (!accounts.length) return;
  const linked = new Set(links.data.map(row => row.account_subject_id));
  const withdrawals = banks.filter(unclassified).map(bank => ({
    id: bank.id, description: single ? bank.description : `${bank.transacted_at.slice(0, 10)} · ${bank.description}`,
    amount: Number(bank.withdrawal_amount),
    candidates: accounts.flatMap(account => {
      const reasons = [
        linked.has(account.id) && "예산 연결",
        single && resolution.correctedAccountSubjectId === account.id && "결의서 정정 계정",
        single && resolution.representativeAccountTitle?.trim() === account.name && "결의서 명칭 일치",
        bank.uploaded_account_title?.trim() === account.name && "통장 분류 일치",
        bank.recommended_account_subject_id === account.id && "은행거래 추천",
      ].filter(Boolean);
      return reasons.length ? [{ id: account.id, reason: reasons.join(" · ") }] : [];
    }),
  }));
  return { accounts, version: binding.version, withdrawals };
}

export async function linkExpenseDebit(input: DebitLinkInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await requireExpenseRecord(input.resolutionId);
  const { actor, binding, resolution } = access;
  if (!canLinkDebit(access) || !binding || binding.version !== input.version || !transactionIds(access).includes(input.transactionId)) {
    return { ok: false, error: "결재 차례 또는 연결 정보가 변경되었습니다. 문서를 다시 열어 주세요." };
  }
  const org = actor.organization_id;
  const [subject, transaction] = await Promise.all([
    debitAccounts(org).eq("id", input.accountId).maybeSingle(),
    expenseDb().schema("finance").from("bank_transactions")
      .select("withdrawal_amount,classification_status,confirmed_account_subject_id,classification_note")
      .eq("organization_id", org).is("deleted_at", null).eq("id", input.transactionId).maybeSingle(),
  ]);
  if (subject.error || !subject.data) return { ok: false, error: "사용 중인 지출 계정을 다시 선택해 주세요." };
  const bank = transaction.data;
  if (transaction.error || !bank || !unclassified(bank) || input.amount !== Number(bank.withdrawal_amount)) {
    return { ok: false, error: "통장거래의 금액이나 분류가 변경되었습니다. 다시 조회해 주세요." };
  }
  const saved = await saveBankTransactionReview(org, actor.user_id, {
    action: "CONFIRM", ruleScope: "SINGLE", transactionId: input.transactionId, accountSubjectId: input.accountId,
    adminNote: bank.classification_note || `${resolution.resolutionNo} 결재 중 차변 계정 연결`,
  });
  if (saved.classification_status !== "CONFIRMED" || saved.transaction_id !== input.transactionId || saved.account_subject_id !== input.accountId) {
    return { ok: false, error: "계정 연결 결과를 다시 조회해 주세요." };
  }
  revalidatePath("/finance/bank-transactions");
  revalidatePath("/finance/bank-unmatched");
  revalidatePath("/finance/reports");
  return { ok: true };
}

export async function loadBankVoucherReview(id: string): Promise<BankVoucherReview> {
  const access = await requireExpenseRecord(id);
  const { actor, resolution } = access;
  if (!actor.active || !actor.permissions.some(p => ["ADMIN", "ACCOUNTING", "PAY", "APPROVE"].includes(p))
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
  const ids = transactionIds(access);
  if (!ids.length) return { state: "unlinked" };
  const { data: banks, error } = await db.from("bank_transactions")
    .select("id,description,transacted_at,withdrawal_amount,bank_account_id,classification_status,confirmed_account_subject_id,uploaded_account_title,recommended_account_subject_id")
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
    .select("id,name").eq("organization_id", org).eq("is_active", true).in("id", subjects)
    : { data: [], error: null };
  if (subjectError || !active) return { state: "unavailable" };
  const valid = new Map(active.map(row => [row.id, row.name]));
  const missingDebit = banks.some(row => !valid.has(row.confirmed_account_subject_id));
  const debitNames = [...new Set(banks.map(row => valid.get(row.confirmed_account_subject_id)).filter(Boolean))];
  const creditNames = [...new Set([...credits.values()].map(id => valid.get(id)).filter(Boolean))];
  const preview = await db.rpc("expense_vat_preview", { p_org: org, p_id: id });
  const info = preview.error ? undefined : preview.data;
  const automatic = missingDebit && banks.length === 1 && info?.name
    ? { name: info.name, budget: info.budget, detail: info.detail } : undefined;
  return {
    state: "accounts",
    missingDebit: missingDebit && !automatic,
    automatic,
    vatStatus: info?.posting ?? info?.status,
    creditNames: creditNames.length ? creditNames : undefined,
    debitNames: debitNames.length ? debitNames : undefined,
    selection: missingDebit ? await debitSelection(access, banks) : undefined,
    missingCredit: banks.some(row => !valid.has(credits.get(row.bank_account_id))),
  };
}
