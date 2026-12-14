import { fetchPeopleOnMembersTable } from "./members-table";

// The PeopleON endpoint and key are server-wide. Retain only the aggregate.
let cached: { count: number; expires: number } | undefined;
let pending: Promise<number | undefined> | undefined;

export function registeredMemberCount() {
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.count);
  pending ??= fetchPeopleOnMembersTable({ page: "1", pageSize: "1", tier: "등기조합원" })
    .then(result => {
      const count = result?.pagination?.totalCount;
      if (typeof count === "number" && Number.isFinite(count)) {
        cached = { count, expires: Date.now() + 60_000 };
        return count;
      }
    })
    .catch(() => undefined)
    .finally(() => { pending = undefined; });
  return pending;
}
