"use client";

import Link from "next/link";
import {useState} from "react";
import {ClockCard, useRecord} from "./clock-card";
import {dayView, monthState, reminders, todayOf, type Snapshot} from "./model";
import {AttendanceDialog, QuickEntry} from "./quick-entry";
import s from "./attendance.module.css";

function Checkout({data,proceed,close}:{data:Snapshot;proceed:()=>void;close:()=>void}) {
  const {send,status,busy}=useRecord(data,false);
  return <AttendanceDialog title="퇴근 확인" locked={busy} close={close}>
    <p>{data.name}님의 오늘 퇴근 기록이 없습니다. 근무를 마치셨나요?</p>
    <small>그대로 나가면 근무 중인 상태가 유지됩니다.</small>
    <fieldset disabled={busy} className={s.options}>
      <button type="button" className={s.primary}
        onClick={()=>send({op:"out",day:todayOf(data),detail:{}},proceed)}>퇴근 후 나가기</button>
      <button type="button" onClick={proceed}>그대로 나가기</button>
      <button type="button" onClick={close}>취소</button>
    </fieldset>
    {status}
  </AttendanceDialog>;
}

export default function ClockPanel({data,error,close,proceed,reload}:{
  data?:Snapshot;error:boolean;close:()=>void;proceed?:()=>void;reload:()=>void;
}) {
  const [edit,setEdit]=useState("");
  if(error || !data) return <AttendanceDialog title="출퇴근 기록" close={close}>
    {error?<div role="alert">근태를 불러오지 못했습니다. <button onClick={reload}>다시 시도</button></div>:
      <p role="status">오늘의 근무를 확인하고 있습니다.</p>}
    {error && proceed && <button type="button" onClick={proceed}>그대로 나가기</button>}
  </AttendanceDialog>;
  const today=todayOf(data);
  const day=dayView(data,today);
  if(proceed) return day.open?<Checkout data={data} proceed={proceed} close={close}/>:
    <AttendanceDialog title="퇴근 확인" close={close}>
      <p>현재 퇴근을 기록할 필요가 없습니다.</p><button type="button" onClick={proceed}>나가기</button>
    </AttendanceDialog>;
  const missing=reminders(data).filter(r=>!monthState(data,r.day.slice(0,7)));
  const editor=edit===today?day:missing.find(row=>row.day===edit);
  if(editor) return <QuickEntry key={editor.day+data.version} data={data} row={editor} close={()=>setEdit("")}/>;
  return <AttendanceDialog title="출퇴근 기록" close={close}>
    <ClockCard key={today} data={data} popup onDayChange={reload}/>
    {(!day.off || day.off.endsWith("반차")) &&
      <button type="button" onClick={()=>setEdit(today)}>{day.end?"근무시간 정정":"직접 입력"}</button>}
    {missing.length>0 && <div className={s.missing}>
      <strong>최근 31일 누락 · {missing.length}건</strong>
      {missing.map(row=><button type="button" key={row.day} onClick={()=>setEdit(row.day)}>
        {row.day} · {row.problem}　간편 입력</button>)}
    </div>}
    <Link href="/attendance" onClick={close}>내 근태 보기 →</Link>
  </AttendanceDialog>;
}
