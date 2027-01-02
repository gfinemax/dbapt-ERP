import { useState } from "react";
import { won, type Person } from "./hr-payroll-data";
import { estimatePay, standardBasis, type PayBasis, type PayEstimate } from "./net-pay";
import s from "./payroll.module.css";

type BasisProps = { basis:PayBasis; onChange:(basis:PayBasis)=>void };
export function BasisFields({basis,onChange}:BasisProps) {
  function adjust(change:Partial<PayBasis>) {
    const next={...basis,...change};
    onChange({...next,children:Math.min(next.children,next.family-1)});
  }
  return <details className={s.card}>
    <summary>계산 기준 · 본인 포함 {basis.family}명 · 공제 자녀 {basis.children}명 · 비과세 {won(basis.exempt)} · 원천징수 {basis.taxPercent}%</summary>
    <div className={s.fields}>
      <label>공제대상 가족 수 · 본인 포함<select value={basis.family} onChange={e=>adjust({family:Number(e.target.value)})}>
        {Array.from({length:11},(_,i)=><option key={i} value={i+1}>{i+1}명</option>)}
      </select></label>
      <label>8~20세 공제 대상 자녀<select value={basis.children} onChange={e=>adjust({children:Number(e.target.value)})}>
        {Array.from({length:basis.family},(_,i)=><option key={i} value={i}>{i}명</option>)}
      </select></label>
      <label>월 비과세액<input type="number" min="0" step="1" value={basis.exempt||""} placeholder="0"
        onChange={e=>adjust({exempt:Number(e.target.value)})}/></label>
      <label>원천징수 비율<select value={basis.taxPercent} onChange={e=>adjust({taxPercent:Number(e.target.value) as PayBasis["taxPercent"]})}>
        {[80,100,120].map(rate=><option key={rate} value={rate}>{rate}%</option>)}
      </select></label>
    </div>
    <div className={s.actions}>
      {([["pension","국민연금"],["health","건강보험·장기요양"],["employment","고용보험"]] as const).map(([key,label])=>
        <label key={key} className={s.verify}><input type="checkbox" checked={basis[key]} onChange={e=>adjust({[key]:e.target.checked})}/>{label} 적용</label>)}
    </div>
    <small>비과세액을 뺀 월급을 기준으로 계산합니다. 실제 가입 여부와 신고 보수, 세액 조정 신청을 확인하세요. 이번 입력에만 적용됩니다.</small>
  </details>;
}

export function EstimateBreakdown({estimate}:{estimate:PayEstimate}) {
  return <dl className={s.deductions}>
    {([["국민연금",estimate.pension],["건강보험",estimate.health],["장기요양",estimate.care],["고용보험",estimate.employment],
      ["소득세",estimate.income],["지방소득세",estimate.local]] as const).map(([label,v])=>
      <div key={label}><dt>{label}</dt><dd>{won(v)}</dd></div>)}
  </dl>;
}

type SalaryProps = {person:Person; month:string; gross:number; bulk?:boolean};
export function SalaryFields({person,month,gross:base,bulk}:SalaryProps) {
  const [gross,setGross]=useState(String(base||""));
  const [basis,setBasis]=useState(standardBasis);
  const [tax,setTax]=useState<string>();
  const [insurance,setInsurance]=useState<string>();
  const [other,setOther]=useState("");
  const estimate=estimatePay(person,month,Number(gross),basis);
  const taxValue=tax??estimate?.tax??"";
  const insuranceValue=insurance??estimate?.insurance??"";
  const manual=tax!==undefined||insurance!==undefined;
  const total=Number(taxValue)+Number(insuranceValue)+Number(other);
  const net=Number(gross)-total;
  const complete=!!gross && taxValue!=="" && insuranceValue!=="" && net>0;
  const prefix=bulk ? person.id : "";
  return <div className={s.stack}>
    {!bulk && <label>지급 총액 · 공제 전<input type="number" name="gross" value={gross} min="1" max="99999999999" required
      onChange={e=>setGross(e.target.value)}/></label>}
    <div className={s.note}>
      <div className={s.head} aria-live="polite">
        <strong>{bulk?person.name+" · ":""}{manual?"입력 반영 세후":"예상 세후 실수령액"} {complete?won(net):"확인 필요"}</strong>
        <span>공제 합계 {complete?won(total):"—"}</span>
      </div>
      {estimate ? <><EstimateBreakdown estimate={estimate}/>
        <small>위 항목은 예상액입니다. 직접 입력한 세금과 보험료 합계를 우선 적용합니다.</small></> :
        <small>자동 계산 범위를 벗어났습니다. 비과세액과 보수를 확인하거나 실제 공제액을 입력하세요.</small>}
      <BasisFields basis={basis} onChange={setBasis}/>
    </div>
    <div className={s.fields}>
      <label>{bulk?"세금":"소득세·지방소득세"}<input type="number" name={prefix+"tax"} min="0" required={!bulk}
        value={taxValue} onChange={e=>setTax(e.target.value)}/></label>
      <label>{bulk?"본인 보험료":"본인 부담 보험료"}<input type="number" name={prefix+"insurance"} min="0" required={!bulk}
        value={insuranceValue} onChange={e=>setInsurance(e.target.value)}/></label>
      <label>기타 공제<input type="number" name={prefix+"other"} min="0" value={other} placeholder="0"
        onChange={e=>setOther(e.target.value)}/></label>
    </div>
    {manual && <div><button type="button" onClick={()=>{setTax(undefined);setInsurance(undefined);}}>세금·보험료 자동 계산으로 복원</button></div>}
    {!bulk && complete && <strong className={s.money}>실지급 예정 {won(net)}</strong>}
  </div>;
}
