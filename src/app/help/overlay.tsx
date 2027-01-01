"use client";

import { lazy, Suspense, useEffect, useRef } from "react";
import { BookOpen, X } from "lucide-react";
import { guidePath } from "./navigation";
import { chapterLink } from "./catalog";
import { screenFeature } from "./features";
import { AccountHint } from "./account-hint";
const Finder = lazy(()=>import("./finder").then(m=>({default:m.Finder})));

export default function Overlay({search,context,item,year,budgetId,close}:{budgetId?:string;search:boolean;context?:string;item?:string;year?:string;close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ref = useRef(close);
  useEffect(()=>{ref.current=close;},[close]);
  useEffect(()=>{
    const node = dialog.current!;
    const lastFocus = document.activeElement;
    const modal = search || window.innerWidth<768 || !!node.parentElement?.closest("dialog");
    if (modal) node.showModal();
    else node.show();
    node.querySelector("input")?.focus();
    const key = (e:KeyboardEvent)=>{
      if(e.key!=="Escape" || e.isComposing) return;
      const searchOnTop=document.querySelector('dialog[open][aria-label="통합 검색"]');
      const otherDialog=document.querySelector("dialog[open]:not([data-erp-help-overlay])");
      if ((modal || !otherDialog) && (search || !searchOnTop)) {
        e.preventDefault();
        e.stopPropagation();
        ref.current();
      }
    };
    window.addEventListener("keydown",key,true);
    return ()=>{
      window.removeEventListener("keydown",key,true);
      node.close();
      if(lastFocus instanceof HTMLElement) lastFocus.focus({preventScroll:true});
    };
  },[search]);
  const {title,steps,link,href} = screenFeature(window.location.pathname,window.location.search,context);
  const finance = /^\/finance\/(expense|evidence|reimbursements|advance|payments|quick)/.test(href);
  return <dialog data-erp-help-overlay ref={dialog} aria-label={search?"통합 검색":"화면별 도움말"} onCancel={close}
    onClick={event=>{event.stopPropagation(); if(event.target===dialog.current) close();}}
    className={"fixed z-[200] max-w-none overflow-y-auto overscroll-contain bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/30 "+
      (search?"inset-0 m-auto max-h-[94dvh] w-[min(94vw,40rem)] rounded-2xl":"inset-y-0 max-h-none left-auto right-0 m-0 h-dvh w-full border-l md:max-w-sm")}>
    <div className="p-5 text-left text-sm font-normal leading-6">
      <div className="mb-4 flex items-center gap-2">
        <BookOpen className="text-[#23466e]" size={19}/>
        <h2 className="flex-1 text-base font-bold">{search?"메뉴·기능 찾기":"이 화면 도움말"}</h2>
        <button type="button" aria-label="도움말 닫기" onClick={close} className="rounded-lg border p-2 hover:bg-slate-50"><X size={16}/></button>
      </div>
      {search ? <Suspense fallback={<p role="status">검색 여는 중…</p>}><Finder overlay/></Suspense> : <>
        {item && year && <AccountHint key={item+year+budgetId} item={item} year={year} budgetId={budgetId}/>}
        <h3 className="text-lg font-bold text-[#23466e]">{title}</h3>
        <ol className="my-4 space-y-4">{steps.map((step,i)=><li className="flex gap-3" key={step}>
          <span className="size-6 shrink-0 rounded-full bg-slate-100 text-center font-bold text-[#23466e]">{i+1}</span>{step}</li>)}</ol>
        <nav aria-label="관련 도움말" className="grid divide-y border-y font-semibold text-[#23466e] [&_a]:py-3">
          <a target="_blank" rel="noreferrer" href={link}>상세 절차 보기 ↗</a>
          {finance && <>
            {!item && <a target="_blank" rel="noreferrer" href={guidePath}>운영비 사용 매뉴얼 ↗</a>}
            <a target="_blank" rel="noreferrer" href={chapterLink(9,7)}>증빙과 보완 기준 ↗</a>
            <a target="_blank" rel="noreferrer" href={chapterLink(8,3)}>예산 부족 해결 방법 ↗</a>
          </>}
          <a target="_blank" rel="noreferrer" href="/help?view=faq">자주 묻는 질문 ↗</a>
          <a target="_blank" rel="noreferrer" href="/help?view=updates">업데이트 내역 ↗</a>
          <a target="_blank" rel="noreferrer" href="/help">도움말 홈 ↗</a>
        </nav>
      </>}
      <p className="mt-4 text-xs text-slate-500">작성 중인 화면을 유지하도록 새 탭에서 엽니다.</p>
    </div>
  </dialog>;
}
