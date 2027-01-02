import Link from "next/link";
import {attendanceContext,readAttendance} from "./repository";
import {reminders} from "./model";
import {koreaDate} from "@/features/finance/reimbursement-domain";

export async function inboxReminder() {
  const data=await attendanceContext().then(ctx=>readAttendance(ctx,Number(koreaDate().slice(0,4)),"widget")).catch(()=>null);
  if(!data) return null;
  const missing=reminders(data);
  return missing.length?<Link href={"/attendance?day="+missing[0].day} className="block rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
    내 근태 · 최근 31일 누락 {missing.length}건　본인만 확인 →</Link>:null;
}
