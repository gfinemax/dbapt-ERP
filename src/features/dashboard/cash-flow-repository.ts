import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { bankTransactionPageSize } from "@/features/finance/bank-transaction-repository";
import { koreaDate } from "@/features/finance/reimbursement-domain";
import type { CashRow } from "./cash-flow";

const transactionDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

function optionalBalance(value: unknown) {
  return value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
}

async function readAccounts(org: string) {
  const { data, error, count } = await expenseDb()
    .schema("finance")
    .from("bank_accounts")
    .select("id,bank_name,account_name,current_balance,last_synced_at", { count: "exact" })
    .eq("organization_id", org)
    .eq("usage_status", "사용")
    .is("closed_at", null)
    .order("bank_name");
  if (error || !data || data.length !== count) throw new Error("계좌 조회 실패");
  return data.map((row) => ({
    id: String(row.id),
    name: [row.bank_name, row.account_name].filter(Boolean).join(" · "),
    balance: optionalBalance(row.current_balance),
    synced: row.last_synced_at ? koreaDate(new Date(row.last_synced_at)) : null,
  }));
}

async function readStages(org: string, ids: string[]) {
  const db = expenseDb().schema("finance");
  const { data, error } = await db
    .from("bank_transaction_processing_status")
    .select("bank_transaction_id,workflow_stage,resolution_id")
    .eq("organization_id", org)
    .in("bank_transaction_id", ids);
  if (error || !data) throw new Error("전표 조회 실패");
  const resolutions = [...new Set(data.map((row) => row.resolution_id).filter(Boolean))];
  const evidence = new Map<string, string>();
  if (resolutions.length) {
    const result = await db
      .from("expense_resolutions")
      .select("id,evidence_status")
      .eq("organization_id", org)
      .is("deleted_at", null)
      .in("id", resolutions);
    for (const row of result.data ?? []) evidence.set(row.id, row.evidence_status);
  }
  return new Map(
    data.map((row) => [
      row.bank_transaction_id,
      {
        stage: String(row.workflow_stage),
        resolution: row.resolution_id as string | null,
        evidence: row.resolution_id ? (evidence.get(row.resolution_id) ?? "UNKNOWN") : null,
      },
    ]),
  );
}

async function readRows(org: string, year: number) {
  const db = expenseDb().schema("finance");
  const rows: CashRow[] = [];
  let total: number | undefined;
  let previousDay = "";
  let dayIndex = 0;
  const seen = new Set<string>();
  // Match bank list ordering so a link opens the right page even on busy days.
  for (;;) {
    const { data, error, count } = await db
      .from("financial_activity_feed")
      .select("activity_id,source_record_id,bank_account_id,transacted_at,deposit_amount,withdrawal_amount,balance_amount", {
        count: "exact",
      })
      .eq("organization_id", org)
      .eq("origin_type", "BANK_TRANSACTION")
      .gte("transacted_at", year + "-01-01T00:00:00+09:00")
      .lt("transacted_at", year + 1 + "-01-01T00:00:00+09:00")
      .order("transacted_at", { ascending: false })
      .order("activity_id", { ascending: false })
      .range(rows.length, rows.length + 499);
    if (error || !data || count === null || (!data.length && count !== rows.length))
      throw new Error("거래 조회 실패");
    total ??= count;
    if (count !== total) throw new Error("거래 건수 변경");
    const batches = Array.from({ length: Math.ceil(data.length / 100) }, (_, i) =>
      data.slice(i * 100, i * 100 + 100),
    );
    const results = await Promise.all(
      batches.map((batch) =>
        readStages(
          org,
          batch.map((row) => row.source_record_id),
        ).catch(() => null),
      ),
    );
    for (const [index, batch] of batches.entries()) {
      const stages = results[index];
      for (const row of batch) {
        const id = String(row.source_record_id);
        const date = transactionDay.format(new Date(row.transacted_at));
        dayIndex = date === previousDay ? dayIndex + 1 : 0;
        previousDay = date;
        const income = Number(row.deposit_amount ?? 0);
        const expense = Number(row.withdrawal_amount ?? 0);
        if (seen.has(id) || !Number.isFinite(income + expense)) throw new Error("거래 검증 실패");
        seen.add(id);
        rows.push({
          id: row.activity_id,
          accountId: row.bank_account_id,
          balanceAfter: optionalBalance(row.balance_amount),
          date,
          income,
          expense,
          page: 1 + Math.floor(dayIndex / bankTransactionPageSize),
          ...(stages?.get(id) ?? { stage: "상태 조회 불가", evidence: null, resolution: null }),
        });
      }
    }
    if (rows.length === count) return { rows };
    if (rows.length > count) throw new Error("거래 건수 변경");
  }
}

export function dashboardCash(year: number) {
  const actor = requireExpenseActor("READ");
  return {
    year,
    accounts: actor.then((member) => readAccounts(member.organization_id)).catch(() => null),
    flow: actor.then((member) => readRows(member.organization_id, year)).catch(() => null),
  };
}
export type CashSource = ReturnType<typeof dashboardCash>;
