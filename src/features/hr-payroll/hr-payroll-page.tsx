"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createPortal, flushSync } from "react-dom";
import { ErpShell } from "@/components/erp-shell";
import { payrollAction } from "@/app/hr-payroll/actions";
import { amount, budgets, classify, kinds, ledger, net, rateAt, sections, won, workbook,
  type Command, type HrPayrollSection, type Line, type Result, type Snapshot } from "./hr-payroll-data";
import { Matching } from "./matching";
import { BonusPage } from "./bonus-page";
import { SettlementPage } from "./settlement-page";
import { eligible, previousPeriod } from "./settlement";
import { Employees, EntryForm } from "./payroll-forms";
import s from "./payroll.module.css";

type Props = { data: Snapshot; initialSection: HrPayrollSection; year: number; filter?: string };
export type Tools = { data: Snapshot; year: number; run: (command: Command) => void };
const href = (year:number, section:HrPayrollSection, filter="") =>
  "/hr-payroll?year=" + year + "&section=" + section + (filter ? "&filter=" + encodeURIComponent(filter) : "");
const actions: Record<string,string> = { person:"임직원 관리", rate:"보수 기준 저장", entry:"급여대장 등록",
  notice:"급여·보험료 등록", remit:"보험료 출금 연결", cancelNotice:"고지 등록 취소",
  remove:"등록 취소", match:"출금 연결", review:"독립 검토", unmatch:"연결 해제" };

