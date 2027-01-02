"use server";

import { revalidatePath } from "next/cache";
import { attendanceContext, readAttendance } from "@/features/attendance/repository";
import { AttendanceIssue, prepareBatch } from "@/features/attendance/commands";
import { monthState, time, type Command } from "@/features/attendance/model";

export async function recordAttendance(me:string,version:number,commands:Command[]) {
  try {
    if (!Array.isArray(commands) || !commands.length || JSON.stringify(commands).length>16000 ||
      typeof commands[0]?.day!=="string" || !Number.isSafeInteger(version)) throw new AttendanceIssue("입력 내용을 확인하세요.");
    const year=Number(commands[0].day.slice(0,4));
    if(!Number.isInteger(year) || year<2027 || year>2099) throw new AttendanceIssue("기록 연도를 확인하세요.");
    const ctx=await attendanceContext();
    const s=await readAttendance(ctx,year,"year");
    if(!s || s.me!==me || s.version!==version) throw new AttendanceIssue("계정이나 근태 기록이 변경됐습니다. 새로고침 후 확인하세요.");
    const rows=prepareBatch(s,commands);
    const {data,error}=await ctx.db.rpc("attendance_append",{...ctx.args,p_version:version,p_rows:rows});
    if(error?.code==="P0001") throw new AttendanceIssue(error.message);
    if(error || !Number.isSafeInteger(data)) throw new Error();
    revalidatePath("/attendance");
    return {ok:true,message:"내 근태에 저장했습니다."};
  } catch(e) {
    return {ok:false,message:e instanceof AttendanceIssue?e.message:"저장 결과를 확인할 수 없습니다. 새로고침 후 내 기록을 확인하세요."};
  }
}

export async function myOutings(day:string) {
  if(!/^20\d\d-\d\d-\d\d$/.test(day)) return [];
  const s=await readAttendance(await attendanceContext(),Number(day.slice(0,4)),"outings");
  return s?.events.filter(e=>e.day===day && e.op==="field").map(e=>({
    seq:e.seq,label:e.day+" "+time(e.at)+" · "+e.detail.reason,
  }))??[];
}

export async function myAttendanceSummary(person:string,month:string) {
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return null;
  const s=await readAttendance(await attendanceContext(),Number(month.slice(0,4)),"pay");
  if(!s || person!==s.me) return null;
  return monthState(s,month)??null;
}
