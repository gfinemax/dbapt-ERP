"use server";

import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { businessBudgetOrganization } from "@/features/finance/incidental-funding";

export async function confirmExternalFunding(revision: number, _previous: string, form: FormData) {
  const actor = await requireExpenseActor("ADMIN");
  if (actor.organization_id !== businessBudgetOrganization) throw new Error("사업비 관리 권한을 확인해 주세요.");
  const raw = String(form.get("amount") ?? "").trim();
  const basis = String(form.get("basis") ?? "").trim();
  if (!Number.isSafeInteger(revision) || revision < 0 || !/^\d{1,10}$/.test(raw) || Number(raw) > 1_000_000_000
    || !basis || basis.length > 500 || form.get("confirmed") !== "on") {
    return "배정·사용액을 원 단위로 입력하고 확인 근거와 중복 제외 여부를 확인해 주세요.";
  }
  const { data, error } = await expenseDb().schema("finance").rpc("confirm_project_external_amount", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_revision: revision, p_amount: Number(raw), p_basis: basis,
  });
  if (error || data !== revision + 1) return "기존 확인액 또는 배정 내역이 변경됐습니다. 새로고침하고 다시 확인해 주세요.";
  revalidatePath("/finance/reports/business-budget");
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/approval/inbox");
  return "외부 배정·사용액을 확인했습니다.";
}
