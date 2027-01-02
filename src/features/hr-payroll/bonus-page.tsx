import Link from "next/link";
import { useState } from "react";
import { bonusGross, bonusRounds, checkBonus, nextRound, type BonusRound } from "./bonus";
import { amount, net, rateAt, won, type Line, type Person } from "./hr-payroll-data";
import type { Tools } from "./hr-payroll-page";
import { canEstimate, estimateBonusTax } from "./net-pay";
import { previousPeriod } from "./settlement";
import s from "./payroll.module.css";

type Props = Tools & { lines: Line[] };
type Draft = {
  selected?: boolean; gross?: string; tax?: string; insurance?: string; other?: string;
  months?: string; taxable?: string; withheld?: string;
};

export function BonusPage({lines, ...tools}: Props) {
  const {year, data} = tools;
  const [round, setRound] = useState(() => nextRound(lines, data.people));
  const approved = data.budgets.find(b => b.code === "LABOR-BONUS" && b.status === "CONFIRMED");
  const registered = amount(lines, e => e.gross);
  const current = lines.filter(e => e.installment === round);
  return <>
    <section className={s.panel}>
      <div className={s.head}>
        <h2>{year}년 상여금 · 연 4회</h2>
        <Link href={"/hr-payroll?section=payroll-ledger&filter=bonus&year="+year}>상여금 대장 보기 →</Link>
      </div>
      <div className={s.rounds} role="group" aria-label="상여금 회차">
        {bonusRounds.map(i => {
          const saved = lines.filter(e => e.installment === i);
          const months = [...new Set(saved.map(e => Number(e.period.slice(5,7))))].sort((a,b) => a-b);
          return <button type="button" key={i} aria-pressed={i===round} onClick={() => setRound(i)}>
            <span>{i}회</span><small>{saved.length ? months.join("·")+"월 · "+saved.length+"명 등록" : "미등록"}</small>
            <strong>{won(amount(saved,e => e.gross))}</strong>
          </button>;
        })}
      </div>
      <div className={s.head}>
        <span>연간 등록액 <strong>{won(registered)}</strong> · 출금 연결액 {won(amount(lines,e=>e.paid))}</span>
        <span>상여금 승인 예산 <strong>{approved ? won(approved.amount) : "확인 필요"}</strong></span>
      </div>
      <small>등록액은 공제 전 금액입니다. 대장 등록만으로 이체, 상신, 예산 차감이 발생하지 않습니다.</small>
    </section>
    <RoundEditor key={year+"-"+round} {...tools} lines={current} round={round}
      limit={approved && approved.amount-registered}/>
  </>;
}

function RoundEditor({lines,round,limit,...tools}: Props & {round:number; limit?:number}) {
  const months = new Set(lines.map(e => e.period.slice(0,7)));
  const [month,setMonth] = useState(() => months.size===1 ? lines[0].period.slice(0,7) : "");
  const available = tools.data.people.filter(p => p.active && !lines.some(e => e.person===p.id));
  return <section className={s.panel}>
    <div className={s.head}>
      <h2>{round}회 상여금</h2>
      <Link href={"/hr-payroll?section=matching&year="+tools.year}>출금 대조 →</Link>
    </div>
    {!!lines.length && <div className={s.stack}>
      {lines.map(e => <div className={s.head} key={e.id}>
        <Link href={"/hr-payroll?section=payroll-ledger&year="+tools.year+"&filter=id-"+e.id}>
          {e.name} · {e.period.slice(0,7)} 등록</Link>
        <div className={s.row}>세전 {won(e.gross)} · 실지급 예정 {won(net(e))}
          <span className={s.tag} data-state={e.status}>{e.status}</span>
        </div>
      </div>)}
    </div>}
    {available.length ? <div className={s.stack}>
      <div className={s.row}>
        <label>귀속월<select value={month} onChange={e=>setMonth(e.target.value)}>
          <option value="">월 선택</option>
          {Array.from({length:12},(_,i)=><option key={i} value={tools.year+"-"+String(i+1).padStart(2,"0")}>{i+1}월</option>)}
        </select></label>
        <small>회차나 귀속월을 바꾸면 작성 중인 입력이 초기화됩니다.</small>
      </div>
      {month ? <BonusForm key={month} {...tools} month={month} installment={round} people={available} limit={limit}/>
        : <p>귀속월을 선택하면 대상자와 해당 월의 급여 기준액을 확인할 수 있습니다.</p>}
    </div> : <p className={s.note}>{lines.length ? "이 회차에 추가로 등록할 재직자가 없습니다." : "사원 관리에서 임직원을 등록하세요."}</p>}
  </section>;
}

