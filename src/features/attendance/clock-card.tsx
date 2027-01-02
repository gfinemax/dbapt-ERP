"use client";

import Link from "next/link";
import {useEffect, useRef, useState, useTransition} from "react";
import {useRouter} from "next/navigation";
import {ArrowRight, Clock3, LogIn, LogOut, MapPin, Pause, Play} from "lucide-react";
import {recordAttendance} from "@/app/attendance/actions";
import {notifyAttendanceChanged,subscribeToChanges} from "./attendance-events";
import {clock, dayView, duration, minutes, reminders, time, todayOf, visits, type Command, type Snapshot} from "./model";
import s from "./attendance.module.css";

export function useRecord(data:Snapshot, refreshAfterSave=true, watchOtherTabs=false) {
  const router=useRouter();
  useEffect(()=>watchOtherTabs?subscribeToChanges(()=>router.refresh()):undefined,[router,watchOtherTabs]);
  const [busy,transition]=useTransition();
  const submitting=useRef(false);
  const [notice,setNotice]=useState<{ok:boolean;message:string}>();
  function send(cmd:Command|Command[],done?:()=>void) {
    if(busy || submitting.current) return;
    submitting.current=true;
    setNotice(undefined);
    transition(async()=>{
      try {
        const reply=await recordAttendance(data.me,data.version,Array.isArray(cmd)?cmd:[cmd]);
        setNotice(reply);
        if(reply.ok) {
          notifyAttendanceChanged();
          done?.();
          if(refreshAfterSave) router.refresh();
        }
      } catch {setNotice({ok:false,message:"연결이 끊겼습니다. 다시 누르기 전에 새로고침해 주세요."});}
      finally {submitting.current=false;}
    });
  }
  const status=busy?<small role="status">기록 중…</small>:notice?<div role={notice.ok?"status":"alert"} className={notice.ok?s.good:s.warn}>
    {notice.message} {!notice.ok && <button type="button" onClick={()=>{notifyAttendanceChanged();router.refresh();}}>새로고침</button>}
  </div>:null;
  return {send,busy,status};
}
export type Save=ReturnType<typeof useRecord>["send"];

