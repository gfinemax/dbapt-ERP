"use client";

import { createPortal } from "react-dom";
import { BookOpen, Search } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";

const Overlay = lazy(()=>import("./overlay"));

export function HelpTrigger({ search=false, context, label, item, year, budgetId }: { budgetId?:string; item?: string; year?: string; search?: boolean; context?: string; label?: string }) {
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    if (!search) return;
    function key(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.isComposing && event.key.toLowerCase()==="k") {
        event.preventDefault();
        setOpen(true);
      }
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[search]);
  const content = open && <Suspense fallback={<span role="status" className="text-xs">도움말 여는 중…</span>}>
    <Overlay search={search} context={context} item={item} year={year} budgetId={budgetId} close={()=>setOpen(false)}/>
  </Suspense>;
  return <>
    <button type="button" aria-expanded={open} aria-label={search?"메뉴·기능 검색":label??"이 화면 도움말"}
      aria-keyshortcuts={search?"Control+k Meta+k":undefined}
      onClick={()=>setOpen(!open)} title={search?"메뉴·기능 검색 (Ctrl + K)":label??"이 화면 도움말"}
      className={context ? "inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-2 text-xs font-bold text-[#23466e]" :
      "flex h-9 min-w-9 items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"}>
      {search ? <><Search size={16}/><span className="hidden truncate sm:block">메뉴·기능 검색</span>
        <kbd className="hidden rounded bg-slate-100 px-1.5 text-xs lg:block">Ctrl K</kbd></> :
        <><BookOpen size={16}/><span className={context?"":"hidden lg:inline"}>{label??"도움말"}</span></>}
    </button>
    {open && !context ? createPortal(content, document.body) : content}
  </>;
}
