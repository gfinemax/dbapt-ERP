"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useState} from "react";
import {createPortal,flushSync} from "react-dom";
import {ChevronLeft,ChevronRight,FileDown,Printer} from "lucide-react";
import {ErpShell} from "@/components/erp-shell";
import {ClockCard,FlexEditor,useRecord,type Save} from "./clock-card";
import {ATTENDANCE_START,FIRST_MONTH,LAST_MONTH,PUBLISHED_THROUGH} from "./holidays";
import {actions,balance,dates,dayView,duration,leave,monthReport,planFor,time,todayOf,two,type Day,type Snapshot} from "./model";
import s from "./attendance.module.css";

const tabs={days:"내 근태",leave:"휴가",close:"월 마감"};
type Tab=keyof typeof tabs;
const path=(day:string,tab:Tab)=>"/attendance?day="+day+(tab==="days"?"":"&tab="+tab);
function adjacent(month:string,delta:number) {
  const date=new Date(month+"-01");
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,10);
}
const dow=(day:string)=>"일월화수목금토"[new Date(day).getUTCDay()];
const dateTone=(weekday:string,holiday?:string)=>holiday || weekday==="일"?"red":weekday==="토"?"blue":"black";
function dayStatus(row:Day) {
  return [row.plan.holiday,row.label!==row.plan.holiday?row.label:null].filter(Boolean).join(" · ");
}

function EditDay({data,row,save}:{data:Snapshot;row:Day;save:Save}) {
  const [start,setStart]=useState(row.start);
  const [end,setEnd]=useState(row.end);
  const [rest,setRest]=useState(String(row.end?row.rest:60));
  const [reason,setReason]=useState(row.problem?"기록 누락":"");
  const today=todayOf(data);
  return <>
    {row.day>=today && <details>
      <summary>유연근무 · 일정 변경</summary>
      <FlexEditor data={data} day={row.day} save={save}/>
    </details>}
    {row.day<=today && (!row.off || row.off.endsWith("반차")) && <details open={!!row.problem}>
      <summary>직접 정정</summary>
      <div className={s.stack}>
        <div className={s.row}>
          <label>실제 출근<input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label>
          <label>실제 퇴근<input type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label>
          <label>총 휴게(분)<input type="number" min="0" max="1439" value={rest} onChange={e=>setRest(e.target.value)}/></label>
        </div>
        <label>정정 사유<input value={reason} maxLength={160} onChange={e=>setReason(e.target.value)}/></label>
        <small>일을 마친 뒤 입력하세요. 원본은 보존되고 이 날짜의 합계는 입력한 시간으로 다시 계산됩니다.</small>
        <button disabled={!start || !end || !rest || !reason.trim()} onClick={()=>save({day:row.day,op:"correct",
          detail:{start,end,rest:Number(rest),reason}})}>정정 저장</button>
      </div>
    </details>}
    {row.off?<button onClick={()=>save({day:row.day,op:"cancel",detail:{}})}>{row.off} 기록 취소</button>:
      <Link href={path(row.day,"leave")}>이날 휴가 기록 →</Link>}
  </>;
}

