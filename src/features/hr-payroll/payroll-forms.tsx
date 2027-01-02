import { useState } from "react";
import Link from "next/link";
import { eligible, feeAt } from "./settlement";
import { bonusRounds } from "./bonus";
import { canEstimate } from "./net-pay";
import { SalaryFields } from "./net-pay-fields";
import { PayrollNote } from "@/features/attendance/payroll-note";
import type { Tools } from "./hr-payroll-page";
import { budgets, kinds, rateAt, won, type Kind } from "./hr-payroll-data";
import s from "./payroll.module.css";

const field = (f:FormData,k:string) => String(f.get(k) ?? "").trim();
const monthOf = (year:number) => year+"-01";
function NumberField({label,name,value=0,required=false}:{label:string;name:string;value?:number;required?:boolean}) {
  return <label>{label}<input name={name} type="number" step="1" min={required?1:0} max={99999999999} required
    defaultValue={required && !value?"":value}/></label>;
}
export function Employees({data,year,run}:Tools) {
  const [person,setPerson]=useState(data.people.find(p=>p.active)?.id??"");
  const [month,setMonth]=useState(monthOf(year));
  const rate=rateAt(data.rates,person,month);
  const history=data.rates.filter(r=>r.person===person);
  return <>
    <section className={s.panel}><h2>임직원 및 통장 표기</h2>
      <p>자주 쓰는 별칭은 쉼표로 구분합니다. 이름이 겹치면 자동 추천에서 제외합니다.</p>
      {data.people.map(p=><details key={p.id} className={s.card}>
        <summary>{p.name} · {p.title}　{!p.active?"퇴직":p.aliases || "등록 이름으로 대조"}</summary>
        <form onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);
          run({op:"person",id:p.id,name:p.name,title:field(f,"title"),aliases:field(f,"aliases"),active:field(f,"active")==="yes"});}}>
          <div className={s.fields}><label>직책<input name="title" required maxLength={40} defaultValue={p.title}/></label>
            <label>통장 별칭<input name="aliases" maxLength={150} defaultValue={p.aliases}/></label>
            <label>재직 상태<select name="active" defaultValue={p.active?"yes":"no"}><option value="yes">재직</option><option value="no">퇴직</option></select></label></div>
          <div><button className={s.primary}>정보 저장</button></div>
        </form>
      </details>)}
      <details><summary>＋ 임직원 추가</summary>
        <form onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);
          run({op:"person",name:field(f,"name"),title:field(f,"title"),aliases:field(f,"aliases"),active:true});}}>
          <div className={s.fields}><label>성명<input name="name" required maxLength={40}/></label><label>직책<input name="title" required maxLength={40}/></label>
            <label>통장 별칭<input name="aliases" maxLength={150}/></label></div>
          <div><button className={s.primary}>임직원 등록</button></div>
        </form>
      </details>
    </section>
    <section className={s.panel}><h2>월 급여 기준 및 변경 이력</h2>
      <p>기준액은 입력할 때만 사용합니다. 보수 변경 시 적용 시작월과 결정 근거를 등록해 주세요.</p>
      <form onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);
        run({op:"rate",person,month,code:field(f,"code"),gross:Number(f.get("gross")),basis:field(f,"basis")});}}>
        <div className={s.fields}>
          <label>대상자<select value={person} onChange={ev=>setPerson(ev.target.value)} required>
            {data.people.map(p=><option key={p.id} value={p.id}>{p.name} · {p.title}</option>)}</select></label>
          <label>적용 시작월<input type="month" required value={month} min={year+"-01"} max={year+"-12"} onChange={ev=>setMonth(ev.target.value)}/></label>
          <label>예산 세목<select name="code" key={"code"+person+month} required defaultValue={rate?.code??""}><option value="">세목 선택</option>
            {Object.entries(budgets).slice(0,3).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
          <NumberField key={person+month} name="gross" label="월 급여 기준액" required value={rate?.gross}/>
        </div>
        <label>결정 근거<input name="basis" required maxLength={200} placeholder="보수 결정 문서명 또는 의결 번호"/></label>
        <div><button disabled={!data.people.find(p=>p.id===person)?.active} className={s.primary}>보수 기준 저장</button></div>
      </form>
      <div className={s.scroll}><table><thead><tr><th>적용 시작</th><th>세목</th><th data-num>기준액</th><th>근거</th></tr></thead>
        <tbody>{history.map(r=><tr key={r.effective}><td>{r.effective.slice(0,7)}</td><td>{budgets[r.code]}</td><td data-num>{won(r.gross)}</td><td>{r.basis}</td></tr>)}</tbody>
      </table></div>
    </section>
  </>;
}

