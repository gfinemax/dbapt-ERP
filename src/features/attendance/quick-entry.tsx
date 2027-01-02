"use client";

import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {X} from "lucide-react";
import {duration, minutes, suggestedRestMinutes, time, todayOf, type Day, type Snapshot} from "./model";
import {useRecord, type Save} from "./clock-card";
import s from "./attendance.module.css";

export function AttendanceDialog({title,close,children,locked=false}:{
  title:string;close:()=>void;children:ReactNode;locked?:boolean;
}) {
  const id=useId();
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    if(dialog.showModal) dialog.showModal();
    else dialog.open=true;
    return ()=>{
      dialog.close?.();
      document.body.style.overflow=previous;
    };
  },[]);
  return createPortal(<dialog className={s.dialog} ref={ref} aria-labelledby={id}
    onCancel={event=>{event.preventDefault();if(!locked)close();}}>
    <div className={s.root}>
      <header className={s.head}><h2 id={id}>{title}</h2>
        <button type="button" aria-label="닫기" disabled={locked} onClick={close}><X size={17}/></button>
      </header>
      {children}
    </div>
  </dialog>,document.body);
}

export function TimeEditor({data,row,save,close}:{
  data:Snapshot;row:Day;save:Save;close?:()=>void;
}) {
  const [start,setStart]=useState(row.start);
  const [end,setEnd]=useState(row.end);
  const [restMode,setRestMode]=useState<"saved"|"auto"|{input:string}>(row.adjustment?"saved":"auto");
  const [reason,setReason]=useState("출퇴근 기록을 놓쳐 실제 근무시간으로 정정합니다.");
  const suggested=suggestedRestMinutes(row,start,end);
  const saved=restMode==="saved" && start===row.start && end===row.end && row.rest!==suggested;
  const rest=typeof restMode==="object"?restMode.input:String(saved?row.rest:suggested);
  const [tick,setTick]=useState<{base:string;now:string}>();
  useEffect(()=>{
    if(row.day!==todayOf(data)) return;
    const startAt=Date.now();
    const timer=setInterval(()=>setTick({base:data.now,now:new Date(Date.parse(data.now)+Date.now()-startAt).toISOString()}),10000);
    return ()=>clearInterval(timer);
  },[data,row.day]);
  const now=tick?.base===data.now?tick.now:data.now;
  const actual=minutes(end)-minutes(start)-Number(rest);
  const invalid=!start || !end || !rest ? "출퇴근 시각과 총 휴게시간을 확인하세요." :
    row.day===todayOf({...data,now}) && end>time(now) ? "아직 지나지 않은 퇴근 시각입니다." :
    !Number.isInteger(Number(rest)) || Number(rest)<0 || actual<=0 ? "출퇴근 순서와 휴게시간을 확인하세요." : "";
  function applySchedule(){
    setStart(row.plan.start);
    setEnd(row.plan.end);
  }
  return <div className={s.stack}>
    {close && <div className={s.head}>
      <strong>{row.day} · {data.name}</strong>
      <button type="button" onClick={applySchedule}>기본 근무시간 불러오기</button>
    </div>}
    {close && <small>이날의 일정은 {row.plan.start}–{row.plan.end}입니다. 실제로 일한 시간을 확인한 뒤 저장하세요.</small>}
    <div className={s.row}>
      <label>실제 출근<input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label>실제 퇴근<input type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label>
      <label>총 휴게(분)<input type="number" min="0" max="1439" value={rest} onChange={e=>setRestMode({input:e.target.value})}/></label>
    </div>
    <div className={s.note+" "+s.head}>
      <span aria-live="polite">{invalid || "실근무시간 "+duration(actual)}</span>
      {saved || typeof restMode==="object"
        ? <button type="button" onClick={()=>setRestMode("auto")}>휴게 자동 계산 적용 · {suggested}분</button>
        : <small>휴게 자동 계산</small>}
    </div>
    <label>정정 사유<textarea rows={2} value={reason} maxLength={160} placeholder="원래 기록을 수정하는 이유" onChange={e=>setReason(e.target.value)}/></label>
    <small>근무를 마친 뒤 입력하세요. 원본은 보존되며 이날 합계는 입력한 시간으로 다시 계산됩니다.</small>
    <div className={s.row}>
      {close && <button type="button" onClick={close}>취소</button>}
      <button type="button" className={s.primary} disabled={!!invalid || !reason.trim()}
        onClick={()=>save({day:row.day,op:"correct",detail:{start,end,rest:Number(rest),reason:reason.trim()}},close)}>
        {close?"저장하기":"정정 저장"}
      </button>
    </div>
  </div>;
}

export function QuickEntry({data,row,close}:{data:Snapshot;row:Day;close:()=>void}) {
  const {send,busy,status}=useRecord(data);
  return <AttendanceDialog title="근무시간 간편 입력" close={close} locked={busy}>
    <fieldset disabled={busy}>
      <TimeEditor data={data} row={row} save={send} close={close}/>
    </fieldset>
    {status}
  </AttendanceDialog>;
}
