"use server";

import { readManual } from "@/app/basic-info/operating-guide/reader";

export async function lookup(item: string, year: string) {
  const result = await readManual(year);
  const entry = result.entries.find(r=>r.title===item.replace(/\s*>\s*/g,">"));
  if (!entry || entry.year!==Number(year)) return null;
  const { purpose,examples,caution,proof } = entry.history[0] ?? entry.initial;
  return { purpose,examples,caution,proof, confirmed:entry.confirmed };
}
