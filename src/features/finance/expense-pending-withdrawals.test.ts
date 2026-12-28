import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { readPendingWithdrawalPage, readPendingWithdrawals, assertNoOtherBankResolution } from "./expense-pending-withdrawals";
import { loadBankExpenseDraftManifest } from "./bank-expense-draft-manifest-repository";

const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("./expense-authorization", () => ({
  expenseDb: mocks.db,
  requireExpenseActor: async () => ({ organization_id: "org" }),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.db }));

const source = { id: "dec", bank_account_id: "account", transacted_at: "2026-12-24T16:30:00Z",
  description: "인터넷", withdrawal_amount: "55000", resolution_status: "UNRESOLVED" };
const tables: Record<string, object[]> = {
  bank_transactions: [{ ...source, id: "linked" }, source, { ...source, id: "old", source_date: "2026-06-01" }],
  bank_transaction_processing_status: [{ bank_transaction_id: "dec" }, { bank_transaction_id: "old" }, { bank_transaction_id: "deposit" }],
  bank_accounts: [{ id: "account", bank_name: "은행", account_no: "123-456-0507" }],
  bank_expense_draft_manifest: ["2026-12-25", "2026-06-01"].map(date => ({
    bank_transaction_id: date, source_transaction_date: date, amount: "55000", eligibility: "HOLD",
  })),
};
const requests: URL[] = [];
beforeEach(() => {
  requests.length = 0;
  mocks.db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      requests.push(url);
      const rows = tables[url.pathname.split("/").at(-1)!]!;
      const offset = Number(url.searchParams.get("offset"));
      // Simulate an API cap below the requested page size.
      return Response.json(rows.slice(offset, offset + 1), { headers: { "content-range": `${offset}-${offset}/${rows.length}` } });
    } },
  }));
});

it("counts only waiting withdrawals across API pages and discloses only masked account numbers", async () => {
  expect(await readPendingWithdrawals("org", false)).toEqual({ total: 2, rows: [] });
  const pending = await readPendingWithdrawals("org", true);
  expect(pending.rows).toMatchObject([
    { id: "dec", sourceTransactionDate: "2026-12-25", withdrawalAmount: 55000, accountLabel: "은행 · 0507" },
    { id: "old", sourceTransactionDate: "2026-06-01" },
  ]);
  expect(JSON.stringify(pending)).not.toContain("123-456");
  expect(requests.every(url => url.searchParams.get("organization_id") === "eq.org")).toBe(true);
  const bank = requests.find(url => url.pathname.endsWith("/bank_transactions"))!.searchParams;
  expect(bank.get("withdrawal_amount")).toBe("gt.0");
  expect(bank.get("deposit_amount")).toBe("eq.0");
  expect(bank.get("classification_status")).toBe("neq.EXCLUDED");
  expect(bank.get("quick")).toBe("is.null");
  expect(bank.get("personal")).toBe("is.null");
  expect(requests.find(url => url.pathname.endsWith("/bank_transaction_processing_status"))!.searchParams.get("workflow_stage")).toBe("eq.결의서 작성 대기");
});

it("fails closed for a grouped draft if a source cannot be verified", async () => {
  await expect(assertNoOtherBankResolution("org", "resolution", ["dec", "unavailable"])).rejects.toThrow("연결 상태");
});

it("loads all manifest dates by default and only applies the requested date bounds", async () => {
  const rows = await loadBankExpenseDraftManifest();
  expect(rows.map(row => row.sourceTransactionDate)).toEqual(["2026-12-25", "2026-06-01"]);
  expect(requests.every(url => !url.searchParams.has("source_transaction_date"))).toBe(true);
  await loadBankExpenseDraftManifest({ from: "2026-12-01" });
  expect(requests.at(-1)?.searchParams.getAll("source_transaction_date")).toEqual(["gte.2026-12-01"]);
  await loadBankExpenseDraftManifest({ through: "2026-12-31" });
  expect(requests.at(-1)?.searchParams.getAll("source_transaction_date")).toEqual(["lte.2026-12-31"]);
});

it("uses the page RPC, falls back only for a missing migration and never masks other failures", async () => {
  const db = mocks.db();
  const signal = new AbortController().signal;
  const filter = { query: "55,000", month: "2026-06", page: 8 };
  const data = { total: 2, filteredTotal: 1, page: 1, rows: [{ id: "old" }] };
  const abortSignal = vi.fn().mockResolvedValueOnce({ data })
    .mockResolvedValueOnce({ error: { code: "42501" } })
    .mockResolvedValueOnce({ error: { code: "PGRST202" } });
  const rpc = vi.fn(() => ({ abortSignal }));
  mocks.db.mockReturnValue({ schema: () => ({ rpc }) });
  expect(await readPendingWithdrawalPage("org", true, filter, signal)).toEqual(data);
  expect(rpc).toHaveBeenCalledWith("pending_withdrawal_page", {
    p_org: "org", p_rows: true, p_page: 8, p_search: "55000", p_month: "2026-06",
  });
  await expect(readPendingWithdrawalPage("org", true, filter, signal)).rejects.toThrow();
  expect(requests).toHaveLength(0);
  mocks.db.mockReturnValueOnce({ schema: () => ({ rpc }) }).mockReturnValue(db);
  expect(await readPendingWithdrawalPage("org", true, filter, signal)).toMatchObject(data);
});
