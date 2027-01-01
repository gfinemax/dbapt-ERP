import { compiler } from "markdown-to-jsx";
import { ArrowRight, BookOpen, CircleHelp, ClipboardCheck, Search } from "lucide-react";
import { ErpShell } from "@/components/erp-shell";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { canReadExpenses, chapterLink, chapters, menus, policyLinks, recommendations, terms } from "./catalog";
import { guidePath, helpMenus } from "./navigation";
import { chapter, feedbackSummary, revisions } from "./repository";
import { Manager, Print, Reaction, Recent } from "./controls";
import { Finder } from "./finder";
import { Coverage, QuickGuide } from "./overview";
import { Updates } from "./updates";
import { newsFor } from "./news";
import styles from "./help.module.css";

export const metadata = { title:"도움말 | 대방동 지역주택조합 ERP", robots:{index:false} };
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const link = "flex items-center justify-between gap-2 rounded-lg py-2 text-sm font-semibold text-[#23466e] hover:underline";
const cards = [
  ["메뉴·기능 찾기","원하는 화면으로 바로 이동","find",Search],
  ["프로그램 사용법","화면별 순서와 완료 방법","manual",BookOpen],
  ["업무 처리기준","운영비·증빙·예산 판단 기준","policy",ClipboardCheck],
  ["자주 묻는 질문","오류와 보완 방법","faq",CircleHelp],
] as const;

function markdown(source:string) {
  return compiler(source,{disableParsingRawHTML:true,overrides:{h3:"h4",h4:"h5"}});
}

