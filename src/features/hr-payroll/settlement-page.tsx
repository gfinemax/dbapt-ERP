import { useState } from "react";
import Link from "next/link";
import { amount, net, rateAt, suggest, won, type Line, type Source } from "./hr-payroll-data";
import type { Tools } from "./hr-payroll-page";
import { Linked } from "./matching";
import { canEstimate, estimatePay, standardBasis, type PayBasis } from "./net-pay";
import { BasisFields } from "./net-pay-fields";
import { breakdown, checkNotice, eligible, feeAt, previousPeriod, headings, parseNoticeRows, premiums, remittanceCandidates, type Notice, type NoticeLine } from "./settlement";
import s from "./payroll.module.css";

type Props=Tools & {lines:Line[]};

export function SettlementPage(props:Props) {
  const {data,year}=props;
  const notices=data.notices?.filter(n=>n.period.startsWith(year+"-"));
  const [month,setMonth]=useState(()=>notices?.[0]?.period.slice(0,7) ??
    data.people.filter(p=>p.active && p.insuredFrom).map(p=>p.insuredFrom!.slice(0,7)).filter(v=>v.startsWith(year+"-")).sort()[0] ??
    data.people.find(p=>p.feePeriod?.start.startsWith(year+"-"))?.feePeriod?.start ?? year+"-01");
  const found=notices?.find(n=>n.period.startsWith(month));
  return <>
    <section className={s.panel}>
      <div className={s.head}><h2>월별 급여와 4대보험</h2>
        <label>귀속월　<select value={month} onChange={e=>setMonth(e.target.value)}>
          {Array.from({length:12},(_,i)=>year+"-"+String(i+1).padStart(2,"0")).map(v=>
            <option key={v} value={v}>{v} {notices?.some(n=>n.period.startsWith(v))?"· 등록":""}</option>)}
        </select></label>
      </div>
      <p>급여대장과 개인별 고지액을 대조합니다. 예산에는 세전 급여와 조합 부담금만 반영하고 본인 부담금은 예수금으로 정산합니다.</p>
      <div className={s.metrics}>{data.people.filter(p=>p.active&&p.insuredFrom).map(p=>{
        const recorded=data.entries.find(e=>e.person===p.id && e.kind==="salary" && e.period.startsWith(month));
        const gross=recorded?.gross??rateAt(data.rates,p.id,month)?.gross;
        const forecast=gross && estimatePay(p,month,gross);
        return <div key={p.id}><b>{p.name} · {p.title}</b><small>{p.insuredFrom?.slice(0,7)}부터 4대보험</small>
          <strong>{previousPeriod(p,month) ?? (gross?"세전 "+won(gross):"보수 기준 확인")}</strong>
          {recorded ? <small>대장 실지급액 {won(net(recorded))}</small> :
            forecast ? <small>기본 조건 예상 세후 {won(forecast.net)}</small> : null}</div>;
      })}</div>
      {data.people.some(p=>canEstimate(p,month)) && <small>기본 조건은 본인 1명, 비과세 0원, 원천징수 100%, 근로자 본인 보험료 전부 적용입니다. 실제 공제액은 급여명세서와 고지서로 확인하세요.</small>}
      {data.people.map(p=>{
        const fee=feeAt(p,month);
        return fee && <div key={p.id} className={s.note}><b>{p.name} · 지급수수료 3.3% · {fee.start} ~ {fee.end}</b>
          <p>월 세전 {won(fee.gross)} · 원천징수 {won(fee.income+fee.local)}</p>
          <strong>소득세 {won(fee.income)} · 지방소득세 {won(fee.local)} · 실지급 {won(fee.net)}</strong>
          <p>지급명세서로 대상자와 귀속월을 확인하세요. 기존 신고분은 급여나 4대보험 비용으로 다시 등록하지 않습니다.</p>
        </div>;
      })}
      {!notices && <p className={s.warn}>현재 미리보기로 계산할 수 있습니다. 정산 저장 기능을 활성화하기 전에는 입력 내역이 저장되지 않습니다.</p>}
      {!data.budgets.some(b=>b.code==="LABOR-STATUTORY"&&b.status==="CONFIRMED") &&
        <p className={s.warn}>조합 부담 보험료의 공식 예산 연결이 필요합니다. 고지 내역을 등록한 뒤 예산이 확정되면 결의서를 작성할 수 있습니다.</p>}
    </section>
    {found ? <Registered key={found.id} {...props} notice={found}/> : data.people.some(p=>eligible(p,month))
      ? <NoticeEditor key={month} {...props} month={month}/> : <p className={s.panel}>해당 월에 등록할 4대보험 대상자가 없습니다.</p>}
  </>;
}

