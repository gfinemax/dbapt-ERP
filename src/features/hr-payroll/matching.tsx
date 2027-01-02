import Link from "next/link";
import { useState } from "react";
import { allocate, amount, budgets, classify, draftCheck, kinds, suggest, won,
  type Kind, type Line, type Source } from "./hr-payroll-data";
import type { Tools } from "./hr-payroll-page";
import { journal } from "./settlement";
import s from "./payroll.module.css";

type Props = Tools & { lines: Line[] };
export function Matching(props:Props) {
  const {data,year}=props;
  const [filter,setFilter]=useState("all");
  const [query,search]=useState("");
  const sources=data.bank.filter(b=>b.date.startsWith(String(year)));
  const rows=sources.map(b=>({b,info:classify(b,data.people)}));
  const show=rows.filter(({b,info})=>{
    if (filter==="open" && (b.links.length || info.loan)) return false;
    if (filter==="linked" && !b.links.length) return false;
    if (filter==="review" && !b.links.some(l=>!l.checked)) return false;
    if (filter==="old" && !info.overdue) return false;
    if (filter==="loan" && !info.loan) return false;
    if (filter==="drafts" && !b.documents.some(d=>d.status==="작성중")) return false;
    return [b.description,b.recipient,info.reason,b.account,...b.documents.flatMap(d=>[d.no,d.subject])].join(" ").includes(query.trim());
  });
  return <section className={s.panel}>
    <div className={s.head}>
      <h2>통장 출금 · {show.length}건　{won(amount(show,r=>r.b.amount))}</h2>
      <div className={s.row}>
        <input aria-label="출금 검색" placeholder="성명, 적요, 결의서번호" value={query} onChange={e=>search(e.target.value)}/>
        <select aria-label="출금 구분" value={filter} onChange={e=>setFilter(e.target.value)}>
          {Object.entries({all:"전체 후보",drafts:"작성중 결의서",open:"미연결",old:"미지급급여",review:"검토 대기",linked:"연결 완료",loan:"차입금 제외"}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
      </div>
    </div>
    <p className={s.note}>추천만 표시합니다. 급여대장에 출금을 연결한 뒤 지급 대상자와 연결 담당자를 제외한 관리자가 검토합니다. 결의서 반영은 원작성자가 따로 실행합니다.</p>
    <div className={s.stack}>
      {!show.length && <p>조건에 맞는 인건비 출금 후보가 없습니다.</p>}
      {show.map(({b,info})=><article key={b.id} id={"bank-"+b.id} className={s.card}>
        <div className={s.head}><div>
          <small>{b.date}　{b.account || "통장 계정 미확정"}</small>
          <h3>{b.description || b.documents[0]?.subject || "적요 없음"}　{b.recipient && b.recipient!==b.description?b.recipient:""}</h3>
          {b.documents.map(d=><div className={s.row} key={d.id}>
            <Link prefetch={false} href={"/finance/expense-resolutions?resolutionId="+encodeURIComponent(d.id)}>{d.no} · {d.status}</Link>
            {d.voucher && <Link prefetch={false} href={"/finance?resolutionId="+encodeURIComponent(d.id)}>{d.voucher}</Link>}
          </div>)}
        </div><div><div className={s.money}>{won(b.amount)}</div>
          <span className={s.tag} data-state={info.loan?"원본 확인":""}>{b.links.length?"급여대장 연결":info.reason}</span>
        </div></div>
        {!!b.links.length ? <Linked {...props} source={b}/> : info.kind==="insurance" && data.notices?.some(n=>n.personal+n.employer===b.amount) ?
          <Link href={"/hr-payroll?section=settlement&year="+year}>고지서와 보험료 대조</Link> : !info.loan &&
          <details><summary>{suggest(b,data.people,props.lines).length?"추천 배분 확인":"대상자·귀속월 선택"}</summary>
            <Allocation {...props} source={b}/></details>}
      </article>)}
    </div>
  </section>;
}

function Allocation({source:b,data,lines,run}:Props & {source:Source}) {
  const info=classify(b,data.people);
  const [person,setPerson]=useState(info.person?.id??"");
  const [kind,setKind]=useState(info.kind);
  const [values,setValues]=useState<Record<string,number>>(()=>Object.fromEntries(suggest(b,data.people,lines).map(p=>[p.entry,p.amount])));
  const open=lines.filter(e=>e.person===person && e.kind===kind && !(e.kind==="insurance"&&e.notice_id) && e.remaining>0 && !e.conflict && e.period.slice(0,7)<=b.date.slice(0,7));
  const parts=open.filter(e=>values[e.id]>0).map(e=>({entry:e.id,amount:values[e.id]}));
  const sum=amount(parts,p=>p.amount);
  const [prior,setPrior]=useState(false);
  const fifo=allocate(open.filter(e=>!!e.prior_ref===prior),b.amount);
  const mixed=new Set(open.filter(e=>values[e.id]>0).map(e=>!!e.prior_ref)).size>1;
  return <form onSubmit={ev=>{ev.preventDefault();if(!mixed && sum===b.amount)run({op:"match",id:b.id,stamp:b.stamp,parts});}}>
    <div className={s.fields}>
      <label>지급 대상<select required value={person} onChange={ev=>{setPerson(ev.target.value);setValues({});}}>
        <option value="">수취인 선택</option>{data.people.map(p=><option key={p.id} value={p.id}>{p.name} · {p.title}</option>)}
      </select></label>
      <label>지급 항목<select value={kind} onChange={ev=>{setKind(ev.target.value as Kind);setValues({});}}>
        {Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    </div>
    {info.overdue && <p className={s.warn}>기존 전표에 반영한 미지급분인지 확인해 주세요. 이미 비용으로 반영했다면 급여 등록에서 기존 반영 근거를 입력하세요.</p>}
    {!open.length && <p>선택한 조건에 미지급 내역이 없습니다. <Link href={"/hr-payroll?section=payroll-entry&year="+b.date.slice(0,4)}>급여대장 등록</Link></p>}
    {!!open.length && <>
      <div className={s.row}>
        <select aria-label="자동 배분 구분" value={prior?"prior":"new"} onChange={ev=>setPrior(ev.target.value==="prior")}>
          <option value="new">신규 비용</option><option value="prior">기존 반영분</option></select>
        <button type="button" disabled={!fifo.length} onClick={()=>setValues(Object.fromEntries(fifo.map(p=>[p.entry,p.amount])))}>오래된 미지급부터 배분</button>
      </div>
      {open.map(e=><div className={s.head} key={e.id}>
        <div>{e.period.slice(0,7)} · {e.label} · {budgets[e.budget_code]} {e.prior_ref && " · 기존 반영 "+e.prior_ref}
          <small>미지급 {won(e.remaining)}</small></div>
        <input type="number" min={0} step={1} max={e.remaining} placeholder="배분 금액" aria-label={e.period+" "+e.label+" 배분 금액"}
          value={values[e.id]||""} onChange={ev=>setValues({...values,[e.id]:Number(ev.target.value)})}/>
      </div>)}
      {mixed && <p className={s.warn}>기존 반영분과 신규 비용은 구분해 주세요.</p>}
      <div className={s.head}><strong>남은 출금액 {won(b.amount-sum)}</strong><button disabled={mixed||sum!==b.amount} className={s.primary}>급여대장에 출금 연결</button></div>
    </>}
  </form>;
}
export function Linked({data,lines,source:b,run}:Props & {source:Source}) {
  const issue=draftCheck(data,b);
  const changed=!b.valid||b.links.some(l=>l.changed);
  const checked=b.links.every(l=>l.checked);
  const canReview=!changed && !checked && !b.links.some(l=>l.mine ||
    (b.settlement?.kind!=="insurance" && data.people.find(p=>p.id===lines.find(e=>e.id===l.entry)?.person)?.self));
  const input={id:b.id,stamp:b.stamp};
  const canUndo=b.documents.every(d=>["작성중","반려"].includes(d.status) && !d.voucher && !d.budget);
  return <div className={s.note}>
    {b.settlement && <details><summary>예산 반영액 {won(b.settlement.expense)} · 분개 미리보기</summary>
      {journal(b.settlement).map(item=><p key={item.label}>{item.debit?"차변":"대변"} · {item.label} {won(item.debit||item.credit)}</p>)}
    </details>}
    {b.links.map(l=>{const e=lines.find(v=>v.id===l.entry);
      return e && <p key={l.entry}>{e.name} · {e.period.slice(0,7)} · {e.label} · {won(l.amount)} {e.prior_ref && " · 기존 반영 "+e.prior_ref}</p>;})}
    <div className={s.head}><strong>{changed?"통장 원본 확인":checked?"독립 검토 완료":"다른 관리자 검토 대기"}{issue && " · "+issue}</strong>
      <div className={s.actions}>
        {canUndo && <button onClick={()=>{if(window.confirm("급여대장의 출금 연결과 검토를 해제할까요?"))run({op:"unmatch",...input});}}>연결 해제</button>}
        {canReview && <button className={s.primary} onClick={()=>run({op:"review",...input})}>대조 내역 검토 완료</button>}
        {!issue && <button className={s.primary} onClick={()=>{if(window.confirm("급여 정보와 예산을 작성중 결의서에 반영할까요? 상신은 별도로 진행합니다."))run({op:"draft",...input});}}>
          {b.documents.length?"기존 초안에 반영":"지출결의서 초안 작성"}</button>}
      </div>
    </div>
  </div>;
}
