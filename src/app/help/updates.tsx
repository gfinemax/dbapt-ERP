"use client";

import { useState } from "react";
import type { NewsItem } from "./news";
import { markRead } from "./read-news";

export function Updates({initial,compact=false}:{initial:NewsItem[]|null;compact?:boolean}) {
  const [items,setItems]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if(!items) return <p role="status" className="rounded-xl bg-white p-4 text-sm">새 소식을 불러오지 못했습니다. 잠시 후 다시 확인하세요.</p>;
  const unread=items.filter(row=>row.unread);
  const shown=compact ? (unread.length?unread:items).slice(0,3) : items;
  async function confirm(keys:string[]) {
    setBusy(true);
    setError("");
    const ok=await markRead(keys).catch(()=>false);
    if(ok) {
      setItems(previous=>previous?.map(row=>keys.includes(row.id)?{...row,unread:false}:row)??null);
      window.dispatchEvent(new Event("help-read"));
    } else setError("확인 상태를 저장하지 못했습니다. 새로고침해 주세요.");
    setBusy(false);
  }
  return <section className="rounded-2xl border bg-white p-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold text-[#183956]">{compact?"최근 업데이트":"새 소식"} · 미확인 {unread.length}건</h2>
      {compact ? <a href="/help?view=updates" className="font-semibold text-[#23466e]">전체보기 →</a> :
        !!unread.length && <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 font-semibold print:hidden" onClick={()=>confirm(unread.slice(0,1000).map(row=>row.id))}>{unread.length>1000?"최근 1,000건 확인":"모두 확인"}</button>}
    </div>
    {error && <p role="alert" className="pt-3 text-red-800">{error}</p>}
    {shown.map(row=><div key={row.id} className="mt-4 flex flex-wrap items-start gap-3 border-t pt-4">
      <div className="min-w-0 flex-1 basis-52">
        <div className="flex flex-wrap items-center gap-2">
          {row.unread && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-bold text-blue-800">NEW</span>}
          <strong>{row.title}</strong><time className="text-xs text-slate-500">{row.date.slice(0,10)}</time>
        </div>
        <p className="mt-1 whitespace-pre-line break-words leading-6 text-slate-600">{row.description}</p>
        {row.href && <a className="mt-2 inline-block font-semibold text-[#23466e] underline" href={row.href}>자세히 보기</a>}
      </div>
      {row.unread && <button type="button" className="rounded-lg border px-3 py-2 text-[#23466e] print:hidden"
        disabled={busy} onClick={()=>confirm([row.id])}>확인</button>}
    </div>)}
    {!items.length && <p className="mt-3 text-slate-600">등록된 업데이트가 없습니다.</p>}
  </section>;
}