export function HrPayrollPage({ data, initialSection: section, year, filter }: Props) {
  const router = useRouter();
  const [busy,start] = useTransition();
  const [result,setResult] = useState<Result>();
  const [printing,setPrinting] = useState<{lines:Line[];slip:boolean}>();
  const lines = ledger(data);
  const annual = lines.filter(e => e.period.startsWith(String(year)));
  const page = Object.keys(sections) as HrPayrollSection[];
  const selected = filter === "open" ? lines.filter(e => e.remaining > 0 && Number(e.period.slice(0,4))<=year)
    : filter && Object.hasOwn(kinds,filter) ? annual.filter(e=>e.kind===filter)
    : filter?.startsWith("id-") ? annual.filter(e=>"id-"+e.id===filter) : annual;
  const exported = section==="payroll-ledger" ? selected : section==="bonus" ? annual.filter(e=>e.kind==="bonus") : annual;
  const run = (command: Command) => {
    if (busy) return;
    setResult(undefined);
    start(async()=>{
      try {
        const response = await payrollAction(year,data.revision,command);
        setResult(response);
        if (response.ok || response.refresh) router.refresh();
      } catch { setResult({ok:false,message:"처리 결과를 확인하려면 새로고침해 주세요."}); }
    });
  };
  function print(rows:Line[],slip=false) {
    flushSync(()=>setPrinting({lines:rows,slip}));
    try { window.print(); } finally { setPrinting(undefined); }
  }
  async function exportData() {
    try {
      const {default:write}=await import("write-excel-file/browser");
      await write(workbook(exported,year),{fontFamily:"맑은 고딕",fontSize:10}).toFile(year+"년 인건비 내역.xlsx");
    } catch { setResult({ok:false,message:"엑셀 저장에 실패했습니다. 다시 시도해 주세요."}); }
  }
  const tools = {data,year,run};
  return <ErpShell activeDetailLabel={sections[section]} activeLabel="회계·자금" activeWorkspaceLabel="인사·급여">
    <fieldset className={s.root} disabled={busy} aria-busy={busy}>
      <header className={s.panel}>
        <div className={s.head}>
          <div><small>회계·자금  /  인사·급여</small><h1>{sections[section]}</h1></div>
          <div className={s.actions}>
            <select aria-label="조회 연도" value={year} onChange={e=>router.push(href(Number(e.target.value),section))}>
              {Array.from({length:Math.min(2099,Math.max(2027,year+1))-Math.max(2000,Math.min(2025,year-1))+1},(_,i)=>Math.max(2000,Math.min(2025,year-1))+i)
                .map(y=><option key={y} value={y}>{y}년</option>)}
            </select>
            <button type="button" onClick={()=>router.refresh()}>새로고침</button>
            <button type="button" disabled={!exported.length} onClick={exportData}>대장 엑셀</button>
            <button type="button" disabled={!exported.length} onClick={()=>print(exported)}>대장 인쇄</button>
          </div>
        </div>
        <nav className={s.tabs} aria-label="인건비 관리">
          {page.map(key=><Link key={key} href={href(year,key)} prefetch={false} aria-current={section===key?"page":undefined}>{sections[key]}</Link>)}
        </nav>
      </header>
      {busy ? <div className={s.notice} role="status">처리 중입니다…</div> : result && <div className={s.notice} role={result.ok?"status":"alert"}>
        {result.message} {result.resolutionId && <Link href={"/finance/expense-resolutions?resolutionId="+encodeURIComponent(result.resolutionId)}>결의서 열기</Link>}
      </div>}
      {section==="summary" && <Summary {...tools} annual={annual} lines={lines}/>}
      {section==="employees" && <Employees {...tools} key={data.revision}/>}
      {section==="payroll-entry" && <EntryForm {...tools} key={data.revision}/>}
      {section==="bonus" && <BonusPage {...tools} lines={exported}/>}
      {section==="matching" && <Matching {...tools} lines={lines} key={data.revision}/>}
      {section==="settlement" && <SettlementPage {...tools} lines={lines} />}
      {section==="payroll-ledger" && <section className={s.panel}>
        <div className={s.head}><h2>{filter==="open"?"미지급 내역 · 이전 연도 포함":"귀속월별 급여대장"} · {selected.length}건</h2>
          <Link className={s.action} href={href(year,"payroll-entry")}>급여 등록</Link></div>
        <div className={s.tabs}>
          {Object.entries({all:"전체",open:"미지급·이월",...kinds}).map(([key,title])=>
            <Link key={key} aria-current={(filter||"all")===key?"page":undefined} href={href(year,"payroll-ledger",key)}>{title}</Link>)}
        </div>
        <p className={s.note}>총액 {won(amount(selected,e=>e.gross))} · 공제 {won(amount(selected,e=>e.gross-net(e)))} · 출금 {won(amount(selected,e=>e.paid))} · 미지급 {won(amount(selected,e=>e.remaining))}</p>
        <div className={s.stack}>
          {!selected.length && <p>해당 조건에 등록된 내역이 없습니다.</p>}
          {selected.map(e=><article key={e.id} className={s.card}>
            <div className={s.head}>
              <h3>{e.period.slice(0,7)}　{e.name} · {e.label} <span className={s.tag} data-state={e.status}>{e.status}</span></h3>
              <div className={s.row}>
                <strong>미지급 {won(e.remaining)}</strong>
                <button onClick={()=>print([e],true)}>명세서 · PDF</button>
                {!e.paidBy.length && <button className={s.danger} onClick={()=>{if(window.confirm(e.name+" "+e.period.slice(0,7)+" "+e.label+" 등록을 취소할까요?")) run({op:"remove",id:e.id});}}>등록 취소</button>}
              </div>
            </div>
            <p>총액 {won(e.gross)} · 세금 {won(e.tax)} · 본인 보험료 {won(e.insurance)} · 기타공제 {won(e.other)}</p>
            <p>실지급 예정 {won(net(e))} · 연결한 출금 {won(e.paid)} · {budgets[e.budget_code]} {e.prior_ref && " · 기존 비용 반영 "+e.prior_ref}</p>
            {e.note && <p>{e.note}</p>}
            {e.paidBy.map(({source:b,value})=><div className={s.row} key={b.id}>
              <span>{b.date} · {won(value)} {b.links.some(l=>l.changed) && " · 원본 확인"}</span>
              {b.documents.map(d=><Link key={d.id} href={"/finance/expense-resolutions?resolutionId="+encodeURIComponent(d.id)}>{d.no} · {d.status} · {d.voucher||"전표 대기"}</Link>)}
              <Link href={href(Number(b.date.slice(0,4)),"matching")+"#bank-"+b.id}>출금 대조</Link>
            </div>)}
          </article>)}
        </div>
      </section>}
      <details className={s.panel}><summary>인건비 변경 이력 · 최근 30건</summary>
        {!data.history.length && <p>아직 등록한 변경 사항이 없습니다.</p>}
        {data.history.map(h=><p key={h.revision}>{new Date(h.created_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})} · {h.display_name} · {actions[h.action]} · #{h.revision}</p>)}
      </details>
    </fieldset>
    {printing && createPortal(<div className={"print-modal-shell "+s.paper}>
      <h1>{printing.slip?printing.lines[0].name+" "+printing.lines[0].label+" 명세서":year+"년 인건비 대장"}</h1>
      <p>내부용 · 금액 단위 원</p>
      <table><thead><tr>{["귀속월","성명","항목","총액","세금","보험","기타","실지급 예정","출금","미지급"].map(v=><th key={v}>{v}</th>)}</tr></thead>
        <tbody>{printing.lines.map(e=><tr key={e.id}><td>{e.period.slice(0,7)}</td><td>{e.name}</td><td>{e.label}</td>
          {[e.gross,e.tax,e.insurance,e.other,net(e),e.paid,e.remaining].map((n,i)=><td key={i}>{n.toLocaleString("ko-KR")}</td>)}</tr>)}</tbody></table>
      <p>총액 {won(amount(printing.lines,e=>e.gross))} · 지급 예정 {won(amount(printing.lines,net))} · 미지급 {won(amount(printing.lines,e=>e.remaining))}</p>
      {printing.slip && printing.lines[0].paidBy.map(p=><p key={p.source.id}>{p.source.date} · {won(p.value)} · {p.source.documents.map(d=>d.no).join(", ")}</p>)}
    </div>,document.body)}
  </ErpShell>;
}

function Summary({data,year,annual,lines}:Tools & {annual:Line[];lines:Line[]}) {
  const sources = data.bank.filter(b=>b.date.startsWith(String(year)) && !b.links.length && !classify(b,data.people).loan);
  const open = lines.filter(e=>e.remaining>0 && Number(e.period.slice(0,4))<=year);
  const months = Array.from({length:12},(_,i)=>year+"-"+String(i+1).padStart(2,"0"));
  const last = annual.filter(e=>e.kind==="salary").map(e=>e.period).sort().at(-1);
  const month = last ? new Date(Date.UTC(Number(last.slice(0,4)),Number(last.slice(5,7)),1)).toISOString().slice(0,7) : months[0];
  const forecast = amount(data.people.filter(p=>eligible(p,month)),p=>rateAt(data.rates,p.id,month)?.gross??0);
  return <>
    <div className={s.metrics}>
      <div><small>현재 승인 예산</small><strong>{data.budgets.length?won(amount(data.budgets,b=>b.amount)):"미등록"}</strong></div>
      <div><small>공식 예산 집행액</small><strong>{data.budgets.length?won(amount(data.budgets,b=>b.used)):"미집계"}</strong></div>
      <div><small>대장 연결 출금 · 귀속연도 기준</small><strong>{won(amount(annual,e=>e.paid))}</strong></div>
      <div><small>미지급 · 이전 연도 포함</small><strong data-warn={!!open.length}>{won(amount(open,e=>e.remaining))}</strong>
        <Link href={href(year,"payroll-ledger","open")}>미지급 {open.length}건 보기</Link></div>
    </div>
    <section className={s.panel}>
      <div className={s.head}><h2>임직원별 월 급여</h2>
        <Link className={s.action} href={href(year,"matching")}>출금 대조 {sources.length}건 · {won(amount(sources,b=>b.amount))} →</Link></div>
      <div className={s.scroll}><table><thead><tr><th>임직원</th><th>급여 세목</th>
        {months.map((m,i)=><th key={m}>{i+1}월</th>)}<th data-num>출금 합계</th></tr></thead>
        <tbody>{data.people.map(p=>{
          const salary=annual.filter(e=>e.person===p.id && e.kind==="salary");
          const rate=rateAt(data.rates,p.id,months[11]);
          return <tr key={p.id}><td><strong>{p.name}</strong><small>{p.title}</small></td><td>{rate?budgets[rate.code]:"기준 미등록"}</td>
            {months.map(m=>{
              const e=salary.find(v=>v.period.startsWith(m));
              return <td key={m}>{e?<Link className={s.cell} data-state={e.status} title={won(e.paid)} href={href(year,"payroll-ledger","id-"+e.id)}>{e.status==="지급완료"?"완료":e.status}</Link>:<span className={s.muted}>{previousPeriod(p,m)??"—"}</span>}</td>;
            })}<td data-num>{won(amount(salary,e=>e.paid))}</td></tr>;
        })}</tbody></table></div>
      <p className={s.note}>— 표시는 대장 미등록입니다. {month} 기준 월 급여 총액 예상 {won(forecast)} · 공제 전, 지급수수료와 적용 전 기간 제외　<Link href={href(year,"settlement")}>4대보험 정산 보기</Link></p>
      {!annual.length && <p>실제 급여대장을 등록한 뒤 통장 출금과 대조해 주세요. <Link href={href(year,"payroll-entry")}>급여 등록 →</Link></p>}
    </section>
    <section className={s.panel}><div className={s.head}><h2>인건비 예산과 집행</h2>
      {data.proposal && <Link href="/finance/reports?section=budget">변경안 · {{PENDING:"의결 대기",APPROVED:"가결",REJECTED:"부결"}[data.proposal.status]} · {won(amount(Object.values(data.proposal.lines),v=>v))} →</Link>}</div>
      <div className={s.scroll}><table><thead><tr><th>세목</th><th data-num>승인 예산</th><th data-num>집행액</th><th data-num>승인액 − 집행액</th><th data-num>대장 총액</th><th>공식 귀속</th></tr></thead>
        <tbody>{Object.entries(budgets).map(([code,label])=>{
          const b=data.budgets.find(v=>v.code===code);
          return <tr key={code}><td>{label}</td><td data-num>{b?won(b.amount):"—"}</td><td data-num>{b?won(b.used):"—"}</td>
            <td data-num>{b?won(b.amount-b.used):"—"}</td><td data-num>{won(amount(annual.filter(e=>e.budget_code===code),e=>e.gross))}</td>
            <td>{b?.status==="CONFIRMED"?"연결 가능":b?"기준 확인":"예산 미등록"}</td></tr>;
        })}</tbody></table></div>
      <small>승인액에서 집행액만 뺀 금액입니다. 상신 대기·예약액을 포함한 가용액은 예산집행 현황에서 확인하세요.</small>
    </section>
  </>;
}
