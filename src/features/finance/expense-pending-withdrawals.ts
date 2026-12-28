import { expenseDb } from "./expense-authorization";
import type { BankTransactionResolutionCandidate } from "./expense-compliance-repository";
import { readExpenseSourcePages } from "./expense-source-pages";

type Withdrawal = {
  id: string;
  bank_account_id: string;
  transacted_at: string;
  source_date: string | null;
  withdrawal_amount: number;
  description: string;
  counterparty: string | null;
  bank_transaction_uid: string | null;
  resolution_status: string;
};

export async function readPendingWithdrawals(organizationId: string, includeRows: boolean, transactionId?: string, signal?: AbortSignal) {
  const db = expenseDb().schema("finance");
  const [withdrawals, waiting, accounts] = await Promise.all([
    readExpenseSourcePages<Withdrawal>((start, end) => {
      const columns = includeRows
        ? "id,bank_account_id,transacted_at,source_date:raw_payload->>transaction_date,withdrawal_amount,description,counterparty,resolution_status"
          + (transactionId ? ",bank_transaction_uid" : "")
        : "id";
      const query = db.from("bank_transactions")
        .select<string, Withdrawal>(`${columns},quick:quick_expense_records!bank_transaction_id(),personal:personal_reimbursements!bank_transaction_id()`, { count: start ? undefined : "exact" })
        .eq("organization_id", organizationId).is("deleted_at", null)
        .gt("withdrawal_amount", 0).eq("deposit_amount", 0).neq("classification_status", "EXCLUDED")
        .or("transaction_kind.is.null,transaction_kind.neq.입금")
        .is("quick", null).is("personal", null)
        .order("transacted_at", { ascending: false }).order("id");
      if (transactionId) query.eq("id", transactionId);
      if (signal) query.abortSignal(signal);
      return query.range(start, end);
    }),
    // This view accounts for direct, grouped and legacy resolution links,
    // posted vouchers, transfers and refunds, including soft deletions.
    readExpenseSourcePages<{ bank_transaction_id: string }>((start, end) => {
      const query = db.from("bank_transaction_processing_status")
        .select("bank_transaction_id", { count: start ? undefined : "exact" })
        .eq("organization_id", organizationId).eq("workflow_stage", "결의서 작성 대기")
        .order("bank_transaction_id");
      if (transactionId) query.eq("bank_transaction_id", transactionId);
      if (signal) query.abortSignal(signal);
      return query.range(start, end);
    }),
    includeRows && !transactionId ? readExpenseSourcePages<{ id: string; bank_name: string; account_no: string }>((start, end) => {
      const query = db.from("bank_accounts").select("id,bank_name,account_no", { count: start ? undefined : "exact" })
        .eq("organization_id", organizationId).order("id");
      if (signal) query.abortSignal(signal);
      return query.range(start, end);
    }) : [],
  ]);
  const accountLabels = new Map(accounts.map(account => {
    const suffix = account.account_no?.replace(/\D/g, "").slice(-4);
    return [account.id, suffix ? `${account.bank_name} · ${suffix}` : account.bank_name];
  }));
  const ids = new Set(waiting.map(row => row.bank_transaction_id));
  const pending = withdrawals.filter(row => ids.has(row.id));
  const rows: (BankTransactionResolutionCandidate & { accountLabel?: string })[] = includeRows ? pending.map(row => ({
    id: row.id,
    accountLabel: accountLabels.get(row.bank_account_id),
    transactedAt: row.transacted_at,
    sourceTransactionDate: row.source_date?.slice(0, 10)
      || new Date(row.transacted_at).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }),
    bankTransactionUid: row.bank_transaction_uid ?? undefined,
    counterparty: row.counterparty ?? undefined,
    description: row.description,
    resolutionStatus: row.resolution_status,
    withdrawalAmount: Number(row.withdrawal_amount),
  })) : [];
  return { total: pending.length, rows };
}

export async function assertNoOtherBankResolution(organizationId: string, resolutionId: string, ids: string[]) {
  if (!ids.length) return;
  const db = expenseDb().schema("finance");
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const { data, error } = await db.from("bank_transaction_processing_status")
      .select("bank_transaction_id,resolution_id,resolution_no")
      .eq("organization_id", organizationId).in("bank_transaction_id", batch);
    if (error || !data || new Set(data.map(row => row.bank_transaction_id)).size !== batch.length) {
      throw new Error("통장거래 연결 상태를 확인하지 못했습니다. 다시 조회해 주세요.");
    }
    const linked = data.find(row => row.resolution_id && row.resolution_id !== resolutionId);
    if (linked) throw new Error(`이미 ${linked.resolution_no || "다른"} 결의서에 연결된 통장거래입니다.`);
  }
}

export type WithdrawalFilter = { page: number; query: string; month: string };

// Cache only RPC availability during deployment, never transaction data.
let retryRpcAfter = 0;

export async function readPendingWithdrawalPage(organizationId: string, includeRows: boolean, filter: WithdrawalFilter, signal: AbortSignal) {
  const search = filter.query.trim().replaceAll(",", "").toLowerCase();
  if (process.env.ERP_WITHDRAWAL_READ !== "legacy" && Date.now() >= retryRpcAfter) {
    const { data, error } = await expenseDb().schema("finance").rpc("pending_withdrawal_page", {
      p_org: organizationId, p_rows: includeRows, p_page: filter.page, p_search: search, p_month: filter.month,
    }).abortSignal(signal);
    if (!error && data && Number.isInteger(data.total) && Array.isArray(data.rows) && data.rows.length <= 25) return data;
    // Only a missing function during rollout is a compatibility case.
    if (error?.code !== "PGRST202") throw new Error("미결의 출금을 조회하지 못했습니다.");
    retryRpcAfter = Date.now() + 60_000;
  }
  signal.throwIfAborted();
  const { total, rows } = await readPendingWithdrawals(organizationId, includeRows, undefined, signal);
  const filtered = rows.filter(row =>
    (!filter.month || row.sourceTransactionDate?.startsWith(filter.month))
    && (!search || [row.accountLabel, row.counterparty, row.description, row.withdrawalAmount]
      .join(" ").replaceAll(",", "").toLowerCase().includes(search)));
  const page = Math.min(filter.page, Math.max(1, Math.ceil(filtered.length / 25)));
  return { total, filteredTotal: filtered.length, page, rows: filtered.slice((page - 1) * 25, page * 25) };
}