export function EntryForm({data,year,run}:Tools) {
  const [person,choose]=useState(data.people.find(p=>p.active)?.id??"");
  const [month,period]=useState(monthOf(year));
  const [kind,select]=useState<Kind>("salary");
  const rate=rateAt(data.rates,person,month);
  const selected=data.people.find(p=>p.id===person);
  const automatic=kind==="salary" && selected && canEstimate(selected,month);
  const notJoined=!!selected?.joined && month<selected.joined.slice(0,7);
  const notInsured=!!selected?.insuredFrom && month<selected.insuredFrom.slice(0,7);
  const fee=selected && feeAt(selected,month);
  const code=kind==="salary"?rate?.code:kind==="bonus"?"LABOR-BONUS":kind==="insurance"?"LABOR-STATUTORY":"LABOR-RETIREMENT";
  const exists=data.entries.filter(e=>e.person===person && e.kind===kind && e.period.startsWith(kind==="bonus"?String(year):month));
  const deduct=kind!=="insurance" && kind!=="reserve";
  const base=kind==="salary" && !notInsured ? rate?.gross??0 : 0;
  const [preview,setPreview]=useState<number>();
  const [booked,toggle]=useState(false);
  const changed=()=>{setPreview(undefined);toggle(false);};
  const available=bonusRounds.filter(i=>!exists.some(e=>e.installment===i));
  const duplicate=kind==="bonus"?!available.length:!!exists.length;
  const current=data.budgets.find(b=>b.code===code);
  const calculate=(f:FormData)=>Number(f.get("gross"))-Number(f.get("tax"))-Number(f.get("insurance"))-Number(f.get("other"));
  return <section className={s.panel}>
    <h2>귀속월별 인건비 등록</h2>
    <p>급여대장에 지급할 금액을 등록합니다. 이 단계에서는 이체, 상신, 예산 차감이 발생하지 않습니다.</p>
    <div className={s.stack}><div className={s.fields}>
      <label>임직원<select value={person} onChange={ev=>{choose(ev.target.value);changed();}}>
        {data.people.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name} · {p.title}</option>)}</select></label>
      <label>귀속월<input type="month" value={month} min={year+"-01"} max={year+"-12"} onChange={ev=>{period(ev.target.value);changed();}}/></label>
      <label>지급 항목<select value={kind} onChange={ev=>{select(ev.target.value as Kind);changed();}}>
        {Object.entries(kinds).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
    </div></div>
    <div className={s.note}>
      {kind==="salary" && selected?.self && month>="2027-01" && <PayrollNote key={person+month} person={person} month={month}/>}
      {kind==="salary" && notInsured ? fee ? <>지급수수료 · 세전 {won(fee.gross)} · 3.3% 공제 후 {won(fee.net)}</> : "이 기간의 지급 기준을 별도로 확인하세요." :
        code ? <>인건비 › {budgets[code]} · {current?.status==="CONFIRMED"?"공식 연결 가능":"공식 예산 연결 기준 확인 필요"}</>:"사원 관리에서 보수 기준을 등록해 주세요."}
      {kind==="salary" && rate && !notJoined && !notInsured && <small>{rate.effective.slice(0,7)}부터 세전 월 {won(rate.gross)} · {rate.basis}</small>}
      {selected?.insuredFrom && <small>4대보험 적용 시작 {selected.insuredFrom.slice(0,7)} · <Link href={"/hr-payroll?section=settlement&year="+year}>4대보험 정산에서 고지서 확인</Link></small>}
      {kind==="bonus" && <small>연 4회 중 {exists.length}회 등록 · <Link href={"/hr-payroll?section=bonus&year="+year}>상여금 관리에서 회차별 일괄 등록</Link></small>}
      {kind==="insurance" && <small>조합 부담분만 등록합니다. 개인 부담분은 급여 공제에 입력하세요.</small>}
      {(kind==="reserve" || kind==="severance") && <small>퇴직금 지급과 예치금의 기존 비용 반영 여부를 먼저 확인해 주세요.</small>}
    </div>
    {kind==="salary" && month && <MonthlyForm data={data} run={run} month={month} key={month}/>}
    {fee && kind==="salary" ? <p className={s.warn}>지급수수료 처리 기간입니다. 같은 지급분을 급여로 중복 등록하지 않습니다.</p> :
      notJoined || (notInsured && kind==="insurance") ? <p className={s.warn}>{notJoined?"입사 전":"4대보험 적용 전"} 기간입니다.</p> :
      duplicate ? <p className={s.warn}>이미 등록된 항목입니다. 기존 내역은 급여대장에서 확인하세요.</p> :
      <form key={person+month+kind} onChange={ev=>{if(!automatic)setPreview(calculate(new FormData(ev.currentTarget)));}}
        onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);
          if (automatic) {
            const pay=calculate(f);
            if (pay<=0) {window.alert("실지급액이 0원 이하입니다. 공제액을 확인하세요.");return;}
            if (!window.confirm(selected.name+" · 실지급 "+won(pay)+"\n실제 공제액을 확인하고 급여대장에 등록할까요?")) return;
          }
          run({op:"entry",person,month,kind,gross:Number(f.get("gross")),tax:Number(f.get("tax")),insurance:Number(f.get("insurance")),
            other:Number(f.get("other")),prior:field(f,"prior"),note:field(f,"note"),installment:Number(f.get("installment")||1)});}}>
        {automatic ? <SalaryFields person={selected} month={month} gross={base}/> : <div className={s.fields}>
          {kind==="bonus" && <label>지급 회차<select name="installment">{available.map(i=><option key={i} value={i}>{i}회</option>)}</select></label>}
          <NumberField label={deduct?"지급 총액 · 공제 전":"지급 예정액"} name="gross" value={base} required/>
          {deduct && <><NumberField label="소득세·지방소득세" name="tax"/><NumberField label="본인 부담 보험료" name="insurance"/><NumberField label="기타 공제" name="other"/></>}
        </div>}
        <label>비용 반영 구분<select value={booked?"yes":"no"} onChange={ev=>toggle(ev.target.value==="yes")}>
          <option value="no">신규 · 결의서에서 예산 반영</option><option value="yes">이미 비용 반영 · 미지급 정산만</option></select></label>
        {booked && <label>기존 반영 근거<input name="prior" required maxLength={100} placeholder="기존 전표번호 또는 급여대장 참조"/></label>}
        <label>산출 근거 및 메모<input name="note" maxLength={200} placeholder="기준액과 총액이 다르면 차이 사유를 입력하세요."/></label>
        <div className={s.head}>{!automatic && <strong className={s.money}>실지급 예정 {won(preview??base)}</strong>}
          <button className={s.primary} disabled={!person||!month.startsWith(year+"-")||!code||(!automatic&&(preview??base)<=0)}>급여대장에 등록</button></div>
      </form>}
  </section>;
}

