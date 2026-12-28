import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { countBankTransactionsByStatus } from "./bank-transaction-repository";

const client = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: client }));

it("reuses the exact list count only when the caller supplies a matching unfiltered page", async () => {
  const calls: URL[] = [];
  client.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      calls.push(url);
      const n = url.searchParams.get("classification_status") ? 2 : 10;
      return new Response(null, { headers: { "content-range": "*/" + n } });
    } },
  }));
  const page = Promise.resolve({ page: 1, pageSize: 50, rows: [], totalCount: 10, totalPages: 1 });
  const counts = await countBankTransactionsByStatus("org", {}, undefined, page);
  expect(counts).toMatchObject({ ALL: 10, UNREVIEWED: 2 });
  expect(calls).toHaveLength(5);
  expect(calls.every(url => url.searchParams.has("classification_status") && url.searchParams.get("organization_id") === "eq.org")).toBe(true);
  calls.length = 0;
  expect(await countBankTransactionsByStatus("org")).toEqual(counts);
  expect(calls).toHaveLength(6);
});
