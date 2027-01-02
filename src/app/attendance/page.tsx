import {attendanceContext,readAttendance} from "@/features/attendance/repository";
import {dates,todayOf} from "@/features/attendance/model";
import {ATTENDANCE_START, FIRST_MONTH} from "@/features/attendance/holidays";
import {Workspace} from "@/features/attendance/workspace";
import {ErpShell} from "@/components/erp-shell";
import {koreaDate} from "@/features/finance/reimbursement-domain";
import {ReimbursementLogin} from "@/features/finance/reimbursement-login";

export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{day?:string;tab?:string}>}) {
  const {day,tab}=await searchParams;
  const requested=typeof day==="string" && /^20\d\d-(0[1-9]|1[0-2])-\d\d$/.test(day) && day>=FIRST_MONTH+"-01" && dates(day.slice(0,7)).includes(day)?day:null;
  let context;
  try {context=await attendanceContext();}
  catch {return <ReimbursementLogin title="내 근태" description="본인 ERP 계정으로 로그인하세요."/>;}
  const data=await readAttendance(context,Number((requested??koreaDate()).slice(0,4)),"year").catch(()=>undefined);
  if(!data) return <ErpShell activeLabel="회계·자금" activeWorkspaceLabel="인사·급여" activeDetailLabel="내 근태">
    <div role="alert" className="rounded-xl bg-white p-6">{data===null?"활성 사원과 연결된 계정에서만 출퇴근할 수 있습니다.":"내 근태 저장소를 확인할 수 없습니다. 잠시 후 새로고침해 주세요."}</div>
  </ErpShell>;
  const selected=requested??todayOf(data);
  return <Workspace key={data.me+selected+tab} data={data} day={selected} tab={selected>=ATTENDANCE_START && (tab==="leave" || tab==="close")?tab:"days"}/>;
}
