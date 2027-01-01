import { FinanceAccessError } from "./finance-access-error";
import { cookies } from "next/headers";
import { cache } from "react";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { ReimbursementMember } from "./reimbursement-domain";

export const reimbursementCookie = "erp-reimbursement-access";
const loadReimbursementIdentity = cache(async (): Promise<ReimbursementMember | null> => {
  const token = (await cookies()).get(reimbursementCookie)?.value;
  if (!token) return null;
  const db = getSupabaseServerClient();
  if (!db) throw new Error("저장소가 설정되지 않았습니다.");
  // getUser validates with Auth on every call. Never accept actor IDs from a form.
  let { data, error } = await db.auth.getUser(token);
  // Retry transient failures only. A rejected session needs a new login.
  if (error && (!error.status || error.status === 408 || error.status >= 500)) {
    ({ data, error } = await db.auth.getUser(token));
  }
  if (error && ![400, 401, 403].includes(error.status ?? 0)) {
    throw new FinanceAccessError("UNAVAILABLE", "계정 확인 서비스에 연결하지 못했습니다. 다시 시도해 주세요.");
  }
  if (error || !data.user) return null;
  const userId = data.user.id;
  const readMember = (columns: string) => db.schema("finance").from("reimbursement_members")
    .select(columns).eq("user_id", userId).eq("active", true).limit(2);
  const columns = "organization_id,user_id,display_name,permissions,active";
  let { data: member, error: memberError } = await readMember(columns + ",expense_writer_route");
  // Keep sign-in available while PostgREST reloads its computed field.
  if (memberError && ["42703","PGRST204"].includes(memberError.code)) {
    ({ data: member, error: memberError } = await readMember(columns));
  }
  if (memberError) throw new Error("정산 권한을 확인하지 못했습니다.");
  if (member?.length !== 1) throw new FinanceAccessError("FORBIDDEN", "활성 조합 정산 권한이 지정되지 않았거나 중복되어 있습니다. 관리자에게 확인해주세요.");
  return member[0] as unknown as ReimbursementMember;
});
export async function reimbursementIdentity(): Promise<ReimbursementMember | null> {
  return loadReimbursementIdentity();
}
export async function requireReimbursementIdentity() {
  const member = await reimbursementIdentity();
  if (!member) throw new FinanceAccessError("AUTH_REQUIRED", "정산 업무 로그인이 필요합니다.");
  return member;
}