type EditableLine = {
  line:NoticeLine;
  basis?:PayBasis;
  manualTax?:boolean;
  manualPremiums?:number[];
};

function NoticeEditor({month,data,run}:Props & {month:string}) {
  const people=data.people.filter(p=>eligible(p,month));
  const [reference,ref]=useState("");
  const [billed,bill]=useState("");
  const [error,report]=useState("");
  const [checked,confirm]=useState(false);
  const [loading,setLoading]=useState(false);
  const [drafts,setRows]=useState<EditableLine[]>([]);
  const estimates=drafts.map(({basis,line})=>{
    const person=people.find(p=>p.id===line.person);
    return person && basis ? estimatePay(person,month,line.gross,basis) : undefined;
  });
  const rows=drafts.map(({line,manualPremiums,manualTax},i)=>{
    const estimate=estimates[i];
    if (!estimate) return line;
    const employee=[estimate.pension,estimate.health,estimate.care,estimate.employment]
      .map((v,j)=>manualPremiums?.includes(j)?line.employee[j]:v);
    return {...line,employee,tax:manualTax?line.tax:estimate.tax};
  });
  const input={op:"notice" as const,month,reference,billed:Number(billed),rows};
  const issue=drafts.some((d,i)=>d.basis&&!estimates[i]) ? "자동 계산 범위를 벗어났습니다. 금액을 확인하거나 직접 입력하세요." : checkNotice(input);
  const update=(next:EditableLine[])=>{setRows(next);confirm(false);report("");};
  function add(person:string) {
    const existing=data.entries.find(e=>e.person===person && e.kind==="salary" && e.period.startsWith(month));
    const target=people.find(p=>p.id===person);
    const basis=!existing && target && canEstimate(target,month) ? standardBasis : undefined;
    update([...drafts,{basis,line:{person,gross:existing?.gross??rateAt(data.rates,person,month)?.gross??0,tax:existing?.tax??0,other:existing?.other??0,
      employee:[0,0,0,0],employer:[0,0,0,0,0]}}]);
  }
  async function upload(file:File) {
    report("");setLoading(true);confirm(false);
    try {
      if(file.size>2_000_000 || !/\.(csv|tsv|xlsx)$/i.test(file.name)) throw new Error("2MB 이하의 CSV, TSV, XLSX 파일을 선택하세요.");
      const {readExpenseResolutionImportFile}=await import("../finance/expense-resolution-file");
      update(parseNoticeRows(await readExpenseResolutionImportFile(file),people).map(line=>({line})));
    } catch(e) { report(e instanceof Error?e.message:"파일을 확인해 주세요."); }
    finally {setLoading(false);}
  }
  const total=amount(rows,r=>breakdown(r).billed);
  return <section className={s.panel}>
    <div className={s.head}><h2>고지서 등록</h2>
      <a download="급여_4대보험_입력양식.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent("\uFEFF"+headings.join(",")+"\r\n")}>CSV 양식 다운로드</a>
    </div>
    <p>월별 통합 고지서 한 건을 등록합니다. 명세서를 보고 직접 입력하거나 양식에 맞춘 파일로 입력란을 채우세요. 해당 없는 부담액은 0으로 둡니다.</p>
    <div className={s.fields}>
      <label>고지서 관리번호<input value={reference} maxLength={100} onChange={e=>{ref(e.target.value);confirm(false);}}/></label>
      <label>고지서 납부액<input type="number" min="1" value={billed} onChange={e=>{bill(e.target.value);confirm(false);}}/></label>
      <label>양식 불러오기<input type="file" accept=".csv,.tsv,.xlsx" disabled={loading}
        onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void upload(file);}}/></label>
    </div>
    {error && <p className={s.warn} role="alert">{error}</p>}
    <div className={s.actions}>{people.filter(p=>!rows.some(r=>r.person===p.id)).map(p=>
      <button type="button" key={p.id} onClick={()=>add(p.id)}>＋ {p.name}</button>)}</div>
    {rows.map((line,i)=>{
      const person=people.find(p=>p.id===line.person)!;
      const rate=rateAt(data.rates,line.person,month);
      const parts=breakdown(line);
      const draft=drafts[i];
      const change=(patch:Partial<EditableLine>)=>update(drafts.map((v,j)=>i===j?{...v,...patch}:v));
      const edit=(patch:Partial<NoticeLine>,premiumIndex?:number)=>change({
        line:{...draft.line,...patch},
        manualTax:draft.manualTax || patch.tax!==undefined,
        manualPremiums:premiumIndex===undefined?draft.manualPremiums:[...new Set([...(draft.manualPremiums??[]),premiumIndex])],
      });
      const premium=(side:"employee"|"employer",index:number)=> <Money compact label={(side==="employee"?"본인 ":"조합 ")+premiums[index]}
        value={line[side][index]} change={v=>edit({[side]:draft.line[side].map((n,j)=>index===j?v:n)},side==="employee"?index:undefined)}/>;
      return <fieldset className={s.line} key={line.person}>
        <legend>{person.name} · {person.title}</legend>
        <div className={s.head}><span>기준액 {rate?won(rate.gross):"미등록"}</span>
          <button type="button" onClick={()=>update(drafts.filter(r=>r!==draft))}>대상 제외</button></div>
        {draft.basis && <>
          <BasisFields basis={draft.basis} onChange={basis=>change({basis})}/>
          <div className={s.head}>
            <small>예상 세금과 본인 보험료를 채웠습니다. 수정한 항목은 유지됩니다. 조합 부담액은 고지서대로 입력하세요.</small>
            <button type="button" onClick={()=>change({line,basis:undefined})}>직접 입력으로 전환</button>
          </div>
        </>}
        <div className={s.fields}>
          <Money label="세전 급여" value={line.gross} change={gross=>edit({gross})}/>
          <Money label="소득세·지방소득세" value={line.tax} change={tax=>edit({tax})}/>
          <Money label="기타 예수금" value={line.other} change={other=>edit({other})}/>
        </div>
        <div className={s.scroll}><table><thead><tr><th>보험</th><th>본인 공제</th><th>조합 부담</th></tr></thead>
          <tbody>{premiums.map((name,j)=><tr key={name}><td>{name}</td><td>{j===4?"—":premium("employee",j)}</td><td>{premium("employer",j)}</td></tr>)}</tbody>
          <tfoot><tr><th>합계</th><td>{won(parts.personal)}</td><td>{won(parts.employer)}</td></tr></tfoot>
        </table></div>
        <strong>{draft.basis?"예상 ":""}실수령액 {draft.basis&&!estimates[i]?"확인 필요":won(parts.pay)}　·　인건비 {won(parts.expense)}</strong>
      </fieldset>;
    })}
    <div className={s.head}><strong>입력 합계 {won(total)}　·　고지액과 차이 {won(Number(billed)-total)}</strong>
      <button type="button" className={s.primary} disabled={!data.notices||!checked||!!error||!!issue||loading} onClick={()=>run(input)}>급여·보험료 함께 등록</button>
    </div>
    <label className={s.verify}><input type="checkbox" checked={checked} onChange={e=>confirm(e.target.checked)}/> 급여대장의 세전 금액과 실제 공제액, 고지서의 부담액을 확인했습니다.</label>
    {issue&&<p className={s.warn}>{issue}</p>}
    <small>등록으로 이체하거나 상신하지 않습니다. 기존 대장은 금액이 일치하면 재사용합니다. 감면·환급, 분할 납부 또는 실수령 보장액만 있는 경우에는 먼저 정산 근거를 확인하세요.</small>
  </section>;
}

