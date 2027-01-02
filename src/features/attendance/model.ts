import { ATTENDANCE_START, koreanHoliday } from "./holidays";

export const actions = {
  in:"출근", field:"외근", office:"사무실 복귀", pause:"휴게 시작", resume:"근무 재개", out:"퇴근",
  correct:"직접 정정", leave:"휴가 기록", cancel:"휴가 취소", plan:"기본 근무표", flex:"하루 일정", grant:"연차 기준",
  lock:"월 마감", unlock:"마감 해제",
};
export const visits = ["관공서 업무","은행·금융기관","토지주·현장 방문","조합원 상담","협력업체 미팅","총회 준비·참석","출장","기타"];
export const leave = ["연차","오전 반차","오후 반차","병가","경조휴가","기타 휴무"];
export const punches = ["in","field","office","pause","resume","out"];
export type Op = keyof typeof actions;
export type Detail = {
  reason?:string; type?:string; start?:string; end?:string; lunch?:string; back?:string;
  rest?:number; days?:number; summary?: Summary;
};
export type Command = {op:Op; day:string; detail:Detail};
export type Event = Command & {seq:number; at:string};
export type Snapshot = {version:number; me:string; name:string; start:string; now:string; events:Event[]};
export type Summary = {worked:number; expected:number; actual:number; accepted:number; extra:number; used:number; missing:number};
export const kst = (date:string) => new Date(Date.parse(date)+9*3600000).toISOString();
export const time = (date:string) => kst(date).slice(11,16);
export const minutes = (value:string) => Number(value.slice(0,2))*60+Number(value.slice(3,5));
export const duration = (n:number) => Math.floor(n/60)+"시간 "+n%60+"분";
export const two = (n:number) => String(n).padStart(2,"0");
export const clock = (n:number) => two(Math.floor(n/60))+":"+two(n%60);
export const todayOf = (s:Snapshot) => kst(s.now).slice(0,10);
export function dates(month:string) {
  const size = new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(-2)),0)).getUTCDate();
  return Array.from({length:size},(_,i)=>month+"-"+two(i+1));
}
const cost = (kind:string) => kind==="연차"?1:kind.endsWith("반차")?0.5:0;
export function balance(s:Snapshot,year:string) {
  const events = s.events.filter(e=>e.day.startsWith(year));
  const granted = events.findLast(e=>e.op==="grant")?.detail.days;
  const usage = new Map<string,number>();
  for (const e of events) {
    if (e.op==="leave" || e.op==="cancel") usage.set(e.day,cost(e.detail.type??""));
  }
  const used = [...usage.values()].reduce((a,b)=>a+b,0);
  return {granted,used,remaining:granted===undefined?undefined:granted-used};
}
export function monthState(s:Snapshot,month:string) {
  const lock = s.events.findLast(e=>e.day.startsWith(month) && (e.op==="lock" || e.op==="unlock"));
  return lock?.op==="lock"?lock.detail.summary:undefined;
}

export function planFor(s:Snapshot,day:string) {
  const base=s.events.filter(e=>e.op==="plan" && e.day<=day)
    .reduce<Event|undefined>((p,e)=>!p || p.day<=e.day?e:p,undefined);
  const override=s.events.findLast(e=>e.op==="flex" && e.day===day);
  const holiday=koreanHoliday(day);
  const active=override ? override.detail.type==="근무" : !holiday && ![0,6].includes(new Date(day).getUTCDay());
  const start=override?.detail.start ?? base?.detail.start ?? s.start;
  const lunch=override?.detail.lunch ?? base?.detail.lunch ?? "12:00";
  return {active,holiday,start,lunch,back:clock(minutes(lunch)+60),end:clock(minutes(start)+540)};
}
type Segment = [number, number];
const overlap = ([a,b]:Segment,[c,d]:Segment)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const total = (items:Segment[])=>items.reduce((n,[a,b])=>n+b-a,0);

