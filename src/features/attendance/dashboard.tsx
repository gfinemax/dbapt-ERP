import Link from "next/link";
import {attendanceContext,readAttendance} from "./repository";
import {ClockCard} from "./clock-card";
import {koreaDate} from "@/features/finance/reimbursement-domain";

export async function personalAttendance() {
  const data=await attendanceContext().then(ctx=>readAttendance(ctx,Number(koreaDate().slice(0,4)),"widget")).catch(()=>undefined);
  if(data===undefined) return <Link href="/attendance" className="text-sm text-slate-700">내 근태 열기 →</Link>;
  if(!data) return null;
  return <ClockCard key={data.me} data={data} home/>;
}
