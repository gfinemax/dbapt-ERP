import { expect, it, vi } from "vitest";
import { registeredMemberCount } from "./registered-member-count";

const fetchMembers = vi.hoisted(() => vi.fn());
vi.mock("./members-table", () => ({ fetchPeopleOnMembersTable: fetchMembers }));

it("coalesces simultaneous loads, expires counts and retries failures", async () => {
  vi.useFakeTimers();
  try {
    fetchMembers.mockResolvedValueOnce({ pagination: { totalCount: 0 } })
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ pagination: { totalCount: 12 } });
    expect(await Promise.all([registeredMemberCount(), registeredMemberCount()])).toEqual([0, 0]);
    expect(await registeredMemberCount()).toBe(0);
    expect(fetchMembers).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_001);
    expect(await registeredMemberCount()).toBeUndefined();
    expect(await registeredMemberCount()).toBe(12);
    expect(fetchMembers).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
