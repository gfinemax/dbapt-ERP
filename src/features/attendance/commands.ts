import { ATTENDANCE_START } from "./holidays";
import {actions, balance, clock, dates, dayView, leave, minutes, monthReport, monthState, punches, time, todayOf, visits,
  type Command, type Op, type Snapshot} from "./model";

export class AttendanceIssue extends Error {}
function check(ok:unknown,msg:string): asserts ok {
  if(!ok) throw new AttendanceIssue(msg);
}
function validHour(v?:string): v is string {
  return typeof v==="string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}
function short(v?:string) {
  check(v===undefined || (typeof v==="string" && v.length<=160),"메모는 160자 이내로 입력하세요.");
  return v?.trim()??"";
}
export function prepare(s:Snapshot,cmd:Command):Command[] {
  const {op,day,detail:d}=cmd;
  const today=todayOf(s), month=day.slice(0,7);
  check(typeof op==="string" && Object.hasOwn(actions,op) && d && typeof d==="object","요청을 확인하세요.");
  check(/^20\d\d-(0[1-9]|1[0-2])-\d\d$/.test(day) && dates(month).includes(day) && day>=ATTENDANCE_START,"날짜를 확인하세요.");
  const closed=monthState(s,month);
  check(op==="unlock"?closed:!closed,"월 마감 상태를 확인하세요.");
  const row=dayView(s,day);
  const reason=short(d.reason);
  const save=(detail:Command["detail"],kind:Op=op):Command[]=>[{day,op:kind,detail}];

  if (punches.includes(op)) {
    check(day===today,"날짜가 바뀌었습니다. 새로고침 후 다시 기록하세요.");
    check(!row.adjustment,"직접 정정한 날입니다. 실제 시간은 내 근태에서 수정하세요.");
    check(!row.off || row.off.endsWith("반차"),"하루 휴가를 취소하고 출근하세요.");
    const can:Record<string,string[]>={전:["in","field"],퇴근:["in","field"],사무실:["field","pause","out"],
      외근:["office","pause","out"],휴게:["resume","out"]};
    check(can[row.state].includes(op),"현재 근무 상태가 바뀌었습니다. 내 기록을 확인하세요.");
    if(op==="field") {
      check(d.type && visits.includes(d.type),"외근 업무를 선택하세요.");
      check(d.type!=="기타" || reason,"기타 업무 내용을 입력하세요.");
      return save({type:d.type,reason:reason || d.type});
    }
    return save({});
  }
  if(op==="plan" || op==="flex"){
    check(day>=today,"지난 일정은 변경할 수 없습니다. 직접 정정을 이용하세요.");
    if(op==="flex" && d.type==="휴무"){
      check(!row.off,"휴가를 취소한 후 휴무일로 변경하세요.");
      return save({type:"휴무"});
    }
    check(validHour(d.start) && validHour(d.lunch),"시작 및 휴게 시각을 입력하세요.");
    const start=minutes(d.start), lunch=minutes(d.lunch);
    check(start+540<1440 && lunch>=start && lunch+60<=start+540,"같은 날 안에서 9시간 근무표와 휴게 1시간을 설정하세요.");
    return save({type:"근무",start:d.start,lunch:d.lunch,back:clock(lunch+60),end:clock(start+540)});
  }
  if(op==="grant"){
    check(Number.isInteger((d.days??NaN)*2) && typeof d.days==="number" && d.days>=0 && d.days<=366,"연차 기준 일수는 0.5일 단위로 입력하세요.");
    return save({days:d.days});
  }
  if(op==="leave"){
    check(d.type && leave.includes(d.type) && !row.off && row.plan.active,"근무일을 선택하고 기존 휴가를 확인하세요.");
    check(d.type.endsWith("반차") || !row.start,"출퇴근 기록이 있는 날에는 반차만 기록할 수 있습니다.");
    return save({type:d.type,reason});
  }
  if(op==="cancel"){
    check(row.off,"취소할 휴가가 없습니다.");
    return save({reason});
  }
  if(op==="correct"){
    check(day<=today && validHour(d.start) && validHour(d.end),"실제 출근·퇴근 시각을 확인하세요.");
    check(day<today || d.end<=time(s.now),"아직 지나지 않은 퇴근 시각입니다.");
    check(!row.off || row.off.endsWith("반차"),"하루 휴가를 먼저 취소하세요.");
    check(typeof d.rest==="number" && Number.isInteger(d.rest) && d.rest>=0 && minutes(d.end)-minutes(d.start)>d.rest,"출퇴근 시각과 휴게시간을 확인하세요.");
    check(reason,"정정 사유를 입력하세요.");
    return save({start:d.start,end:d.end,rest:d.rest,reason});
  }
  check(day===month+"-01","마감할 월을 확인하세요.");
  if(op==="unlock"){
    check(reason,"마감 해제 사유를 입력하세요.");
    return save({reason});
  }
  check(op==="lock" && month<today.slice(0,7),"지난달까지 마감할 수 있습니다.");
  const {summary}=monthReport(s,month);
  check(!summary.missing,"누락된 출퇴근 기록을 먼저 확인하세요.");
  check(summary.worked || summary.used || s.events.some(e=>e.day.startsWith(month) && e.op==="leave"),"마감할 기록이 없습니다.");
  return save({summary});
}

export function prepareBatch(s:Snapshot, commands:Command[]) {
  check(commands.length>0 && commands.length<=31,"한 번에 1~31일을 선택하세요.");
  if(commands.length>1) check(commands.every(c=>c.op==="leave" && c.day.startsWith(commands[0].day.slice(0,7)))
    && new Set(commands.map(c=>c.day)).size===commands.length,"한 달 안에서 휴가 날짜를 확인하세요.");
  const rows=commands.flatMap(c=>prepare(s,c));
  if(rows.some(r=>r.op==="leave" || r.op==="grant")){
    const events=rows.map((r,i)=>({...r,seq:s.version+1+i,at:s.now}));
    const rest=balance({...s,events:[...s.events,...events]},commands[0].day.slice(0,4)).remaining;
    check(rest===undefined || rest>=0,"입력한 연차 기준 일수를 초과합니다. 남은 일수를 확인하세요.");
  }
  return rows;
}
