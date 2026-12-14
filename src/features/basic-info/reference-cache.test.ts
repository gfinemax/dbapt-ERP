import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountChoices, expenseChoices, partnerNames } from "./reference-cache";

const stores = vi.hoisted(() => ({
  entries: new Map<string, unknown>(),
  accounts: vi.fn(), details: vi.fn(), partners: vi.fn(),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (read: (...args: unknown[]) => Promise<unknown>, keys: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([keys, args]);
      if (!stores.entries.has(key)) stores.entries.set(key, await read(...args));
      return stores.entries.get(key);
    },
}));
vi.mock("./account-subject-repository", () => ({ listAccountSubjectsFromSupabase: stores.accounts }));
vi.mock("./business-partner-repository", () => ({ listBusinessPartnersFromSupabase: stores.partners }));
vi.mock("@/features/finance/operating-budget-repository", () => ({ listOperatingExpenseDetails: stores.details }));

describe("reference choices", () => {
  beforeEach(() => {
    stores.entries.clear();
    vi.resetAllMocks();
  });

  it("isolates organizations, retries a failed read and rejects an empty scope", async () => {
    stores.accounts.mockResolvedValueOnce(null).mockResolvedValueOnce(["one"]).mockResolvedValueOnce(["two"]);
    expect(await accountChoices("a")).toBeNull();
    expect(await accountChoices("a")).toEqual(["one"]);
    expect(await accountChoices("b")).toEqual(["two"]);
    expect(await accountChoices("a")).toEqual(["one"]);
    await expect(accountChoices("")).rejects.toThrow("조합");
    expect(stores.accounts).toHaveBeenCalledTimes(3);
  });

  it("retains only names and separates fiscal years at Seoul midnight", async () => {
    stores.partners.mockResolvedValue([{ name: "거래처", registrationNo: "private" }]);
    expect(await partnerNames("org")).toEqual(["거래처"]);
    expect([...stores.entries.values()]).toEqual([["거래처"]]);
    vi.useFakeTimers();
    try {
      stores.details.mockResolvedValue([]);
      vi.setSystemTime(new Date("2026-12-31T14:59:00Z"));
      await expenseChoices("org");
      vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
      await expenseChoices("org");
      expect(stores.details.mock.calls).toEqual([["org", 2026], ["org", 2027]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
