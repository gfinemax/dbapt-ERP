"use client";

import Link from "next/link";
import {useEffect, useState, useTransition} from "react";
import {useRouter} from "next/navigation";
import {ArrowRight, Clock3, LogIn, LogOut, MapPin, Pause, Play} from "lucide-react";
import {recordAttendance} from "@/app/attendance/actions";
import {clock, dayView, duration, minutes, reminders, time, todayOf, visits, type Command, type Snapshot} from "./model";
import s from "./attendance.module.css";

export function useRecord(data:Snapshot) {
  const router=useRouter();
  const [busy,transition]=useTransition();
  const [notice,setNotice]=useState<{ok:boolean;message:string}>();
  function send(cmd:Command|Command[],done?:()=>void) {
    if(busy) return;
    setNotice(undefined);
    transition(async()=>{
      try {
        const reply=await recordAttendance(data.me,data.version,Array.isArray(cmd)?cmd:[cmd]);
        setNotice(reply);
        if(reply.ok) {done?.();router.refresh();}
      } catch {setNotice({ok:false,message:"연결이 끊겼습니다. 다시 누르기 전에 새로고침해 주세요."});}
    });
  }
  const status=busy?<small role="status">기록 중…</small>:notice?<div role={notice.ok?"status":"alert"} className={notice.ok?s.good:s.warn}>
    {notice.message} {!notice.ok && <button type="button" onClick={()=>router.refresh()}>새로고침</button>}
  </div>:null;
  return {send,busy,status};
}
export type Save=ReturnType<typeof useRecord>["send"];

export function ClockCard({data,home=false}:{data:Snapshot;home?:boolean}) {
  const router=useRouter();
  const {send,status,busy}=useRecord(data);
  const [field,setField]=useState(false);
  const [type,setType]=useState(visits[0]);
  const [memo,setMemo]=useState("");
  const [tick,setTick]=useState<{base:string;now:string}>();
  const today=todayOf(data);
  useEffect(()=>{
    const start=Date.now();
    const timer=setInterval(()=>{
      const now=new Date(Date.parse(data.now)+Date.now()-start).toISOString();
      if(todayOf({...data,now})!==today) router.refresh();
      else setTick({base:data.now,now});
    },15000);
    function visible(){if(!document.hidden && Date.now()-start>60000) router.refresh();}
    document.addEventListener("visibilitychange",visible);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",visible);};
  },[data,today,router]);
  const live=tick?.base===data.now ? {...data,now:tick.now}:data;
  const d=dayView(live,today);
  const {plan}=d;
  const idle=d.state==="전" || d.state==="퇴근";
  const disabled=d.adjustment || (d.off && !d.off.endsWith("반차"));
  const missing=home?reminders(data):[];
  const command=(op:Command["op"])=>send({day:today,op,detail:op==="field"?{type,reason:memo}:{}},()=>{setField(false);setMemo("");});
  return <section className={s.clock} aria-label="오늘의 근무">
    <div className={s.head}>
      <div>
        <div className={s.row}><Clock3 size={18}/><strong>{data.name} · 오늘의 근무</strong>
          <span className={s.pill}>{d.open?d.state+" · "+time(live.now):d.label}</span>
        </div>
        <div className={s.row}>
          <span>{d.start && "출근 "+d.start}{d.end && " · 퇴근 "+d.end}{d.start && " · "+duration(d.actual)}</span>
          <small>{plan.holiday && d.label!==plan.holiday && plan.holiday+" · "}{plan.active?plan.start+"–"+plan.end+" · 휴게 "+plan.lunch+"–"+plan.back:"휴무일"}</small>
        </div>
      </div>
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
    {!home && <small>휴게 구간은 한 번만 제외됩니다. 고정 휴게와 실제로 쉰 시간이 다르면 직접 정정하세요.</small>}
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
