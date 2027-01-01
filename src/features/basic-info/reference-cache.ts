import { unstable_cache } from "next/cache";
import { listAccountSubjectsFromSupabase } from "./account-subject-repository";
import { listBusinessPartnersFromSupabase } from "./business-partner-repository";
import { listOperatingExpenseDetails } from "@/features/finance/operating-budget-repository";

// Only editor and list choices may use these reads. Validators use the repositories directly.
// The organization and year are function arguments, so Next includes them in the cache key.
class MissingReferenceData extends Error {}

function referenceLoader<Args extends [string, ...number[]], Result>(
  tag: string, revalidate: number, read: (...args: Args) => Promise<Result>,
) {
  return (...args: Args) => {
    if (!args[0]) throw new Error("조합 정보가 필요합니다.");
    return unstable_cache(read, [tag, "v1"], { tags: [tag], revalidate })(...args);
  };
}

const subjects = referenceLoader("account-choices", 1800, async (organizationId: string) => {
  const result = await listAccountSubjectsFromSupabase(organizationId);
  if (!result) throw new MissingReferenceData();
  return result;
});

export async function accountChoices(organizationId: string) {
  try {
    return await subjects(organizationId);
  } catch (error) {
    if (error instanceof MissingReferenceData) return null;
    throw error;
  }
}

const names = referenceLoader("partner-names", 600, async (organizationId: string) => {
  const result = await listBusinessPartnersFromSupabase(organizationId);
  if (!result) throw new MissingReferenceData();
  return result.map(row => row.name);
});

export function partnerNames(organizationId: string) {
  return names(organizationId);
}

const details = referenceLoader("expense-choices", 600, (organizationId: string, year: number) =>
  listOperatingExpenseDetails(organizationId, year));

// A withdrawal or a draft can belong to an earlier fiscal year.
export const resolutionChoices = referenceLoader("expense-choices", 600, (organizationId: string) =>
  listOperatingExpenseDetails(organizationId, null));

export function expenseChoices(organizationId: string) {
  const year = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
  return details(organizationId, Number(year));
}
