"use client";

import { lazy, Suspense, useEffect, useRef } from "react";
import { BookOpen, X } from "lucide-react";
import { guidePath } from "./navigation";
import { chapterLink } from "./catalog";
import { AccountHint } from "./account-hint";
const Finder = lazy(()=>import("./finder").then(m=>({default:m.Finder})));

const topics = {
  expense: ["지출결의서 작성",4,2,["원본 거래와 거래일, 공급처, 금액을 대조합니다.","사용 목적과 예산 귀속을 확인하고 증빙을 연결합니다.","기지급 건은 원본 출금을 확인한 뒤 저장하고 상신합니다."]],
  blocked: ["상신할 수 없을 때",4,10,["문서별 보완 사유와 결재 계정 연결 상태를 확인합니다.","누락된 필드와 증빙을 보완하고 예산 귀속을 점검합니다.","보완 저장 및 재검증 후 상신 대상을 확인합니다. 상신 결과에서 실패 건만 다시 확인하세요."]],
  approval: ["기안·결재",3,3,["통합 결재함에서 내 결재대기를 확인합니다.","원문과 증빙, 결재선, 예산을 검토합니다.","승인 또는 사유를 입력해 반려하고 처리이력을 확인합니다."]],
  draft: ["새 기안",3,2,["문서 유형과 제목을 정합니다.","목적과 금액, 관련 자료를 입력합니다.","결재선을 확인한 뒤 상신합니다."]],
  member: ["조합원 관리",5,1,["이름이나 관리번호로 검색합니다.","동명이인은 추가 정보로 구분합니다.","상세 화면에서 등록 정보와 이력을 확인합니다."]],
  budget: ["예산 확인",9,4,["지출의 귀속 연도와 예산항목을 확인합니다.","집행액과 결재 중인 금액을 함께 확인합니다.","잔액이 부족하면 예산 조정 절차를 확인합니다."]],
  payment: ["지급 처리",4,7,["승인 상태와 지급 대상을 확인합니다.","기존 출금 여부를 먼저 확인합니다.","실제 지급 결과와 원본 거래를 대조합니다."]],
  basic: ["기준정보",2,1,["등록 전 기존 항목을 검색합니다.","중복이 있는지 확인한 후 등록합니다.","지출 화면에서 연결할 수 있는지 확인합니다."]],
  ledger: ["전표와 은행거래",4,9,["거래일과 금액으로 원본을 찾습니다.","전표와 통장 거래의 연결 및 중복을 확인합니다.","미확정 건의 사유와 정정 필요 여부를 검토합니다."]],
  reports: ["인사·급여와 보고서",6,undefined,["대상 기간과 조회 조건을 설정합니다.","집계 결과를 원본과 대조합니다."]],
  home: ["ERP 빠른 시작",1,5,["Ctrl + K로 업무를 검색합니다.","별표로 자주 쓰는 화면을 즐겨찾기에 추가합니다.","업무 처리기준에서 증빙과 처리 순서를 확인합니다."]],
} as const;

function topicFor(context?:string) {
  if (context==="blocked" || context==="expense") return context;
  const path = window.location.pathname+window.location.search;
  if (path.startsWith(guidePath) || /budget/.test(path)) return "budget";
  if (path.startsWith("/approval/new")) return "draft";
  if (path.startsWith("/approval")) return "approval";
  if (path.startsWith("/members")) return "member";
  if (path.startsWith("/basic-info")) return "basic";
  if (/hr-payroll|reports/.test(path)) return "reports";
  if (/payments/.test(path)) return "payment";
  if (/expense|evidence/.test(path)) return "expense";
  return path.startsWith("/finance") ? "ledger" : "home";
}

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
  const key = topicFor(context);
  const [title,number,section,steps] = topics[key];
  const finance = ["budget","expense","blocked","ledger","payment"].includes(key);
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
          <a target="_blank" rel="noreferrer" href={chapterLink(number,section)}>상세 절차 보기 ↗</a>
          {finance && <>
            {!item && <a target="_blank" rel="noreferrer" href={guidePath}>운영비 사용 매뉴얼 ↗</a>}
            <a target="_blank" rel="noreferrer" href={chapterLink(9,7)}>증빙과 보완 기준 ↗</a>
            <a target="_blank" rel="noreferrer" href={chapterLink(8,3)}>예산 부족 해결 방법 ↗</a>
          </>}
          <a target="_blank" rel="noreferrer" href="/help?view=faq">자주 묻는 질문 ↗</a>
          <a target="_blank" rel="noreferrer" href="/help">도움말 홈 ↗</a>
        </nav>
      </>}
      <p className="mt-4 text-xs text-slate-500">작성 중인 화면을 유지하도록 새 탭에서 엽니다.</p>
    </div>
  </dialog>;
}
