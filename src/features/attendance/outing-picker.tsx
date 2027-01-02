"use client";

import {useState,useTransition} from "react";
import {myOutings} from "@/app/attendance/actions";

export function OutingPicker({day,value,apply}:{day:string;value:string;apply:(text:string)=>void}) {
  const [list,setList]=useState<Awaited<ReturnType<typeof myOutings>>>();
  const [error,setError]=useState(false);
  const [busy,start]=useTransition();
  if(!day || day<"2027-01-01") return null;
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <button type="button" className="font-semibold text-[#23466e] underline" disabled={busy} onClick={()=>start(async()=>{
      setError(false);
      try {setList(await myOutings(day));} catch {setError(true);setList(undefined);}
    })}>{busy?"조회 중…":"내 외근 불러오기"}</button>
    {error && <span role="alert">외근 기록을 확인할 수 없습니다.</span>}
    {list && !list.length && <span>{day}에 기록한 외근이 없습니다.</span>}
    {!!list?.length && <div className="grid gap-2">
      <small>선택한 내용이 지출사유에 추가되어 결재자에게 공개됩니다.</small>
      {list.map(item=><button type="button" key={item.seq} disabled={value.includes(item.label)}
        className="rounded-lg border p-2 text-left disabled:opacity-50"
        onClick={()=>apply([value.trim(),"외근 · "+item.label].filter(Boolean).join("\n"))}>{item.label} · {value.includes(item.label)?"반영됨":"추가"}</button>)}
    </div>}
  </div>;
}
