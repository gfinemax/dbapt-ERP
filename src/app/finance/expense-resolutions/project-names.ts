"use server";

import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { normalizeExpenseProjectName, projectNameOptions } from "@/features/finance/expense-resolution-options";

export async function listExpenseProjectNames() {
  const actor = await requireExpenseActor();
  const db = expenseDb().schema("finance");
  const names = new Set<string>();
  // Seek by name so a project used on many resolutions only needs one page.
  const limit = 500;
  let after = "";
  for (;;) {
    const { data, error } = await db.from("expense_resolutions").select("project_name")
      .eq("organization_id", actor.organization_id).is("deleted_at", null)
      .gt("project_name", after).order("project_name").limit(limit);
    if (error) throw new Error("저장된 프로젝트 목록을 불러오지 못했습니다.");
    for (const row of data) {
      const name = normalizeExpenseProjectName(row.project_name);
      if (name && !projectNameOptions.includes(name)) names.add(name);
    }
    if (data.length < limit) break;
    after = data[data.length - 1].project_name;
  }
  return [...names];
}
