"use server";

import { current, findEntry, needsReview } from "@/app/basic-info/operating-guide/model";
import { readManual } from "@/app/basic-info/operating-guide/reader";

export async function lookup(item: string, year: string, id?:string) {
  const result = await readManual(year);
  const entry = findEntry(result.entries,item,id);
  if (!entry || entry.standalone || entry.year!==Number(year)) return null;
  const { purpose,examples,caution,proof } = current(entry);
  return { purpose,examples,caution,proof, title:entry.title, id:entry.id, accounts:entry.accounts, rules:entry.rules, confirmed:!needsReview(entry) };
}
