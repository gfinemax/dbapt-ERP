import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { expenseDb } from "@/features/finance/expense-authorization";
import type { Snapshot } from "./model";

export async function attendanceContext() {
  const member=await requireReimbursementIdentity();
  return {db:expenseDb().schema("finance"),args:{p_org:member.organization_id,p_actor:member.user_id}};
}
export async function readAttendance(ctx:Awaited<ReturnType<typeof attendanceContext>>,year:number,scope:"year"|"outings"|"widget"|"pay") {
  const {data,error}=await ctx.db.rpc("attendance_read",{...ctx.args,p_year:year,p_scope:scope});
  if(error) throw new Error("근태 자료를 불러오지 못했습니다.");
  if(!data) return null;
  if(!Number.isSafeInteger(data.version) || !Array.isArray(data.events) || !data.me) throw new Error("근태 응답을 확인하세요.");
  return data as Snapshot;
}
