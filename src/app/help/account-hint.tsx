"use client";

import { useEffect, useState } from "react";
import { lookup } from "./lookup";
import { guidePath } from "./navigation";

export function AccountHint({item,year,budgetId}:{item:string;year:string;budgetId?:string}) {
  const [content,setContent]=useState<Awaited<ReturnType<typeof lookup>>>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    function refresh() {
      void (budgetId ? lookup(item,year,budgetId) : lookup(item,year)).then(result=>{if(active) {setContent(result);setFailed(false);}}).catch(()=>{if(active)setFailed(true);});
    }
    refresh();
    window.addEventListener("focus",refresh);
    return ()=>{active=false;window.removeEventListener("focus",refresh);};
  },[item,year,budgetId]);
  return <div className="mb-5 space-y-2 rounded-xl bg-slate-50 p-4 text-sm leading-6">
      <strong>{year}년 · {content?.title ?? item}</strong>
      {failed ? <p>사용 기준을 불러올 수 없습니다.</p> : content===undefined ? <p>불러오는 중…</p> :
      content ? <>
        {!content.confirmed && <p className="font-semibold text-amber-800">계정 연결 기준 검토 필요</p>}
        {!!content.accounts?.length && <p><b>연결 계정</b>　{content.accounts.join(" · ")}</p>}
        {content.rules?.map(rule=><p className="font-semibold" key={rule}>{rule}</p>)}
        <p>{content.purpose}</p><p><b>예시</b>　{content.examples}</p>
        <p><b>주의</b>　{content.caution}</p><p><b>증빙</b>　{content.proof}</p>
      </> : <p>선택 연도와 항목에 해당하는 설명이 없습니다.</p>}
      <a className="block underline" href={guidePath+"?year="+encodeURIComponent(year)+(content?.id ? "&id="+encodeURIComponent(content.id) : "&item="+encodeURIComponent(item))} target="_blank" rel="noreferrer">항목 자세히 보기 ↗</a>
  </div>;
}