function MonthlyForm({data,run,month}:Pick<Tools,"data"|"run"> & {month:string}) {
  const candidates=data.people.filter(p=>eligible(p,month) && !data.entries.some(e=>e.person===p.id && e.kind==="salary" && e.period.startsWith(month)))
    .flatMap(p=>{
      const rate=rateAt(data.rates,p.id,month);
      return rate?[{...p,rate}]:[];
    });
  if (!candidates.length) return null;
  return <details className={s.card}>
    <summary>{month} 월 급여 일괄 등록 · 미등록 {candidates.length}명</summary>
    <p>기준액과 실제 지급 총액이 같은 대상만 체크하고 개인별 공제액을 확인하세요. 이미 비용을 반영한 건은 아래에서 개별 등록하세요.</p>
    <form onSubmit={ev=>{
      ev.preventDefault();
      const f=new FormData(ev.currentTarget);
      const rows=candidates.filter(p=>f.has(p.id)).map(p=>({person:p.id,gross:p.rate.gross,
        tax:Number(f.get(p.id+"tax")),insurance:Number(f.get(p.id+"insurance")),other:Number(f.get(p.id+"other"))}));
      if (!rows.length) {window.alert("등록할 급여를 선택해 주세요.");return;}
      if (rows.some(r=>!f.get(r.person+"tax")||!f.get(r.person+"insurance")||r.gross<=r.tax+r.insurance+r.other)) {
        window.alert("선택한 임직원의 공제액과 실지급액을 확인하세요. 공제하지 않는 금액은 0으로 입력하세요.");return;
      }
      if(window.confirm(month+" 월 급여 "+rows.length+"명분의 실제 공제액을 확인하고 등록할까요?"))run({op:"month",month,rows});
    }}>
      {candidates.map(p=><div key={p.id} className={canEstimate(p,month)?s.card:s.fields}>
        <label><span><input type="checkbox" name={p.id}/> {p.name} · {won(p.rate.gross)}</span></label>
        {canEstimate(p,month)? <SalaryFields person={p} month={month} gross={p.rate.gross} bulk/> : <>
        <NumberField name={p.id+"tax"} label="세금"/><NumberField name={p.id+"insurance"} label="본인 보험료"/>
        <NumberField name={p.id+"other"} label="기타 공제"/>
        </>}
      </div>)}
      <div><button className={s.primary}>선택한 급여 등록</button></div>
    </form>
  </details>;
}
