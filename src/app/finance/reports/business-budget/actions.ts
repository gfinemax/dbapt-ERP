"use server";

import { meetings, nameOf, type Expected } from "./model";
import { projectBudgetLabel } from "@/features/finance/expense-project";
import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { businessBudgetOrganization } from "@/features/finance/incidental-funding";

const reportPath = "/finance/reports/business-budget";

async function admin() {
  const actor = await requireExpenseActor("ADMIN");
  if (actor.organization_id !== businessBudgetOrganization) throw new Error("사업비 관리 권한을 확인해 주세요.");
  return { p_org: actor.organization_id, p_actor: actor.user_id };
}

export async function changeTarget(input: {
  project: string;
  revision: number;
  amount: string | null;
  note: string;
}) {
  const actor = await admin();
  const name = nameOf(input.project);
  if (
    !name ||
    (/^\d{4}년?\s*/.test(input.project.trim()) &&
      !input.project.trim().startsWith("2026") &&
      name !== input.project.trim()) ||
    name.length > 100 ||
    input.note.length > 300 ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0 ||
    projectBudgetLabel({ projectName: name, actualExpenseDate: "2026-01-01" }) !== "사업비 › 부대비용" ||
    (input.amount === null
      ? !input.revision
      : !/^\d{1,10}$/.test(input.amount) || Number(input.amount) > 1_000_000_000)
  )
    return { error: "부대비용 프로젝트와 목표예산을 확인해 주세요. 한도는 10억 원입니다." };
  const { data, error } = await expenseDb()
    .schema("finance")
    .rpc("save_project_budget_target", {
      ...actor,
      p_project: name,
      p_revision: input.revision,
      p_amount: input.amount === null ? null : Number(input.amount),
      p_note: input.note.trim(),
    });
  if (error || data !== input.revision + 1)
    return { error: "목표예산이 변경됐거나 저장할 수 없습니다. 새로고침하고 이력을 확인해 주세요." };
  revalidatePath(reportPath);
  return { message: name + (input.amount === null ? " 목표예산을 해제했습니다." : " 목표예산을 저장했습니다.") };
}

export async function classifyMeetings(project: string, rows: Expected[]) {
  const actor = await admin();
  if (
    !meetings.includes(project) ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 100 ||
    rows.some(
      (r) =>
        !r.id || !Number.isInteger(r.version) || !r.updatedAt || !Number.isSafeInteger(r.amount) || r.amount <= 0,
    ) ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    return { error: "선택한 문서를 다시 확인해 주세요." };
  const { data, error } = await expenseDb()
    .schema("finance")
    .rpc("classify_meeting_drafts", {
      ...actor,
      p_project: project,
      p_expected: rows.map(({ id, version, updatedAt, amount }) => ({ id, version, updatedAt, amount })),
    });
  if (error || data !== rows.length)
    return { error: "일괄 분류 결과를 확인하지 못했습니다. 새로고침하고 이력을 확인해 주세요." };
  for (const path of [reportPath, "/finance/expense-resolutions", "/approval/inbox", "/finance/reports"])
    revalidatePath(path);
  return { message: project + "에 " + data + "건을 반영했습니다." };
}

export async function confirmExternalFunding(revision: number, _previous: string, form: FormData) {
  const actor = await admin();
  const raw = String(form.get("amount") ?? "").trim();
  const basis = String(form.get("basis") ?? "").trim();
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !/^\d{1,10}$/.test(raw) ||
    Number(raw) > 1_000_000_000 ||
    !basis ||
    basis.length > 500 ||
    form.get("confirmed") !== "on"
  ) {
    return "배정·사용액을 원 단위로 입력하고 확인 근거와 중복 제외 여부를 확인해 주세요.";
  }
  const { data, error } = await expenseDb()
    .schema("finance")
    .rpc("confirm_project_external_amount", {
      ...actor,
      p_revision: revision,
      p_amount: Number(raw),
      p_basis: basis,
    });
  if (error || data !== revision + 1)
    return "기존 확인액 또는 배정 내역이 변경됐습니다. 새로고침하고 다시 확인해 주세요.";
  revalidatePath("/finance/reports/business-budget");
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/approval/inbox");
  return "외부 배정·사용액을 확인했습니다.";
}