export function ClockCard({data,home=false,popup=false,onDayChange}:{data:Snapshot;home?:boolean;popup?:boolean;onDayChange?:()=>void}) {
  const router=useRouter();
  const {send,status,busy}=useRecord(data,true,home);
  const [field,setField]=useState(false);
  const [type,setType]=useState(visits[0]);
  const [memo,setMemo]=useState("");
  const [tick,setTick]=useState<{base:string;now:string}>();
  const today=todayOf(data);
  useEffect(()=>{
    const start=Date.now();
    const timer=setInterval(()=>{
      const now=new Date(Date.parse(data.now)+Date.now()-start).toISOString();
      if(todayOf({...data,now})!==today) (onDayChange??router.refresh)();
      else setTick({base:data.now,now});
    },popup?1000:15000);
    function visible(){if(!popup && !document.hidden && Date.now()-start>60000) router.refresh();}
    document.addEventListener("visibilitychange",visible);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",visible);};
  },[data,today,router,popup,onDayChange]);
  const live=tick?.base===data.now ? {...data,now:tick.now}:data;
  const d=dayView(live,today);
  const {plan}=d;
  const idle=d.state==="전" || d.state==="퇴근";
  const disabled=d.adjustment || (d.off && !d.off.endsWith("반차"));
  const missing=home?reminders(data):[];
  const command=(op:Command["op"])=>send({day:today,op,detail:op==="field"?{type,reason:memo}:{}},()=>{setField(false);setMemo("");});
  return <section className={s.clock} data-popup={popup} aria-label="오늘의 근무">
    {popup && <div className={s.timeFace}>
      <small>{today} · 한국 시간</small>
      <strong>{new Date(live.now).toLocaleTimeString("en-GB",{timeZone:"Asia/Seoul",hourCycle:"h23"})}</strong>
    </div>}
    <div className={s.head}>
      <div>
        <div className={s.row}><Clock3 size={18}/><strong>{data.name} · 오늘의 근무</strong>
          <span className={s.pill}>{d.open && !popup?d.state+" · "+time(live.now):d.label}</span>
        </div>
        <div className={s.row}>
          {!popup && d.start && <span>출근 {d.start}{d.end && " · 퇴근 "+d.end} · {duration(d.actual)}</span>}
          <small>{plan.holiday && d.label!==plan.holiday && plan.holiday+" · "}{plan.active?plan.start+"–"+plan.end+" · 휴게 "+plan.lunch+"–"+plan.back:"휴무일"}</small>
        </div>
      </div>
      {popup && <div className={s.clockStats}>
        <div>출근<b>{d.start||"—"}</b></div>
        <div>퇴근<b>{d.end||"—"}</b></div>
        <div>휴게<b>{d.start?(d.end?d.rest:Math.max(0,minutes(time(live.now))-minutes(d.start)-d.actual))+"분":"—"}</b></div>
        <div>실근무<b>{duration(d.actual)}</b></div>
      </div>}
      <fieldset className={s.row} disabled={busy}>
        {!disabled && !field && <>
          {idle ? <button className={s.primary} onClick={()=>command("in")}><LogIn size={17}/>{d.state==="퇴근"?"추가 근무 시작":"출근하기"}</button>
            : d.state==="휴게"?<button className={s.primary} onClick={()=>command("resume")}><Play size={16}/>근무 재개</button>
              : <button className={s.primary} onClick={()=>command("out")}><LogOut size={17}/>퇴근하기</button>}
          {d.state==="휴게" && <button onClick={()=>command("out")}>퇴근하기</button>}
          {d.open && d.state!=="휴게" && <button onClick={()=>command("pause")}><Pause size={16}/>휴게</button>}
          {d.state==="외근"?<button onClick={()=>command("office")}>사무실 복귀</button>:
            d.state!=="휴게" && <button onClick={()=>setField(true)}><MapPin size={16}/>{idle?"외근 출근":"외근"}</button>}
        </>}
        {home && <Link href="/attendance" prefetch={false}>내 근태 <ArrowRight size={14}/></Link>}
      </fieldset>
    </div>
    {d.open && d.expected>0 && <progress max={d.expected} value={Math.min(d.actual,d.expected)} aria-label="오늘 근무시간"/>}
    {d.open && minutes(time(live.now))>=minutes(plan.end) && <p className={s.warn}>예정 종료 시각이 지났습니다. 일을 마치면 퇴근을 기록해 주세요.</p>}
    {field && <fieldset className={s.row} disabled={busy}>
      <select aria-label="외근 업무" value={type} onChange={e=>setType(e.target.value)}>{visits.map(v=><option key={v}>{v}</option>)}</select>
      <input aria-label="외근 내용" placeholder={type==="기타"?"내용 입력":type} maxLength={160} value={memo} onChange={e=>setMemo(e.target.value)}/>
      <button className={s.primary} onClick={()=>command("field")}>외근 시작</button>
      <button onClick={()=>setField(false)}>취소</button>
    </fieldset>}
    {missing.length>0 && <Link className={s.warn} href={"/attendance?day="+missing[0].day}>최근 31일 · 기록 누락 {missing.length}건 확인</Link>}
    {status}
    {!home && !popup && <small>휴게 구간은 한 번만 제외됩니다. 고정 휴게와 실제로 쉰 시간이 다르면 직접 정정하세요.</small>}
  </section>;
}

export function FlexEditor({data,day,save}:{data:Snapshot;day:string;save:Save}) {
  const {plan}=dayView(data,day);
  const [start,setStart]=useState(plan.start);
  const [lunch,setLunch]=useState(plan.lunch);
  const [mode,setMode]=useState("flex");
  const end=start?minutes(start)+540:NaN;
  const valid=end<1440 && lunch!=="" && minutes(lunch)>=minutes(start) && minutes(lunch)+60<=end;
  return <div className={s.stack}>
    <div className={s.row}>
      <label>적용 범위<select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="flex">이날만 근무</option><option value="off">이날만 휴무</option>
        <option value="plan">이날부터 평일 기본값</option>
      </select></label>
      {mode!=="off" && <>
        <label>시작<input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label>
        <label>휴게 시작<input type="time" value={lunch} onChange={e=>setLunch(e.target.value)}/></label>
        <strong>종료 예정 {end<1440?clock(end):"시각 확인"}</strong>
      </>}
      <button disabled={mode!=="off" && !valid} onClick={()=>save({day,op:mode==="plan"?"plan":"flex",detail:{type:mode==="off"?"휴무":"근무",start,lunch}})}>일정 저장</button>
    </div>
    {mode!=="off" && !valid && <small role="alert">근무는 당일에 끝나야 하며 휴게 1시간을 근무표 안에 넣어 주세요.</small>}
    <small>8시간 근무와 휴게 1시간을 기준으로 계산합니다. 실제 출퇴근 시각은 유지됩니다.</small>
  </div>;
}