function Article({doc,account,all=false}:{doc:Awaited<ReturnType<typeof chapter>>;account?:string;all?:boolean}) {
  const {id}=doc;
  return <article id={doc.id} className={panel+" scroll-mt-36 print:break-before-page"}>
    <h2 className="mb-4 text-xl font-bold">{doc.title}</h2>
    {!all && doc.sections.length>1 && <nav aria-label="이 장의 목차" className="mb-5 flex flex-wrap gap-2 print:hidden">
      {doc.sections.map(s=><a key={s.anchor} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold hover:bg-blue-50" href={"#"+s.anchor}>{s.title}</a>)}
    </nav>}
    <div className={styles.copy}>
      {markdown(doc.intro)}
      {doc.sections.map(s=><section key={s.anchor} id={s.anchor} className="scroll-mt-36">
        <h3>{s.title}</h3>{markdown(s.body)}
      </section>)}
    </div>
    {id!=="CHANGELOG" && <Reaction id={id} account={account}/>}
    <a href="#top" className={link+" mt-2 print:hidden"}>맨 위로 ↑</a>
  </article>;
}

async function Published({category,org}:{category:string;org:string}) {
  const rows=await revisions(org).catch(()=>null);
  if(!rows) return <p role="alert">추가 게시글을 불러올 수 없습니다. 다시 시도하세요.</p>;
  return rows.filter(row=>row.category===category).map(row=><article key={row.topic} id={"topic-"+row.topic} className={panel+" scroll-mt-36"}>
    <h2 className="font-bold">{row.title}</h2>
    <p className="my-2 text-xs text-slate-500">게시일 {new Date(row.created_at).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"})} · {row.revision}차</p>
    <p className="whitespace-pre-wrap break-words text-sm leading-7">{row.body}</p>
    <Reaction id={row.topic}/>
  </article>);
}

async function Management({org}:{org:string}) {
  const [rows,stats] = await Promise.all([revisions(org,true),feedbackSummary(org)]);
  const titles=new Map(rows.map(row=>[row.topic,row.title]));
  for(const id of chapters) if(stats.some(([key])=>key.endsWith(" · "+id))) titles.set(id,(await chapter(id)).title);
  const drafts=rows.filter((row,i)=>!row.published && rows.findIndex(r=>r.topic===row.topic)===i).length;
  return <>
    <Coverage drafts={drafts}/>
    <div className={panel}>
    <h2 className="mb-3 font-bold">FAQ와 업무 기준 편집</h2>
    <Manager rows={rows}/>
    <h2 className="mb-3 mt-6 font-bold">검색 결과가 없을 때 제안한 단어와 설명서 평가</h2>
    {!stats.length && <p className="text-sm text-slate-500">아직 접수된 의견이 없습니다.</p>}
    {stats.map(([key,count])=>{
      const label=key.split(" · ")[0], id=key.slice(label.length+3);
      return <p className="border-t py-2 text-sm" key={key}>{label} · {titles.get(id)??id}　{count}명</p>;
    })}
  </div></>;
}

type Query = {view?:string;chapter?:string;feature?:string};
export default async function HelpPage({searchParams}: {searchParams:Promise<Query>}) {
  const actor=await reimbursementIdentity();
  if (!actor?.active) return <main className="px-4 py-12">
    <ReimbursementLogin title="도움말" description="조합 내부 도움말을 보려면 ERP 계정으로 로그인해 주세요."/>
  </main>;
  const org=actor.organization_id;
  const admin=actor.permissions.includes("ADMIN");
  const operating=canReadExpenses(actor.permissions);
  const query=await searchParams;
  const id=chapters.find(name=>name===query.chapter);
  const view=id ? (id===chapters[8]?"policy":id===chapters[7]?"faq":"manual") :
    query.view==="all" ? "all" : query.view==="manage" && !admin ? "" : query.view;
  const active=helpMenus(operating,admin).find(m=>m.href==="/help?view="+(view==="all"?"manual":view))?.label;
  const account=org+":"+actor.user_id;
  const docs=(view==="manual" || view==="all") ? await Promise.all(chapters.slice(0,view==="manual"?7:9).map(chapter)) : [];
  const accessible=menus(actor.permissions);
  const news=(!active || view==="updates") ? await newsFor(actor).catch(()=>null) : null;
  return <ErpShell activeLabel="도움말" activeDetailLabel={active??"도움말 홈"} userLabel={actor.display_name} helpAccess={{operating,admin}}>
    <div id="top" className={styles.root+" mx-auto max-w-6xl scroll-mt-36 space-y-4 text-slate-900"}>
      {!active ? <>
        <div className={panel}>
          <h1 className="text-2xl font-bold tracking-tight text-[#183956]">무엇을 도와드릴까요?</h1>
          <p className="mb-5 mt-2 text-sm text-slate-600">메뉴 이름을 몰라도 하려는 업무를 입력해 보세요. 어느 화면에서든 Ctrl + K로 찾을 수 있습니다.</p>
          <Finder/>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(([title,desc,target,Icon])=><a className={panel+" group hover:border-[#23466e]"} key={target} href={"/help?view="+target}>
            <div className="mb-4 flex items-center justify-between text-[#23466e]"><Icon size={23}/><ArrowRight size={17} className="text-slate-400 group-hover:text-[#23466e]"/></div>
            <h2 className="font-bold">{title}</h2><p className="mt-1 text-sm text-slate-600">{desc}</p>
          </a>)}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className={panel}><h2 className="mb-2 font-bold">내 업무에 필요한 도움말</h2>
            {recommendations(actor.permissions).map(([name,url])=><a className={link} key={url} href={url}>{name}<ArrowRight size={15}/></a>)}
          </section>
          <section className={panel}><h2 className="mb-2 font-bold">업무 기준 바로가기</h2>
            {operating && <a className={link} href={guidePath}>운영비 사용 매뉴얼<ArrowRight size={15}/></a>}
            {policyLinks.slice(1,4).map(([label,n])=><a className={link} key={n} href={chapterLink(9,n)}>{label}<ArrowRight size={15}/></a>)}
          </section>
        </div>
        {operating && <section className={panel}>
          <h2 className="font-bold">통장 선출금 지출의 처리 순서</h2>
          <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {[["원본 대조","전체 거래내역","작성자 · 거래일과 금액 확인"],["결의서 상신","지출결의서 관리","작성자 · 사용 목적과 증빙 확인"],
              ["검토·승인","통합 결재함","결재자 · 예산과 중복 지급 검토"],["전표 확인","수입·지출 전표관리","회계 담당자 · 자동확정 결과와 예외 확인"]].map(([step,name,desc],i)=>{
                const menu=accessible.find(m=>m.title===name);
                return <li className="rounded-xl bg-slate-50 p-4 text-sm" key={step}><b>{i+1}. {step}</b><p className="my-1 text-xs leading-5 text-slate-600">{desc}</p>
                  {menu && <a className={link} href={menu.href}>{name} →</a>}</li>;
              })}
          </ol></section>}
        <Updates initial={news} compact/>
        <Recent account={account} titles={["빠른 시작","기초정보 준비","기안·결재","회계·지급·전표","조합원 관리","인사·급여와 보고서","역할별 업무와 상태","문제 해결","지출·정산 운영기준"]}/>
        <div className="flex flex-wrap gap-5 px-1">
          <a className={link} href="/help?view=all">전체 설명서 · 인쇄</a><a className={link} href="/help?view=terms">용어사전</a>
        </div>
      </> : <>
        <header className="flex flex-wrap items-center gap-3 print:hidden">
          <a href="/help" className="text-sm text-slate-600">도움말 홈</a><span aria-hidden>›</span>
          <h1 className="mr-auto text-xl font-bold">{view==="all"?"전체 사용 설명서":active}</h1>
          {view==="manual" && <a className={link} href="/help?view=all">전체 설명서 보기</a>}
          {view!=="find" && view!=="manage" && <Print/>}
        </header>
        {view==="find" && <div className={panel}><Finder directory/></div>}
        {(view==="manual" || view==="all") && <nav aria-label="설명서 목차" className={panel+" grid gap-x-5 sm:grid-cols-2 print:hidden"}>
          {docs.slice(0,view==="all"?9:7).map((doc,i)=><a aria-current={id===doc.id?"page":undefined} className={link+" aria-[current=page]:underline"} key={doc.id} href={view==="all"?"#"+doc.id:chapterLink(i+1)}>{doc.title}</a>)}
        </nav>}
        {view==="all" && docs.map(doc=><Article all key={doc.id} doc={doc}/>)}
        {view==="manual" && (id
          ? <Article key={id} doc={docs.find(doc=>doc.id===id)??docs[0]} account={account}/>
          : <QuickGuide menu={accessible} selected={query.feature}/>)}
        {view==="policy" && <section className={panel+" grid gap-x-5 sm:grid-cols-2 print:hidden"}>
          {operating && <a href={guidePath} className={link}>운영비 사용 매뉴얼 →</a>}
          {policyLinks.map(([label,n])=><a key={n} className={link} href={chapterLink(9,n)}>{label}</a>)}
        </section>}
        {(view==="faq" || view==="policy") && <>
          <Published category={view} org={org}/>
          <Article doc={await chapter(chapters[view==="faq"?7:8])} account={account}/>
        </>}
        {view==="terms" && <dl className={panel+" divide-y"}>{terms.map(([name,meaning],i)=>
          <div className="grid scroll-mt-36 gap-2 py-4 text-sm sm:grid-cols-[9rem_1fr]" id={"term-"+i} key={name}><dt className="font-bold">{name}</dt><dd>{meaning}</dd></div>)}</dl>}
        {view==="updates" && <><Updates initial={news}/><details className={panel}><summary className="cursor-pointer font-bold">전체 변경 기록</summary><Article doc={await chapter("CHANGELOG")}/></details></>}
        {admin && view==="manage" && <Management org={org}/>}
      </>}
    </div>
  </ErpShell>;
}
