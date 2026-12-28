import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { parseExpenseResolutionListRequest } from "./expense-resolution-list";
import { listExpenseResolutionPageFromSupabase } from "./expense-resolution-repository";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

const db = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: db }));

it.each(["same", "outside"])("starts target and page reads together and merges the %s target once", async target => {
  const reads: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const client = createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/expense_resolutions")) return Response.json([]);
      const detail = url.searchParams.get("id") === "eq." + target;
      reads.push(detail ? "detail" : "list");
      await blocked;
      const row = { resolution_data: expenseResolutionFixture({ id: detail ? target : "same", subject: detail ? "상세" : "목록" }) };
      return Response.json([row], { headers: { "content-range": "0-0/1" } });
    } },
  });
  db.mockReturnValue(client);
  const result = listExpenseResolutionPageFromSupabase({ ...parseExpenseResolutionListRequest({}), includeId: target }, {
    user_id: "user", organization_id: "org", active: true, display_name: "담당자", permissions: ["ADMIN"],
  });
  try {
    await vi.waitFor(() => expect(reads.sort()).toEqual(["detail", "list"]));
  } finally {
    release();
  }
  const page = await result;
  expect(page?.items.map(row => row.id)).toEqual(target === "same" ? ["same"] : ["outside", "same"]);
  expect(page?.items[0].subject).toBe("상세");
  expect(page?.pagination.total).toBe(1);
});
