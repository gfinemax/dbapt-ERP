"use server";

import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { normalizeExpenseProjectName } from "@/features/finance/expense-resolution-options";
import { expenseProject, standardProject } from "@/features/finance/expense-project";

export async function listExpenseProjectNames(forFilter = false) {
  const actor = await requireExpenseActor();
  const db = expenseDb().schema("finance");
  const names = new Set<string>();
  const limit = 500;
  // A single stored project (including null) can resolve to different names across years and pages.
  if (forFilter) {
    for (let start = 0; ; start += limit) {
      const { data, error } = await db.from("expense_resolutions")
        .select("projectName:project_name,actualExpenseDate:actual_expense_date,plannedPaymentDate:resolution_data->>plannedPaymentDate,createdAt:resolution_data->>createdAt,expenseType:resolution_data->>expenseType,subject,reason:resolution_data->>reason")
        .eq("organization_id", actor.organization_id).is("deleted_at", null)
        .order("id").range(start, start + limit - 1);
      if (error) throw new Error("저장된 프로젝트 목록을 불러오지 못했습니다.");
      for (const row of data) {
        const name = expenseProject(row);
        if (name) names.add(name);
      }
      if (data.length < limit) return [...names].sort((a, b) => a.localeCompare(b, "ko-KR"));
    }
  }
  // Editors supply annual options for their own expense date. Seek by name for custom projects.
  let after = "";
  for (;;) {
    const { data, error } = await db.from("expense_resolutions").select("project_name")
      .eq("organization_id", actor.organization_id).is("deleted_at", null)
      .gt("project_name", after).order("project_name").limit(limit);
    if (error) throw new Error("저장된 프로젝트 목록을 불러오지 못했습니다.");
    for (const row of data) {
      const name = normalizeExpenseProjectName(row.project_name);
      if (name && !standardProject(name)) names.add(name);
    }
    if (data.length < limit) break;
    after = data[data.length - 1].project_name;
  }
  return [...names];
}
