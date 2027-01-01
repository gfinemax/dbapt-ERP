"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Search, Star } from "lucide-react";
import { loadQuickMenuPreferencesAction, saveQuickMenuPreferencesAction } from "@/app/finance/quick-menu/actions";
import { defaultQuickMenuIds, quickMenuEntries, type QuickMenuId } from "@/features/finance/erp-quick-menu-catalog";
import { normalize, search, type Result } from "./catalog";
import { guidePath } from "./navigation";
import { feedback } from "./actions";

function Favorite({ id, title }: { id: QuickMenuId; title: string }) {
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function add() {
    setBusy(true);
    try {
      const profile = await loadQuickMenuPreferencesAction();
      if (!profile.authenticated) throw new Error();
      const current = profile.menuIds ?? defaultQuickMenuIds;
      if (current.includes(id)) return setMessage("이미 등록됨");
      if (current.length>=12) return setMessage("즐겨찾기 12개 사용 중");
      await saveQuickMenuPreferencesAction([...current,id],profile.revision,crypto.randomUUID());
      window.dispatchEvent(new Event("erp-help-favorite"));
      setMessage("등록됨");
    } catch { setMessage("저장 실패 · 다시 시도"); }
    finally { setBusy(false); }
  }
  return <button type="button" disabled={busy} onClick={add} aria-label={title+" 즐겨찾기 추가"}
    className="flex shrink-0 items-center gap-1 rounded-lg p-2 text-xs hover:bg-amber-50" title="즐겨찾기에 추가">
    <Star size={16} className={message.endsWith("등록됨")?"fill-amber-400 text-amber-600":"text-slate-500"}/>
    <span role="status">{message}</span></button>;
}

function Missing({ query }: {query:string}) {
  const [message,setMessage]=useState("");
  const eligible=/^[가-힣a-zA-Z ·]{2,32}$/.test(query);
  return <div className="space-y-2 p-5 text-sm">
    <p className="font-bold">일치하는 메뉴나 설명이 없습니다.</p>
    <p>‘전표’, ‘결재’, ‘영수증’처럼 짧은 단어로 찾아보세요.</p>
    {eligible && <><p className="text-xs text-slate-500">개인정보를 제외한 업무 용어만 제안해 주세요. 제안하면 관리자가 검색어별 인원수를 확인할 수 있습니다.</p>
      <button type="button" className="font-bold text-[#23466e] underline" onClick={async()=>{
        const ok = await feedback(query,null).catch(()=>false);
        setMessage(ok?"제안했습니다.":"제안하지 못했습니다.");
      }}>‘{query}’ 검색어 제안</button> <span role="status">{message}</span></>}
  </div>;
}

export function Finder({ directory=false, overlay=false }: {directory?:boolean; overlay?:boolean}) {
  const field=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(overlay && field.current?.closest("dialog[open]")) field.current.focus();
  },[overlay]);
  const [query,setQuery]=useState("");
  const [index,setIndex]=useState<{items:Result[]; incomplete:boolean}>();
  const [active,setActive]=useState(directory||overlay);
  const [error,setError]=useState("");
  useEffect(()=>{
    if (!active) return;
    let abort:AbortController;
    function refresh() {
      abort?.abort();
      const request = new AbortController();
      abort=request;
      fetch("/api/help",{signal:request.signal,cache:"no-store"}).then(async response=>{
        if (!response.ok) throw new Error();
        const value = await response.json();
        if (!request.signal.aborted) {setIndex(value);setError("");}
      }).catch(()=>{ if (!request.signal.aborted) setError("로그인 상태와 연결을 확인해 주세요."); });
    }
    refresh();
    window.addEventListener("focus",refresh);
    return ()=>{abort.abort();window.removeEventListener("focus",refresh);};
  },[active]);
  const q = query.trim();
  const results = index ? search(index.items,q) : [];
  const list = q || directory ? results : results.slice(0,6);
  const groups = [...new Set(list.map(r=>r.group))];
  function url(row: Result) {
    return row.href===guidePath && /커피쿠폰|기프티콘/.test(normalize(q)) ? guidePath+"?q=커피쿠폰" : row.href;
  }
  return <div className="min-w-0 rounded-2xl bg-white text-slate-900">
    <label className="flex items-center gap-3 rounded-xl border border-slate-300 px-4 focus-within:border-[#23466e] focus-within:ring-2 focus-within:ring-blue-100">
      <Search size={20} className="shrink-0 text-slate-500"/>
      <input aria-label="메뉴와 도움말 찾기" type="search" ref={field} value={query} onFocus={()=>setActive(true)}
        onChange={e=>{setQuery(e.target.value);setActive(true);}} maxLength={100}
        placeholder="메뉴, 기능, 업무 처리방법 검색" className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none sm:text-base"
        onKeyDown={e=>{
          if(e.key==="Enter" && q && list.length && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if(overlay) window.open(url(list[0]),"_blank","noopener,noreferrer");
            else window.location.assign(url(list[0]));
          }
        }}/>
    </label>
    <div className="flex flex-wrap items-center gap-2 pt-3 text-xs">
      {["결재할 것","전표 수정","통장 내역","커피쿠폰","예산 잔액"].map(term=>
        <button type="button" key={term} className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-blue-50"
          onClick={()=>{setActive(true);setQuery(term);}}>{term}</button>)}
    </div>
    {active && (error ? <p role="alert" className="pt-4">{error} <a href="/help" target="_blank" rel="noreferrer" className="underline">도움말 열기</a></p>
      : !index ? <p className="pt-4 text-sm" role="status">검색 목록을 준비하고 있습니다…</p>
      : <div className={overlay?"max-h-[54dvh] overflow-auto overscroll-contain":"mt-2"}>
        {index.incomplete && <p className="pt-3 text-sm">일부 도움말을 불러오지 못했습니다.</p>}
        <p role="status" className="sr-only">검색 결과 {list.length}건</p>
        {groups.map(group=><section key={group}>
          <h3 className="mb-1 mt-4 border-b pb-2 text-xs font-bold text-slate-500">{group}</h3>
          {list.filter(r=>r.group===group).map(row=>{
            const favorite=quickMenuEntries.find(entry=>"href" in entry && entry.href===row.href);
            return <div key={row.href} className="flex items-center gap-1 rounded-lg hover:bg-slate-50">
              <a href={url(row)} target={overlay?"_blank":undefined} rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2.5 text-sm font-semibold text-[#23466e]">
                <span className="min-w-0 flex-1 break-words">{row.title}{row.path && <span className="mt-0.5 block text-xs font-normal text-slate-500">{row.path}</span>}</span>
                {overlay && <ArrowUpRight size={15}/>}</a>
              {favorite && <Favorite id={favorite.id} title={row.title}/>}
            </div>;
          })}
        </section>)}
        {!list.length && <Missing key={q} query={q}/>}
      </div>)}
  </div>;
}