function preview(person: Person, month: string, base: number | undefined, percent: string, draft: Draft) {
  const gross = draft.gross ?? String(bonusGross(base, percent) ?? "");
  const estimate = canEstimate(person,month) && draft.months && draft.taxable && draft.withheld
    ? estimateBonusTax(Number(gross), Number(draft.months), Number(draft.taxable), Number(draft.withheld)) : undefined;
  const tax = draft.tax ?? String(estimate?.tax ?? "");
  const basis = draft.gross===undefined && base ? "월 급여 "+won(base)+" × "+percent+"%" : "세전액 직접 입력";
  const method = estimate && draft.tax===undefined
    ? draft.months+"개월 · 과세급여 "+draft.taxable+"원 · 기납부 소득세 "+draft.withheld+"원 · 예상 세금 확인" : "세금 직접 입력";
  const row = { person:person.id, gross:Number(gross), tax:Number(tax), insurance:Number(draft.insurance || 0),
    other:Number(draft.other || 0), note:basis+" · "+method };
  return {person, draft, base, gross, tax, row, estimate};
}

function BonusForm({data,year,run,month,installment,people,limit}:Tools & {
  month:string; installment:number; people:Person[]; limit?:number;
}) {
  const [percent, setPercent] = useState("");
  const [changes,setChanges] = useState<Record<string,Draft>>({});
  const update = (id:string, patch:Draft) => setChanges(old => ({...old,[id]:{...old[id],...patch}}));
  const eligible = people.filter(p => !previousPeriod(p,month));
  const items = eligible.map(p => preview(p,month,rateAt(data.rates,p.id,month)?.gross,percent,changes[p.id] ?? {}));
  const selected = items.filter(item => item.draft.selected);
  const input: BonusRound = {op:"bonusRound",month,installment,rows:selected.map(item => item.row)};
  const incomplete = selected.some(item => !item.gross || !item.tax);
  const issue = incomplete ? "세전 상여금과 세금을 입력하세요. 세금이 없으면 0을 입력하세요." : checkBonus(data,year,input);
  const total = amount(input.rows,row=>row.gross);
  const payout = amount(input.rows,net);
  const all = !!items.length && items.length===selected.length;
  return <form onSubmit={e=>{
    e.preventDefault();
    if (issue) return;
    if (window.confirm(month+" · "+installment+"회 · "+selected.length+"명\n세전 "+won(total)+" · 실지급 예정 "+won(payout)
      +"\n지급 대상과 실제 공제액을 확인하셨나요? 급여대장에 등록합니다.")) run(input);
  }}>
    {people.map(p => previousPeriod(p,month) && <small key={p.id}>{p.name} · {previousPeriod(p,month)} · 일괄 등록 제외</small>)}
    {!!items.length && <>
      <div className={s.head}>
        <div className={s.row}>
          <label>월 급여 대비 지급률(%)<input type="number" step="0.01" min="0.01" placeholder="또는 개인별 금액 입력"
            value={percent} onChange={e=>setPercent(e.target.value)}/></label>
          <button type="button" onClick={()=>setPercent("100")}>월 급여 100% 적용</button>
        </div>
        <button type="button" onClick={()=>setChanges(Object.fromEntries(items.map(({person,draft})=>
          [person.id,{...draft,selected:!all}])))}>{all ? "선택 해제" : "미등록자 전체 선택"}</button>
      </div>
      <small>지급률에 따른 세전액은 원 단위로 반올림합니다. 직접 입력한 금액은 지급률을 바꿔도 유지됩니다.</small>
      {items.map(({person:p,base,draft:d,gross,tax,row,estimate})=>{
        const change = (patch:Draft)=>update(p.id,patch);
        return <div className={s.card} key={p.id}>
          <div className={s.head}>
            <label className={s.verify}><input type="checkbox" checked={!!d.selected} onChange={e=>change({selected:e.target.checked})}/>
              {p.name} · {p.title} · {base ? "월 "+won(base) : "기준액 없음 · 직접 입력"}
            </label>
            {gross && <strong>세전 {won(row.gross)}</strong>}
          </div>
          {d.selected && <>
            <div className={s.fields}>
              <label>세전 상여금<input type="number" min="1" required value={gross} onChange={e=>change({gross:e.target.value})}/></label>
              <label>소득세·지방소득세<input type="number" min="0" required value={tax} placeholder="실제 세금 입력" onChange={e=>change({tax:e.target.value})}/></label>
              <label>본인 부담 보험료<input type="number" min="0" value={d.insurance??""} placeholder="0" onChange={e=>change({insurance:e.target.value})}/></label>
              <label>기타 공제<input type="number" min="0" value={d.other??""} placeholder="0" onChange={e=>change({other:e.target.value})}/></label>
            </div>
            {d.gross!==undefined && base && <button type="button" onClick={()=>change({gross:undefined})}>지급률로 다시 계산</button>}
            {canEstimate(p,month) && <details>
              <summary>지급대상기간으로 세금 예상하기</summary>
              <small>전액 과세 상여금 · 본인 1명 · 자녀 0명 · 원천징수 100% 기준입니다. 실제 지급대상기간을 확인하세요.</small>
              <div className={s.fields}>
                <label>지급대상기간(개월)<input type="number" min="1" max="12" value={d.months??""} onChange={e=>change({months:e.target.value})}/></label>
                <label>기간 내 과세급여 합계(상여 제외)<input type="number" min="0" value={d.taxable??""} onChange={e=>change({taxable:e.target.value})}/></label>
                <label>기납부 소득세(지방세 제외)<input type="number" min="0" value={d.withheld??""} onChange={e=>change({withheld:e.target.value})}/></label>
              </div>
              {estimate ? <p>소득세 {won(estimate.income)} · 지방소득세 {won(estimate.local)}
                {d.tax!==undefined && <button type="button" onClick={()=>change({tax:undefined})}>예상 세금 적용</button>}</p>
                : <small>세전 상여금과 기간 정보를 입력하세요. 월평균 과세액이 100만~1,000만 원 범위를 벗어나면 실제 세금을 직접 입력하세요.</small>}
            </details>}
            {gross && tax && <p className={s.money}>실지급 예정 {won(net(row))} {estimate && d.tax===undefined && "· 예상 세금 적용 중"}</p>}
          </>}
        </div>;
      })}
      <div className={s.note}>
        <div className={s.head}>
          <div>선택 {selected.length}명 · 세전 {won(total)}
            {!issue && <strong> · 실지급 예정 {won(payout)}</strong>}
            {issue && <small>{issue}</small>}
          </div>
          <button className={s.primary} disabled={!!issue}>선택 {selected.length}명 상여금 등록</button>
        </div>
        {limit!==undefined && total>limit && <small className={s.warn}>선택분을 포함한 연간 세전 등록액이 승인 예산을 {won(total-limit)} 초과합니다.</small>}
        <small>이미 비용을 반영한 미지급분은 급여 계산에서 기존 반영 근거와 함께 개별 등록하세요.</small>
      </div>
    </>}
  </form>;
}
