"use client";

import { useActionState, useEffect, useState, useSyncExternalStore } from "react";
import { Printer } from "lucide-react";
import type { Revision } from "./repository";
import { chapters } from "./catalog";
import { feedback, saveTopic } from "./actions";

const button = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#23466e] hover:bg-slate-50 disabled:opacity-50";
export function Print() {
  return <button className={button+" inline-flex items-center gap-2 print:hidden"} type="button" onClick={()=>window.print()}><Printer size={15}/>인쇄</button>;
}

const subscribe = ()=>()=>{};
const key = (account:string)=>"erp.help."+account;
function recent(account:string) {
  try { return sessionStorage.getItem(key(account)) ?? ""; } catch { return ""; }
}

export function Recent({account,titles}:{account:string;titles:string[]}) {
  const ids=useSyncExternalStore(subscribe,()=>recent(account),()=>"");
  if(!ids) return null;
  return <section className="rounded-2xl border bg-white p-5"><h2 className="font-bold">최근 열람한 설명서</h2>
    {ids.split(",").filter(id=>chapters.includes(id)).map(id=><a key={id} href={"/help?chapter="+id}
      className="block py-2 text-sm text-[#23466e] hover:underline">{titles[chapters.indexOf(id)]}</a>)}</section>;
}

export function Reaction({id,account}:{id:string;account?:string}) {
  const [message,setMessage]=useState("");
  useEffect(()=>{
    if(!account || !chapters.includes(id)) return;
    try {
      const ids = [id,...recent(account).split(",").filter(name=>name && name!==id)].slice(0,4);
      sessionStorage.setItem(key(account),ids.join(","));
    } catch { /* Optional history. */ }
  },[id,account]);
  async function vote(value:boolean) {
    const ok = await feedback(id,value).catch(()=>false);
    setMessage(ok?"의견을 반영했습니다.":"저장할 수 없습니다. 다시 시도하세요.");
  }
  return <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4 text-sm print:hidden">
    도움이 되었나요?
    <button type="button" className={button} onClick={()=>vote(true)}>예</button>
    <button type="button" className={button} onClick={()=>vote(false)}>보완 필요</button>
    <span role="status">{message}</span>
  </div>;
}

function Edit({history}:{history:Revision[]}) {
  const [result,submit,busy]=useActionState(saveTopic,"");
  const [index,setIndex]=useState(0);
  const latest=history[0], selected=history[index];
  return <form action={submit} className="grid gap-3 pt-4 text-sm [&_input]:rounded-lg [&_input]:border [&_input]:p-2">
    <input type="hidden" name="topic" value={latest?.topic??""}/>
    <input type="hidden" name="revision" value={latest?.revision??0}/>
    {latest ? <>
      <input type="hidden" name="category" value={latest.category}/>
      <label className="grid gap-1">이전 내용 불러오기
        <select className="w-full rounded-lg border p-2" value={index} onChange={e=>setIndex(Number(e.target.value))}>
          {history.map((row,i)=><option value={i} key={row.revision}>{row.revision}차 · {row.published?"게시":"초안"} · {row.author_name} · {new Date(row.created_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}</option>)}
        </select>
      </label>
      <p>변경 사유　{selected.reason}</p>
      {index>0 && <div className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3"><strong>현재 최신본 · {latest.title}</strong><p>{latest.body}</p>아래 내용을 게시하면 새 버전으로 복원됩니다.</div>}
    </> : <label>분류　<select className="rounded-lg border p-2" name="category"><option value="faq">자주 묻는 질문</option><option value="policy">업무 처리기준</option></select></label>}
    <div className="grid gap-3" key={selected?.revision}>
      <label className="grid gap-1">제목<input name="title" required maxLength={100} defaultValue={selected?.title}/></label>
      <label className="grid gap-1">내용<textarea name="body" className="rounded-lg border p-2" rows={6} required maxLength={3000} defaultValue={selected?.body}/></label>
      <label className="grid gap-1">변경 사유<input name="reason" required maxLength={200}/></label>
    </div>
    <div className="flex items-center gap-2">
      <button className={button} name="mode" value="draft" disabled={busy}>초안 저장</button>
      <button className="rounded-lg bg-[#23466e] px-4 py-2 font-bold text-white" name="mode" value="publish" disabled={busy}>게시하기</button>
      <span role="status">{result}</span>
    </div>
  </form>;
}

export function Manager({rows}:{rows:Revision[]}) {
  return <div className="space-y-3">
    <p className="text-sm leading-6 text-slate-600">초안은 관리자만 볼 수 있습니다. 게시 전까지 기존 게시본이 유지됩니다. 승인된 기준만 게시하고 개인 정보는 입력하지 마세요.</p>
    <details className="rounded-xl border p-4"><summary className="cursor-pointer font-bold text-[#23466e]">＋ FAQ·업무 기준 등록</summary><Edit history={[]}/></details>
    {[...new Set(rows.map(row=>row.topic))].map(topic=>{
      const history=rows.filter(row=>row.topic===topic);
      const latest=history[0];
      return <details key={topic} className="rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">{latest.published?"게시":"검토 중"} · {latest.title} ({history.length})</summary>
        <Edit key={latest.revision} history={history}/>
      </details>;
    })}
  </div>;
}
