import { beforeEach, expect, it, vi } from "vitest";
import { dashboardCash } from "./cash-flow-repository";
const mock = vi.hoisted(() => ({ actor: vi.fn(), from: vi.fn(), filters: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  expenseDb: () => ({ schema: () => ({ from: mock.from }) }),
  requireExpenseActor: mock.actor,
}));
vi.mock("@/features/finance/bank-transaction-repository", () => ({ bankTransactionPageSize: 50 }));

const bank = {
  activity_id: "b",
  source_record_id: "b",
  bank_account_id: "a",
  balance_amount: "0",
  transacted_at: "2025-12-31T15:00:00Z",
  deposit_amount: "2000",
  withdrawal_amount: 0,
};
const data: Record<string, unknown[]> = {
  financial_activity_feed: [bank],
  bank_accounts: [
    { id: "a", bank_name: "은행", account_name: "운영", current_balance: null, account_no: "hidden" },
  ],
  bank_transaction_processing_status: [
    { bank_transaction_id: "b", workflow_stage: "전표확인", resolution_id: "r" },
  ],
  expense_resolutions: [{ id: "r", evidence_status: "DEFICIENT" }],
};

function query(table: string) {
  const rows = data[table];
  return {
    select() {
      return this;
    },
    eq(field: string, value: string) {
      mock.filters(table, field, value);
      return this;
    },
    is() {
      return this;
    },
    gte() {
      return this;
    },
    lt() {
      return this;
    },
    in() {
      return this;
    },
    order() {
      return this;
    },
    range() {
      return this;
    },
    data: rows,
    error: null,
    count: rows.length,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.actor.mockResolvedValue({ organization_id: "org" });
  mock.from.mockImplementation(query);
});

it("enforces the bank workspace permission before reading", async () => {
  mock.actor.mockRejectedValueOnce(new Error("denied"));
  const source = dashboardCash(2026);
  expect(await Promise.all([source.flow, source.accounts])).toEqual([null, null]);
  expect(mock.actor).toHaveBeenCalledWith("READ");
  expect(mock.from).not.toHaveBeenCalled();
});
it("scopes all reads, uses Korea dates and sends only display fields", async () => {
  const source = dashboardCash(2026);
  expect((await source.flow)?.rows).toEqual([
    {
      date: "2026-01-01",
      accountId: "a",
      balanceAfter: 0,
      income: 2000,
      expense: 0,
      id: "b",
      page: 1,
      stage: "전표확인",
      resolution: "r",
      evidence: "DEFICIENT",
    },
  ]);
  expect(await source.accounts).toEqual([{ id: "a", name: "은행 · 운영", balance: null, synced: null }]);
  for (const table of Object.keys(data))
    expect(mock.filters).toHaveBeenCalledWith(table, "organization_id", "org");
  expect(mock.filters).toHaveBeenCalledWith("financial_activity_feed", "origin_type", "BANK_TRANSACTION");
});
it("keeps withdrawals on their bank dates regardless of later drafting or missing balances", async () => {
  const withdrawal = {
    ...bank, transacted_at: "2026-10-31T14:59:59Z", deposit_amount: 0, withdrawal_amount: 5000,
  };
  const pending = {
    ...withdrawal, activity_id: "c", source_record_id: "c", transacted_at: "2026-10-31T15:00:00Z",
    balance_amount: null, withdrawal_amount: 1000,
  };
  const tables: Record<string, unknown[]> = {
    financial_activity_feed: [pending, withdrawal],
    expense_resolutions: [{ id: "r", created_at: "2026-11-15T01:00:00Z", evidence_status: "NONE" }],
    bank_transaction_processing_status: [
      ...data.bank_transaction_processing_status,
      { bank_transaction_id: "c", workflow_stage: "결의서 작성 대기", resolution_id: null },
    ],
  };
  mock.from.mockImplementation((table: string) => {
    const rows = tables[table] ?? data[table];
    return { ...query(table), data: rows, count: rows.length };
  });
  expect((await dashboardCash(2026).flow)?.rows).toMatchObject([
    { date: "2026-11-01", expense: 1000, balanceAfter: null, stage: "결의서 작성 대기" },
    { date: "2026-10-31", expense: 5000, balanceAfter: 0, resolution: "r" },
  ]);
});
it("retains cash flow when processing status is unavailable", async () => {
  mock.from.mockImplementation((table: string) => {
    if (table === "bank_transaction_processing_status") throw new Error("unavailable");
    return query(table);
  });
  expect((await dashboardCash(2026).flow)?.rows[0]).toMatchObject({ income: 2000, stage: "상태 조회 불가" });
});
it("avoids double counting a repeated page", async () => {
  mock.from.mockImplementation((table: string) =>
    table === "financial_activity_feed" ? { ...query(table), count: 2 } : query(table),
  );
  expect(await dashboardCash(2026).flow).toBeNull();
});
