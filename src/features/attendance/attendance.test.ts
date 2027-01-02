import {describe,expect,it} from "vitest";
import {prepare,prepareBatch} from "./commands";
import {balance,dayView,monthReport,planFor,reminders,suggestedRestMinutes,todayOf,type Snapshot,type Op,type Detail} from "./model";

const day="2027-01-04";
const at=(hour:string,date=day)=>date+"T"+hour+":00+09:00";
const data:Snapshot={me:"mine",start:"09:00",now:at("20:00"),name:"직원",version:0,events:[]};
function add(s:Snapshot,op:Op,hour:string,detail:Detail={},date=day) {
  const now=at(hour,date);
  const rows=prepare({...s,now},{op,day:date,detail});
  return {...s,now,version:s.version+1,events:[...s.events,{...rows[0],at:now,seq:s.version+1}]};
}
describe("개인 유연근무",()=>{
  it("uses Seoul dates, personal schedules and a single lunch interval",()=>{
    expect(todayOf({...data,now:"2027-01-03T15:00:00Z"})).toBe(day);
    expect(planFor(data,day)).toMatchObject({active:true,start:"09:00",end:"18:00"});
    const later={...data,start:"10:00"};
    expect(planFor(later,day)).toMatchObject({start:"10:00",end:"19:00",lunch:"12:00",back:"13:00"});
    const worked=add(add(later,"in","10:00"),"out","19:00");
    expect(dayView(worked,day)).toMatchObject({actual:480,rest:60,expected:480,extra:0});
    expect(planFor(data,"2027-02-09").active).toBe(false);
    expect(planFor(data,"2027-01-09").active).toBe(false);
  });
  it("keeps a date-specific flex override and the original punches when the default changes",()=>{
    const plan=add(data,"plan","08:00",{start:"10:30",lunch:"12:30"});
    const flex=add(plan,"flex","08:01",{start:"08:00",lunch:"12:00",type:"근무"});
    expect(planFor(flex,day).end).toBe("17:00");
    expect(planFor(flex,"2027-01-05").end).toBe("19:30");
    const later=add(add(flex,"in","09:10"),"out","18:10");
    expect(dayView(later,day)).toMatchObject({actual:480,problem:"",label:"퇴근"});
    expect(()=>add(data,"flex","08:00",{start:"16:00",lunch:"12:00"})).toThrow();
  });
  it("excludes overlapping breaks only once and supports returning from an outing and restarting",()=>{
    let s=add(data,"field","09:00",{type:"관공서 업무"});
    expect(()=>add(s,"in","09:01")).toThrow();
    s=add(add(s,"pause","11:45"),"resume","12:30");
    expect(dayView(s,day).state).toBe("외근");
    s=add(add(s,"office","14:00"),"out","18:15");
    expect(dayView(s,day).actual).toBe(480);
    s=add(add(s,"in","19:00"),"out","20:00");
    expect(dayView(s,day)).toMatchObject({actual:540,extra:60,rest:120});
    const row=dayView(s,day);
    expect(suggestedRestMinutes(row,"09:00","20:00")).toBe(120);
    expect(suggestedRestMinutes(row,"11:55","18:20")).toBe(70);
    expect(suggestedRestMinutes(row,"12:15","18:00")).toBe(45);
    expect(suggestedRestMinutes(row,"13:00","18:00")).toBe(0);
    expect(()=>add(s,"out","20:30")).toThrow();
  });
  it("uses the day's flexible lunch even with no punches, including partial intervals",()=>{
    const s=add(data,"flex","08:00",{type:"근무",start:"09:30",lunch:"13:30"});
    const row=dayView(s,day);
    expect(suggestedRestMinutes(row,"09:00","13:30")).toBe(0);
    expect(suggestedRestMinutes(row,"09:00","13:50")).toBe(20);
    expect(suggestedRestMinutes(row,"13:45","17:00")).toBe(45);
    expect(suggestedRestMinutes(row,"10:00","17:00")).toBe(60);
  });
  it("recovers a missed checkout with an auditable correction, never treating it as an absence",()=>{
    const s={...add(data,"in","09:00"),now:at("09:00","2027-01-05")};
    expect(reminders(s).map(r=>r.problem)).toEqual(["퇴근 누락"]);
    const detail={start:"09:00",end:"17:30",rest:30,reason:"누락"};
    const [correction]=prepare(s,{op:"correct",day,detail});
    const fixed={...s,events:[...s.events,{...correction,at:s.now,seq:2}]};
    expect(dayView(fixed,day)).toMatchObject({actual:480,problem:"",label:"정정 완료"});
    expect(dayView(fixed,day).raw[0].op).toBe("in");
    expect(reminders(fixed)).toHaveLength(0);
    expect(()=>prepare(data,{op:"correct",day,detail:{...detail,end:"21:00"}})).toThrow();
    expect(()=>prepare(data,{op:"correct",day,detail:{...detail,reason:""}})).toThrow();
  });
  it("validates a full batch against personal remaining days and keeps cancellations",()=>{
    let s=add(data,"grant","08:00",{days:1});
    const list=[day,"2027-01-05"].map(day=>({op:"leave" as const,day,detail:{type:"연차"}}));
    expect(()=>prepareBatch(s,list)).toThrow(/초과/);
    s=add(s,"leave","08:00",{type:"오전 반차"});
    expect(balance(s,"2027").remaining).toBe(.5);
    expect(dayView(s,day).expected).toBe(240);
    expect(()=>add(s,"leave","08:01",{type:"연차"})).toThrow();
    s=add(s,"cancel","08:01");
    expect(balance(s,"2027").remaining).toBe(1);
  });
  it("rejects edits on a closed month and derives the summary on the server",()=>{
    const now=at("10:00","2027-02-01");
    const lock={day:"2027-01-01",op:"lock" as const,detail:{}};
    expect(()=>prepare(data,lock)).toThrow();
    expect(()=>prepare({...data,now},lock)).toThrow(/누락/);
    let s=data;
    for(const d of monthReport(s,"2027-01").rows.filter(d=>d.expected>0)){
      s=add(add(s,"in","09:00",{},d.day),"out","18:00",{},d.day);
    }
    const [record]=prepare({...s,now},lock);
    const closed={...s,now,events:[...s.events,{...record,seq:100,at:now}]};
    expect(monthReport(closed,"2027-01").closed).toMatchObject({worked:20,accepted:9600});
    expect(()=>prepare(closed,{op:"leave",day,detail:{type:"연차"}})).toThrow(/마감/);
    expect(()=>prepare(closed,{...lock,op:"unlock"})).toThrow(/사유/);
  });
});
