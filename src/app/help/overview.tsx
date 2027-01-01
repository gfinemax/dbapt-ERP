import type { Result } from "./catalog";
import { features } from "./features";
import { featureAnchor } from "./news";
import coverage from "./coverage.json";

type State = {date:string;heading:string;pending:boolean};
const states:Record<string,State> = coverage.features;
const panel="rounded-2xl border bg-white p-5 text-sm";
const link="font-semibold text-[#23466e] hover:underline";
export function QuickGuide({menu,selected}:{menu:Result[];selected?:string}) {
  return <section className={panel}>
    <h2 className="mb-3 font-bold">기능별 빠른 안내</h2>
    <p className="mb-4 text-slate-600">내가 사용할 수 있는 메뉴를 선택해 절차를 확인하세요.</p>
    <div className="divide-y">
      {menu.map(m=>{
        const f=features.find(row=>row.href===m.href);
        if(!f) return null;
        return <details key={m.href} open={selected===featureAnchor(m.href)} id={featureAnchor(m.href)} className="group scroll-mt-40 py-3 target:bg-blue-50">
          <summary className="cursor-pointer font-semibold text-slate-800">{m.title}
            <span className="ml-3 text-xs font-normal text-slate-500">{m.path}</span>
          </summary>
          <ol className="my-3 list-decimal space-y-1 pl-6 leading-6">{f.steps.map(step=><li key={step}>{step}</li>)}</ol>
          <div className="flex flex-wrap gap-4 pl-3"><a className={link} href={m.href}>화면 열기 →</a>
            <a className={link} href={f.link}>설명서 · {states[f.href]?.heading}</a>
          </div>
        </details>;
      })}
    </div>
  </section>;
}

export function Coverage({drafts}:{drafts:number}) {
  const pending=features.filter(f=>states[f.href]?.pending);
  const missing=features.filter(f=>!states[f.href] || !states[f.href].heading || !f.steps.every(Boolean));
  const latest=Object.values(states).map(f=>f.date).sort().at(-1);
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold text-[#183956]">도움말 관리 현황</h2>
      <span className="text-xs text-slate-500">마지막 안내 변경 {latest}</span>
    </div>
    <div className="my-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
      {([["운영 메뉴",coverage.menus],["화면·탭 안내",features.length],["연결 누락",missing.length],["변경 검토",pending.length],["게시 대기",drafts]] as const)
        .map(([name,n])=><div key={name} className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-slate-600">{name}</p><b className="text-xl tabular-nums">{n}</b></div>)}
    </div>
    <p className="leading-6 text-slate-600">배포 전 {coverage.pages}개 화면과 이전 주소 {coverage.aliases}건의 연결, 중복, 설명서 링크를 검사했습니다.</p>
    {pending.length>0 && <div className="my-4 rounded-lg bg-amber-50 p-4">
      <h3 className="font-semibold">기능 변경 후 확인할 안내</h3>
      <p className="mt-1">실제 화면과 절차를 대조하고 차이가 있으면 개발 담당자에게 안내 수정을 요청하세요.</p>
      {pending.map(f=><a className="mt-2 block underline" key={f.href} href={f.link}>{f.title} · {states[f.href].date}</a>)}
    </div>}
    <details className="mt-3 border-t pt-3">
      <summary className="cursor-pointer font-bold">화면별 연결 내역</summary>
      <ul className="mt-2 max-h-96 divide-y overflow-auto">
        {features.map(f=><li key={f.href} className="grid gap-2 py-3 sm:grid-cols-[1fr_1fr_auto]">
          <div>{f.title}<span className="block break-all text-xs text-slate-500">{f.href}</span></div>
          <a className={link} href={f.link}>{states[f.href]?.heading ?? "연결 확인 필요"}</a>
          <span className="text-xs text-slate-500">{states[f.href]?.date}</span>
        </li>)}
      </ul>
    </details>
  </section>;
}