function Calendar({data,day,save,report}:{data:Snapshot;day:string;save:Save;report:ReturnType<typeof monthReport>}) {
  const row=report.rows.find(e=>e.day===day)!;
  const {plan}=row;
  const today=todayOf(data);
  const historical=day<ATTENDANCE_START;
  return <div className={s.layout}>
    <section className={s.panel}>
      <div className={s.head}><h2>{historical?"공휴일 달력":"월간 근태"}</h2>
        <small className={s.legend}><span data-tone="red">일요일 · 공휴일</span><span data-tone="blue">토요일</span><span data-tone="black">평일</span></small>
      </div>
      <div className={s.grid}>
        {Array.from("일월화수목금토").map(v=><small key={v} data-tone={dateTone(v)}>{v}</small>)}
        {report.rows.map((r,i)=><Link key={r.day} prefetch={false} aria-label={r.day+" "+dayStatus(r)}
          href={path(r.day,"days")} style={i===0?{gridColumnStart:new Date(r.day).getUTCDay()+1}:undefined}
          aria-current={r.day===day?"date":undefined} data-today={r.day===today} data-alert={!!r.problem}
          data-away={!!r.off} data-off={!r.plan.active}>
          <b data-tone={dateTone(dow(r.day),r.plan.holiday)}>{Number(r.day.slice(-2))}</b>
          {r.plan.holiday && <span data-tone="red">{r.plan.holiday}</span>}
          {!historical && r.label!==r.plan.holiday && (r.label!=="근무 예정" || r.plan.holiday) &&
            <span>{r.end?Math.floor(r.actual/60)+"시간"+(r.actual%60?" "+r.actual%60+"분":""):r.problem? "누락":r.label}</span>}
          {r.end && r.off && <span>{r.off}</span>}
        </Link>)}
      </div>
      {Number(day.slice(0,4))>PUBLISHED_THROUGH &&
        <small>현행 기준으로 계산한 예상 공휴일입니다. 임시공휴일 지정이나 선거 일정 변경에 따라 달라질 수 있습니다.</small>}
      {report.summary.missing>0 && <div className={s.row}>
        {report.rows.filter(r=>r.problem).map(r=><Link className={s.warn} key={r.day} href={path(r.day,"days")}>{r.day.slice(5)} {r.problem}</Link>)}
      </div>}
    </section>
    <section className={s.panel}>
      <div className={s.head}><h2 data-tone={dateTone(dow(day),plan.holiday)}>{day} ({dow(day)})</h2><span className={s.pill}>{dayStatus(row)}</span></div>
      {historical?<small>근태 기록을 시작하기 전의 달력입니다. 이 기간은 근무시간과 누락 건수에 포함되지 않습니다.</small>:<>
      <p>{plan.active?plan.start+" – "+plan.end+" · 휴게 "+plan.lunch+" – "+plan.back:"휴무"}
        {row.off && row.label!==row.off && " · "+row.off}</p>
      <div className={s.note}>출근 {row.start||"—"}　퇴근 {row.end||"—"}<br/>예정 {duration(row.expected)}　기록 {duration(row.actual)}</div>
      {report.closed?<small>본인이 마감했습니다. 변경하려면 월 마감에서 해제하세요.</small>:
        <EditDay data={data} row={row} save={save} key={day+data.version}/>}
      <h3>기록 이력</h3>
      {!row.events.length && <small>이날 남긴 기록이 없습니다.</small>}
      {[...row.events].reverse().map(e=><div className={s.history} key={e.seq}>
        <small>{new Date(e.at).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"})} {time(e.at)}</small>
        <strong>{actions[e.op]}</strong> {[e.detail.type,e.detail.start,e.detail.end,e.detail.rest!==undefined?"휴게 "+e.detail.rest+"분":"",e.detail.reason].filter(Boolean).join(" · ")}
      </div>)}
      </>}
    </section>
  </div>;
}

function LeaveEditor({data,day,save,closed}:{data:Snapshot;day:string;save:Save;closed:boolean}) {
  const router=useRouter();
  const month=day.slice(0,7);
  const b=balance(data,day.slice(0,4));
  const [until,setUntil]=useState(day);
  const [type,setType]=useState(leave[0]);
  const [reason,setReason]=useState("");
  const [grant,setGrant]=useState(String(b.granted??""));
  const selected=dates(month).filter(date=>date>=day && date<=until && planFor(data,date).active);
  const history=Array.from({length:12},(_,i)=>dates(day.slice(0,5)+two(i+1))).flat()
    .map(d=>dayView(data,d)).filter(d=>d.off);
  return <section className={s.panel}>
    <h2>{day.slice(0,4)}년 내 휴가</h2>
    <div className={s.note}>연차 기준 {b.granted===undefined?"미입력":b.granted+"일"} · 사용 및 예정 {b.used}일 · 잔여 {b.remaining===undefined?"—":b.remaining+"일"}</div>
    <small>연차와 반차는 직접 기록하며 반차는 0.5일로 계산합니다. 공식 휴가 일수와 별도로 본인만 참고합니다.</small>
    {!closed && <>
      <div className={s.row}>
        <label>올해 연차 기준(일)<input type="number" value={grant} min="0" step="0.5" max="366" onChange={e=>setGrant(e.target.value)}/></label>
        <button disabled={!grant} onClick={()=>save({op:"grant",day,detail:{days:Number(grant)}})}>기준 저장</button>
      </div>
      <div className={s.row}>
        <label>시작일<input type="date" value={day} onChange={e=>{if(e.target.value && e.target.validity.valid)router.push(path(e.target.value,"leave"));}} min={ATTENDANCE_START} max={LAST_MONTH+"-31"}/></label>
        <label>종료일<input type="date" value={until} min={day} max={dates(month).at(-1)} onChange={e=>setUntil(e.target.value)}/></label>
        <label>휴가 유형<select value={type} onChange={e=>setType(e.target.value)}>{leave.map(v=><option key={v}>{v}</option>)}</select></label>
        <label>개인 메모(선택)<input maxLength={160} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button className={s.primary} disabled={!selected.length || !until.startsWith(month)} onClick={()=>save(selected.map(date=>({
          day:date,op:"leave",detail:{type,reason}})))}>근무일 {selected.length}일 기록</button>
      </div>
      <small>같은 달의 근무일만 선택됩니다. 날짜가 잘못되었다면 해당 날짜에서 기록을 취소하세요.</small>
    </>}
    <h3>올해 휴가 기록</h3>
    {history.map(r=><Link key={r.day} href={path(r.day,"days")}>{r.day} ({dow(r.day)}) · {r.off} →</Link>)}
    {!history.length && <small>기록한 휴가가 없습니다.</small>}
  </section>;
}

export function Workspace({data,day,tab}:{data:Snapshot;day:string;tab:Tab}) {
  const router=useRouter();
  const {send,busy,status}=useRecord(data);
  const month=day.slice(0,7), today=todayOf(data);
  const historical=day<ATTENDANCE_START;
  const minMonth=tab==="days"?FIRST_MONTH:ATTENDANCE_START.slice(0,7);
  const report=monthReport(data,month);
  const {rows,closed,summary}=report;
  const [reason,setReason]=useState("");
  const [print,setPrint]=useState(false);
  const [error,setError]=useState("");
  const header=["날짜","상태","예정(분)","출근","퇴근","휴게(분)","실제(분)","예정 초과(분)","휴가"];
  const values=rows.map(r=>[r.day,dayStatus(r),r.expected,r.start,r.end,r.rest,r.end?r.actual:"",r.extra,r.off]);
  async function exportSheet(){
    try{
      const {default:write}=await import("write-excel-file/browser");
      await write([{sheet:"내 근태",columns:header.map(()=>({width:18})),data:[header,...values,
        ["합계",closed?"본인 마감":"확인 전",summary.expected,"","","",summary.actual,summary.extra,summary.used+"일"]]}],
        {fontFamily:"맑은 고딕",fontSize:10}).toFile(month+" 내 근태.xlsx");
    }catch{setError("엑셀을 저장하지 못했습니다. 다시 시도하세요.");}
  }
  return <ErpShell activeLabel="회계·자금" activeDetailLabel="내 근태" activeWorkspaceLabel="인사·급여" userLabel={data.name}>
    <fieldset className={s.root} disabled={busy}>
      <header className={s.panel}>
        <div className={s.head}>
          <div><small>인사·급여 / 본인 전용</small><h1>내 근태</h1></div>
          <div className={s.row}>
            <button aria-label="이전 달" disabled={month===minMonth} onClick={()=>router.push(path(adjacent(month,-1),tab))}><ChevronLeft size={16}/></button>
            <input aria-label="조회 월" type="month" value={month} min={minMonth} max={LAST_MONTH} onChange={e=>{
              if(e.target.validity.valid && e.target.value) router.push(path(e.target.value+"-01",tab));
            }}/>
            <button aria-label="다음 달" disabled={month===LAST_MONTH} onClick={()=>router.push(path(adjacent(month,1),tab))}><ChevronRight size={16}/></button>
            <Link href="/attendance">오늘</Link>
          </div>
          {!historical && <div className={s.row}>
            <button onClick={exportSheet}><FileDown size={16}/>엑셀</button>
            <button onClick={()=>{flushSync(()=>setPrint(true));try{window.print();}finally{setPrint(false);}}}><Printer size={16}/>확인서 · PDF</button>
          </div>}
        </div>
        <nav className={s.nav}>{(Object.keys(tabs) as Tab[]).map(t=><Link href={path(historical && t!=="days"?today:day,t)} key={t} aria-current={t===tab?"page":undefined}>{tabs[t]}</Link>)}</nav>
      </header>
      {status}{error && <div role="alert">{error}</div>}
      {tab==="days" && month===today.slice(0,7) && <ClockCard data={data}/>}
      {!historical && <div className={s.stats}>{[["근무일",summary.worked+"일"],["월 예정",duration(summary.expected)],["기록 완료",duration(summary.actual)],["예정 초과",duration(summary.extra)],["본인 확정",closed?duration(closed.accepted):"마감 전"]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>}
      {tab==="days" && <Calendar data={data} day={day} save={send} report={report}/>}
      {tab==="leave" && <LeaveEditor key={day} data={data} day={day} save={send} closed={!!closed}/>}
      {tab==="close" && <section className={s.panel}>
        <h2>{month} · {closed?"본인 마감 완료":"내 기록 확인"}</h2>
        <p>지난달까지 누락을 보완한 뒤 본인이 마감합니다. 내 급여 계산에서 확정 시간만 참고하며 급여·상여금은 변경되지 않습니다.</p>
        {rows.filter(r=>r.problem || r.open).map(r=><Link key={r.day} href={path(r.day,"days")}>{r.day} · {r.problem || "근무 중"} →</Link>)}
        {closed?<div className={s.row}>
          <input aria-label="해제 사유" placeholder="마감 해제 사유" maxLength={160} value={reason} onChange={e=>setReason(e.target.value)}/>
          <button disabled={!reason.trim()} onClick={()=>send({op:"unlock",day:month+"-01",detail:{reason}})}>마감 해제</button></div>:
          <div><button className={s.primary} disabled={month>=today.slice(0,7) || !!summary.missing}
            onClick={()=>{if(window.confirm(month+" · "+duration(summary.actual)+"을 본인 기록으로 확정할까요?"))send({op:"lock",day:month+"-01",detail:{}});}}>본인 확인 및 마감</button></div>}
      </section>}
      <small>나만 볼 수 있는 근무 기록입니다. 기록 누락과 예정 초과는 급여나 출결 평가에 자동 적용되지 않습니다.</small>
    </fieldset>
    {print && createPortal(<div className={"print-modal-shell "+s.paper}>
      <h1>{month} 근무확인서 · {data.name}</h1>
      <p>{closed?"본인 마감":"확인 전"} · 근무 {summary.worked}일 · 실제 {duration(summary.actual)} · 연차 {summary.used}일</p>
      <table><thead><tr>{header.map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{values.map(r=><tr key={r[0]}>{r.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table>
      <p>출력일 {today}　　본인 확인 __________________</p>
    </div>,document.body)}
  </ErpShell>;
}
