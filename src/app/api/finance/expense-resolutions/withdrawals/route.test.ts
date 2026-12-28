import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), read: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: mocks.actor }));
vi.mock("@/features/finance/expense-pending-withdrawals", () => ({ readPendingWithdrawals: mocks.read }));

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
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("verified", Boolean(query), undefined, request.signal);
});

it("does not query transactions without expense access", async () => {
  mocks.actor.mockRejectedValueOnce(new Error("denied"));
  expect((await GET(new Request("https://example.test/?rows=1"))).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
});