function Money({label,value,change,compact}:{label:string;value:number;change:(v:number)=>void;compact?:boolean}) {
  return <label><span className={compact?"sr-only":undefined}>{label}</span>
    <input type="number" min="0" step="1" inputMode="numeric" value={value||""} placeholder="0" onChange={e=>change(Number(e.target.value))}/></label>;
}

function Registered({notice,...props}:Props & {notice:Notice}) {
  const {data,year,run,lines}=props;
  const items=lines.filter(l=>l.notice_id===notice.id);
  const salaries=items.filter(l=>l.kind==="salary");
  const posted=data.bank.filter(b=>b.settlement?.notice===notice.id);
  const remitted=posted.find(b=>b.settlement?.kind==="insurance");
  const candidates=remittanceCandidates(notice,data.bank).filter(b=>b.date.startsWith(String(year)));
  const gross=amount(salaries,l=>l.gross);
  const finalized=posted.filter(b=>b.valid&&b.documents.some(d=>d.voucher==="전표확정"));
  const withheld=amount(finalized,b=>b.settlement!.personal*(b.settlement!.kind==="salary"?1:-1));
  function source(bank:Source) {
    return <div key={bank.id}><strong>{bank.date}　{bank.description} · {won(bank.amount)}</strong>
      {bank.documents.map(d=><p key={d.id}><Link href={"/finance/expense-resolutions?resolutionId="+encodeURIComponent(d.id)}>{d.no} · {d.status} {d.voucher}</Link></p>)}
      <Linked {...props} source={bank}/></div>;
  }
  return <>
    <div className={s.metrics}>{[["세전 급여",gross],["조합 부담 보험료",notice.employer],["총 인건비",gross+notice.employer],["확정 전표 기준 보험 예수금",withheld]].map(([label,v])=>
      <div key={label}><small>{label}</small><strong>{won(Number(v))}</strong></div>)}</div>
    <section className={s.panel}><div className={s.head}><h2>급여 출금 대조</h2>
      {!posted.length && <button type="button" onClick={()=>{if(window.confirm("연결 전 고지 등록을 취소할까요? 함께 만든 대장만 취소하고 기존 대장은 유지합니다."))run({op:"cancelNotice",id:notice.id});}}>고지 등록 취소</button>}</div>
      {salaries.map(l=>{
        const matches=data.bank.filter(b=>b.amount===net(l)&&b.date.slice(0,7)===l.period.slice(0,7)&&(!b.account||b.account==="급여")
          &&!b.documents.some(d=>d.budget||d.voucher||d.status!=="작성중"||!d.direct)&&suggest(b,data.people,lines)[0]?.entry===l.id);
        return <div key={l.id} className={s.note}><strong>{l.name} · 실지급 {won(net(l))}</strong>
          <p>세전 {won(l.gross)}　보험 {won(l.insurance)}　세금 {won(l.tax)}　기타 {won(l.other)}</p>
          {l.paidBy.length?l.paidBy.map(p=>source(p.source)):matches.length===1?
            <button type="button" onClick={()=>run({op:"match",id:matches[0].id,stamp:matches[0].stamp,parts:[{entry:l.id,amount:net(l)}]})}>
              {matches[0].date} {matches[0].description} · 출금 연결</button>:
            <Link href={"/hr-payroll?section=matching&year="+year}>출금 대조에서 직접 확인</Link>}
        </div>;
      })}
    </section>
    <section className={s.panel}><h2>통합 고지서 · {notice.reference}</h2>
      <p>본인 예수금 {won(notice.personal)} + 조합 부담 {won(notice.employer)} = 납부액 {won(notice.personal+notice.employer)}</p>
      <div className={s.scroll}><table><thead><tr><th>성명</th>{premiums.map(n=><th key={n}>{n}</th>)}</tr></thead>
        <tbody>{notice.rows.map(row=><tr key={row.person}><th>{data.people.find(p=>p.id===row.person)?.name}</th>
          {premiums.map((n,j)=><td key={n}>{won(row.employee[j]??0)} / {won(row.employer[j])}</td>)}</tr>)}</tbody>
      </table></div><small>본인 부담 / 조합 부담 순서입니다. 납부월이 다른 경우 같은 연도 안에서 출금월에 조합 부담액을 반영합니다.</small>
      {remitted?source(remitted):candidates.length?candidates.map(b=><div key={b.id} className={s.row}>
        <span>{b.date} {b.description} {b.recipient}</span>
        <button type="button" onClick={()=>run({op:"remit",id:b.id,stamp:b.stamp,notice:notice.id})}>{won(b.amount)} 고지서 출금 연결</button>
      </div>):<p>일치하는 보험료 출금이 없습니다. 통합 고지액과 통장 적요를 확인하세요.</p>}
    </section>
  </>;
}
