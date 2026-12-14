import { unstable_cache } from "next/cache";
import { fetchPeopleOnMembersTable } from "./members-table";

type Snapshot = { count: number; readAt: number };
const pending = new Map<string, Promise<Snapshot>>();

function readCount(org: string) {
  const active = pending.get(org);
  if (active) return active;
  const request = fetchPeopleOnMembersTable({ page: "1", pageSize: "1", tier: "등기조합원" })
    .then((result) => {
      const count = result?.pagination?.totalCount;
      if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
        throw new Error("Missing peopleON registered member total");
      }
      return { count, readAt: Date.now() };
    })
    .finally(() => pending.delete(org));
  pending.set(org, request);
  return request;
}

// Only the aggregate leaves the uncached peopleON request. Never persist member rows.
const refreshSeconds = 240;
const cachedCount = unstable_cache(readCount, ["registered-members-v1"], { revalidate: refreshSeconds });

export async function registeredMemberCount(org: string) {
  if (!org) return undefined;
  try {
    const result = await cachedCount(org);
    // Next can serve stale data while refreshing. Do not display an old snapshot
    // after long idle periods or repeated revalidation failures.
    const snapshot = Date.now() - result.readAt < 600_000 ? result : await readCount(org);
    return { count: snapshot.count, refreshing: Date.now() - snapshot.readAt >= refreshSeconds * 1000 };
  } catch {
    return undefined;
  }
}
