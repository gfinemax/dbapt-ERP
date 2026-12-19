"use server";

import { revalidatePath } from "next/cache";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import type { Command, Overview, Resolution } from "./model";

async function context() {
  const member = await requireExpenseActor("ADMIN");
  return { db: expenseDb().schema("finance"), args: { p_org: member.organization_id, p_actor: member.user_id } };
}

export async function readOperatingPrint() {
  const member = await requireExpenseActor("READ");
  const { data, error } = await expenseDb().schema("finance").rpc("operating_print_2026", {
    p_org: member.organization_id, p_actor: member.user_id,
  });
  if (error || !Array.isArray(data) || !data.length) throw new Error("월별 예산을 확인할 수 없습니다.");
  return data as { label: string; basis: string; annual: number; months: number[] }[];
}

export async function readTransition() {
  const { db, args } = await context();
  const [overview, preview] = await Promise.all([
    db.rpc("operating_2026", { ...args, p_command: "READ" }),
    db.rpc("transition_resolutions_2026", args),
  ]);
  if (overview.error || preview.error || !overview.data?.chart || !Array.isArray(preview.data)) {
    throw new Error("2026년 예산 전환 DB 함수와 조회 권한을 확인해 주세요.");
  }
  return { overview: overview.data as Overview, rows: preview.data as Resolution[] };
}

export async function submitTransition(input: Command) {
  const { db, args } = await context();
  if (!["PREPARE", "APPROVE", "REJECT", "ACTIVATE", "TRANSFER"].includes(input.action)
    || (input.action !== "PREPARE" && input.confirmed !== true)) return { error: "적용 내용을 확인해 주세요." };
  if (input.action === "TRANSFER" && (!Array.isArray(input.changes) || !input.changes.length)) {
    return { error: "전환할 문서를 선택해 주세요." };
  }
  if (input.action === "APPROVE" || input.action === "REJECT") {
    try {
      const url = new URL(input.minutes);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error();
    } catch { return { error: "의사록의 HTTPS 주소를 입력해 주세요." }; }
  }
  const { data, error } = input.action === "TRANSFER"
    ? await db.rpc("transition_resolutions_2026", { ...args, p_changes: input.changes, p_reason: input.reason })
    : await db.rpc("operating_2026", { ...args, p_command: input.action, p_data: input });
  if (error) return { error: error.message };
  if (input.action === "TRANSFER" ? data?.count !== input.changes.length : !data?.ok) {
    return { error: "처리 결과를 확인하지 못했습니다. 새로고침 후 이력을 확인해 주세요." };
  }
  for (const path of ["/basic-info", "/approval", "/finance"]) revalidatePath(path, "layout");
  return { error: null };
}