export function dayView(s:Snapshot,day:string) {
  const today=todayOf(s);
  const events=s.events.filter(e=>e.day===day);
  const raw=events.filter(e=>punches.includes(e.op));
  const plan=planFor(s,day);
  const off=events.findLast(e=>e.op==="leave" || e.op==="cancel")?.detail.type??"";
  const half=off.endsWith("반차");
  const expected=day>=ATTENDANCE_START && plan.active ? (off ? (half?240:0) : 480) : 0;
  const segments:Segment[]=[];
  let state:"전"|"사무실"|"외근"|"휴게"|"퇴근"="전";
  let previous:"사무실"|"외근"="사무실";
  let since=0;
  for (const e of raw) {
    const t=minutes(time(e.at));
    if(state==="사무실" || state==="외근") {segments.push([since,t]); previous=state;}
    if(e.op==="pause") state="휴게";
    else if(e.op==="resume") state=previous;
    else if(e.op==="out") state="퇴근";
    else if(e.op==="field") state="외근";
    else state="사무실";
    since=t;
  }
  const open=state!=="전" && state!=="퇴근";
  if (open && state!=="휴게" && day===today) segments.push([since,minutes(time(s.now))]);
  const adjustment=events.findLast(e=>e.op==="correct")?.detail;
  const start=adjustment?.start ?? (raw.length?time(raw[0].at):"");
  const end=adjustment?.end ?? (state==="퇴근"?time(raw.at(-1)!.at):"");
  const lunch:Segment=[minutes(plan.lunch),minutes(plan.back)];
  const actual=adjustment ? minutes(end)-minutes(start)-adjustment.rest! :
    total(segments)-segments.reduce((n,p)=>n+overlap(p,lunch),0);
  const rest=start && end?minutes(end)-minutes(start)-actual:0;
  const problem=day<today && !end ? start?"퇴근 누락":expected?"출근 누락":"" : "";
  const working=open && !adjustment;
  const label=problem || (working?state:adjustment?"정정 완료":end?"퇴근":off ||
    (!plan.active?plan.holiday || "휴무":day<ATTENDANCE_START?"평일":day===today?"출근 전":"근무 예정"));
  return {day,events,raw,off,plan,expected,state,start,end,rest,open:working,actual,adjustment,
    extra:end?Math.max(0,actual-expected):0,used:cost(off),problem,label};
}
export type Day = ReturnType<typeof dayView>;

// A correction can extend or shorten either end of the original workday.
// Keep only the breaks inside the edited span, counting scheduled lunch once.
export function suggestedRestMinutes({plan,raw}:Day,start:string,end:string) {
  const span:Segment=[minutes(start || plan.start),minutes(end || plan.end)];
  const lunch:Segment=[minutes(plan.lunch),minutes(plan.back)];
  let rest=overlap(span,lunch);
  for(let i=1;i<raw.length;i++) {
    const previous=raw[i-1];
    if(previous.op!=="pause" && previous.op!=="out") continue;
    const gap:Segment=[
      Math.max(span[0],minutes(time(previous.at))),
      Math.min(span[1],minutes(time(raw[i].at))),
    ];
    rest+=overlap(span,gap)-overlap(lunch,gap);
  }
  return rest;
}

export function monthReport(s:Snapshot,month:string) {
  const rows=dates(month).map(day=>dayView(s,day));
  const closed=monthState(s,month);
  const summary:Summary={worked:0,expected:0,actual:0,accepted:0,extra:0,used:0,missing:0};
  for(const d of rows) {
    if(d.end) {summary.worked++;summary.actual+=d.actual;}
    if(d.problem || d.open) summary.missing++;
    for(const k of ["expected","extra","used"] as const) summary[k]+=d[k];
  }
  summary.accepted=closed?.accepted??summary.actual;
  return {rows,summary,closed};
}
export function reminders(s:Snapshot) {
  const today=todayOf(s);
  const rows:Day[]=[];
  for(let i=1;i<=31;i++){
    const day=new Date(Date.parse(today)-86400000*i).toISOString().slice(0,10);
    if(day<ATTENDANCE_START) break;
    const row=dayView(s,day);
    if(row.problem) rows.push(row);
  }
  return rows;
}
