import { beforeEach, expect, it, vi } from "vitest";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { GET, POST } from "./route";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), read: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: mocks.actor }));
vi.mock("@/features/finance/expense-pending-withdrawals", () => ({ readPendingWithdrawalPage: mocks.read }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue({ organization_id: "verified" });
  mocks.read.mockResolvedValue({ total: 3104, rows: [] });
});

it.each(["", "&rows=1"])("scopes the uncached read to the actor and passes cancellation %s", async query => {
  const request = new Request("https://example.test/?organization_id=other" + query);
  const response = await GET(request);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ total: 3104, rows: [] });
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("verified", Boolean(query), { page: 1, query: "", month: "" }, request.signal);
});

it("does not query transactions without expense access", async () => {
  mocks.actor.mockRejectedValueOnce(new FinanceAccessError("FORBIDDEN", "denied"));
  expect((await GET(new Request("https://example.test/?rows=1"))).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
});

function post(filter: object) {
  return new Request("https://example.test/", { method: "POST", body: JSON.stringify(filter) });
}

it("accepts bounded filters only and ignores client organization", async () => {
  const filter = { page: 3, month: "2026-11", query: "50,000" };
  const request = post({ ...filter, organization_id: "other" });
  expect((await POST(request)).status).toBe(200);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("verified", true, filter, request.signal);
  for (const bad of [{ page: 0 }, { page: 1.5 }, { month: "2026-13" }, { query: "x".repeat(151) }]) {
    expect((await POST(post({ ...filter, ...bad }))).status).toBe(400);
  }
  expect(mocks.read).toHaveBeenCalledTimes(1);
});

it("distinguishes expired login from service failure", async () => {
  mocks.actor.mockRejectedValueOnce(new FinanceAccessError("AUTH_REQUIRED", "expired"));
  expect((await GET(new Request("https://example.test/"))).status).toBe(401);
  mocks.read.mockRejectedValueOnce(new Error("private"));
  const response = await GET(new Request("https://example.test/"));
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
});
