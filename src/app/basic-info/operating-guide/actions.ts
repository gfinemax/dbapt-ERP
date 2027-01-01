"use server";

import { revalidatePath } from "next/cache";
import { requireExpenseActor, expenseDb } from "@/features/finance/expense-authorization";
import { parseEdit } from "./model";

export async function saveGuide(_previous: string, form: FormData) {
  const editor = await requireExpenseActor("ADMIN");
  const input = parseEdit(form);
  if (!input) return "모든 설명과 변경 사유를 입력하고 길이를 확인하세요.";
  const db = expenseDb();
  const org = editor.organization_id;
  const budget = await db.schema("approval").from("budgets").select("id")
    .eq("organization_id", org).eq("id", input.id).not("budget_code", "is", null).maybeSingle();
  if (budget.error || !budget.data) return "수정할 예산항목을 확인할 수 없습니다.";
  const records = db.schema("finance").from("operating_guide_revisions");
  const latest = await records.select("revision").eq("organization_id", org).eq("budget_id", input.id)
    .order("revision", { ascending: false }).limit(1).maybeSingle();
  const conflict = "다른 관리자가 먼저 저장했습니다. 새로고침 후 최신 설명을 확인하세요.";
  if (latest.error) return "변경 이력을 확인하지 못했습니다. 다시 시도하세요.";
  if ((latest.data?.revision ?? 0) !== input.revision) return conflict;
  const { error } = await records.insert({
    ...input.content, organization_id: org, budget_id: input.id, reason: input.reason,
    author_id: editor.user_id, author_name: editor.display_name, revision: input.revision + 1,
  });
  if (error) return error.code === "23505" ? conflict : "저장하지 못했습니다. 다시 시도하세요.";
  revalidatePath("/basic-info/operating-guide");
  return "saved";
}
