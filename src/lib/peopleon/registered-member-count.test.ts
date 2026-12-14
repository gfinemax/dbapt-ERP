import { expect, it, vi } from "vitest";
import { registeredMemberCount } from "./registered-member-count";

const fetchMembers = vi.hoisted(() => vi.fn());
const entries = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./members-table", () => ({ fetchPeopleOnMembersTable: fetchMembers }));
vi.mock("next/cache", () => ({
  unstable_cache: (read: (org: string) => Promise<unknown>) => async (org: string) => {
    if (!entries.has(org)) entries.set(org, await read(org));
    return entries.get(org);
  },
}));

it("coalesces simultaneous loads and caches only the aggregate per organization", async () => {
  fetchMembers
    .mockResolvedValueOnce({ pagination: { totalCount: 0 }, rows: [{ name: "private" }] })
    .mockResolvedValueOnce({ pagination: { totalCount: 12 } });
  const empty = { count: 0, refreshing: false };
  expect(await Promise.all([registeredMemberCount("a"), registeredMemberCount("a")])).toEqual([empty, empty]);
  expect(await registeredMemberCount("a")).toEqual(empty);
  expect(entries.get("a")).toEqual({ count: 0, readAt: expect.any(Number) });
  expect((await registeredMemberCount("b"))?.count).toBe(12);
  expect(fetchMembers).toHaveBeenCalledTimes(2);
});

it("does not cache errors or serve an indefinitely stale count", async () => {
  fetchMembers
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce({ pagination: { totalCount: 3 } });
  expect(await registeredMemberCount("c")).toBeUndefined();
  expect((await registeredMemberCount("c"))?.count).toBe(3);
  entries.set("c", { readAt: Date.now() - 300_000, count: 3 });
  expect(await registeredMemberCount("c")).toEqual({ count: 3, refreshing: true });
  entries.set("c", { readAt: Date.now() - 601_000, count: 3 });
  fetchMembers.mockResolvedValueOnce({ pagination: { totalCount: 5 } });
  expect((await registeredMemberCount("c"))?.count).toBe(5);
});
