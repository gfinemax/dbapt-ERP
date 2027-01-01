import { useEffect, useState } from "react";
import { loadResolutionLedger, requestResolutionFunding } from "@/app/finance/expense-resolutions/budget-ledger";
import { projectLedger, won, type Ledger, type UsageDetail } from "./resolution-budget";
import { projectBudgetLabel } from "./expense-project";
import ProjectFundingStatus from "./project-funding-status";
import LedgerView, { LedgerDialog } from "./resolution-ledger-dialog";
import UsageEditor from "./resolution-usage-editor";
import type { ResolutionFormState } from "./expense-resolution-types";

const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50";
const primary = "rounded-lg bg-[#214672] px-3 py-2 font-bold text-white disabled:opacity-50";
const field = "block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal";
type Props = {
  refreshProfiles?: () => Promise<void>;
  expandMobile?: () => void;
  id?: string; budget: string; amount: number; form: ResolutionFormState; busy: boolean;
  save?: () => Promise<boolean | undefined>; change: (value: UsageDetail[]) => void;
};

export default function ResolutionBudgetPanel({id,budget,amount,form,busy,save,change,refreshProfiles,expandMobile}: Props) {
  const [ledger,setLedger] = useState<Ledger>();
  const [revision,setRevision] = useState(0);
  const [error,setError] = useState("");
  const [view,setView] = useState<"ledger"|"funding">();
  const [candidates,setCandidates] = useState<string[]>([]);
  const reload = () => {
    setError(""); setLedger(undefined); setRevision(n=>n+1);
    void refreshProfiles?.().catch(()=>setError("승인용 예산 갱신에 실패했습니다. 다시 조회해 주세요."));
  };
  useEffect(()=>{
    let ignore = false;
    const timer = setTimeout(()=>{
      void loadResolutionLedger(budget).then(data=>{ if(!ignore) setLedger(data); },
        ()=>{ if(!ignore) setError("예산 집행 내역을 불러오지 못했습니다."); });
    },150);
    return ()=>{ ignore=true; clearTimeout(timer); };
  },[budget,revision]);
  if (!ledger) return <div role="status" className="rounded-lg bg-slate-50 p-3 text-sm">{error || "연간 예산 조회 중…"}
    {error && <button type="button" onClick={reload} className={button}>다시 조회</button>}</div>;

  const source = projectBudgetLabel(form);
  if (source) return <>
    <ProjectFundingStatus label={source} />
    <UsageEditor name={ledger.name} staff={ledger.staff} items={form.usageDetails??[]} date={form.actualExpenseDate||form.plannedPaymentDate}
      amount={amount} change={change}/>
  </>;
  const p = projectLedger(ledger,amount,id,form.approvalDocumentId,candidates);
  const unlinked = ledger.rows.filter(r=>r.state==="UNLINKED" && r.id!==id);
  const month = form.budgetPeriod+"-01";
  const isPost = form.expenseKind==="BANK_POST_APPROVAL" || form.expenseTiming==="REIMBURSEMENT";
  const saved = ledger.rows.find(r=>r.kind==="RESOLUTION" && r.id===id && r.state==="DRAFT"
    && r.month===month && r.amount===amount && (r.linked||"")===form.approvalDocumentId);
  const color = p.status==="정상"?"text-emerald-700":p.status==="주의"?"text-amber-700":"text-red-700";
  const isSingle = form.resolutionType==="SINGLE" && form.accountAllocations.length<=1;
  const current = (label: string,n: number) => <div className="flex flex-wrap justify-between gap-1 border-b py-1.5"><dt>{label}</dt><dd className="font-semibold">{won(n)}</dd></div>;
  return <>
    {expandMobile && <button type="button" onClick={expandMobile}
      className="flex w-full flex-wrap items-center justify-between gap-x-3 bg-slate-50 px-4 py-2 text-left text-xs tabular-nums lg:hidden">
      <span>{ledger.name} · 가용 {won(p.available)}</span>
      <strong className={color}>예상 잔액 {won(p.projected)} ›</strong>
    </button>}
    <div className={`min-w-0 gap-3 text-sm ${expandMobile ? "hidden lg:grid" : "grid"}`}>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <section className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 tabular-nums text-slate-900">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-black">{ledger.year}년 {ledger.name}</h3>
        <button type="button" onClick={reload} className="shrink-0 text-xs text-blue-900 underline">다시 조회</button>
      </div>
      <div role="status" className="mt-3">이번 지출 후 예상 잔액
        <div className={"flex flex-wrap items-center justify-between gap-1 font-bold "+color}>
          <strong className="text-2xl">{won(p.projected)}</strong>
          <span>{p.status} {ledger.limit>0 && p.rate.toFixed(1)+"%"}</span>
        </div>
      </div>
      <div className="my-2 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className={"h-full bg-current "+color} style={{width:Math.max(0,Math.min(100,p.rate))+"%"}}/>
      </div>
      <dl>
        {current("연간 승인예산",ledger.limit)}{current("집행 완료",p.used)}{current("예약·결재 대기",p.pending)}
        <div className="bg-blue-100/60 px-1 font-bold">{current("현재 가용액",p.available)}</div>
        {p.credit>0 && current("이번 건 기반영액 복원",p.credit)}
        {current("이번 지출",amount)}{current("다른 초안 "+p.drafts.length+"건 순증액",p.additional)}
      </dl>
      <p className="my-2 text-xs leading-5 text-slate-600">다른 초안 포함 예상액입니다. 이번 건만 반영하면 {won(p.after)}입니다.
        {!!unlinked.length && <span className="block">귀속 미확정 {unlinked.length}건 중 {unlinked.filter(r=>candidates.includes(r.id)).length}건 포함 · 집행 내역에서 선택</span>}
      </p>
      <button type="button" className={button+" w-full"} onClick={()=>setView("ledger")}>집행 내역 보기 ›</button>
      {ledger.pendingChange && <p className="mt-2 text-blue-900">진행 중인 예산변경 <a className="underline" href="/basic-info/approval#budget-adjustments" target="_blank" rel="noreferrer">{ledger.pendingChange}</a> · 승인 후 다시 조회하세요.</p>}
      {p.projected<0 && !ledger.pendingChange && <div className="mt-2 grid gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
        {p.after>=0 ? "다른 초안 포함 시 부족합니다. 이번 건만으로는 부족하지 않습니다. 선출금 여러 건은 일괄 검증하세요."
          : !isSingle || p.available<0 ? "항목별 예산변경 검토가 필요합니다."
          : !ledger.funding ? (ledger.funding===null?"부대비용 잔액 조회 실패":"해당 사업연도 부대비용 사용 가능 여부와 관리자 권한을 확인하세요.")
          : saved?.version ? <button className={primary} type="button" disabled={busy} onClick={()=>setView("funding")}>사업비 부대비용 사용 신청 · {won(-p.after)}</button>
          : <><p>먼저 해당 예산에 연결해 초안을 저장하세요. 저장된 문서를 기준으로 부족액을 재검증합니다.</p>
            {save && <button type="button" disabled={busy || !form.budgetItem} className={primary} onClick={async()=>{ if(await save()) reload(); }}>결의서 임시저장 후 재검증</button>}</>}
        <a className="text-xs underline" href="/finance/expense-authorizations" target="_blank" rel="noreferrer">선출금 초안 일괄 검증 열기</a>
      </div>}
    </section>
    <UsageEditor name={ledger.name} staff={ledger.staff} items={form.usageDetails??[]} date={form.actualExpenseDate||form.plannedPaymentDate}
      amount={amount} change={change}/>
    {view==="ledger" && <LedgerView ledger={ledger} vendor={form.vendorName} candidates={candidates} close={()=>setView(undefined)}
      toggle={key=>setCandidates(old=>old.includes(key)?old.filter(v=>v!==key):[...old,key])}/>}
    {view==="funding" && saved?.version && ledger.funding && p.after<0 && <Funding
      source={ledger.funding} id={saved.id} number={saved.number} budget={budget} month={month} version={saved.version}
      amount={amount} shortage={-p.after} name={ledger.name+" · "+(isPost?"사후결의":"일반 결의")} close={()=>{setView(undefined);reload();}}/>}
    </div>
  </>;
}

function Funding({source,amount,shortage,number,name,close,...identity}: {
  source: NonNullable<Ledger["funding"]>; amount:number; shortage:number; number?:string; name:string;
  close:()=>void; id:string; budget:string; version:string; month:string;
}) {
  const [external,setExternal] = useState("");
  const [authority,setAuthority] = useState("");
  const [reason,setReason] = useState("");
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<{error?:string;number?:string}>();
  const remaining = source.ceiling-source.approved-source.pending-Number(external)-shortage;
  const valid = external!=="" && Number.isSafeInteger(Number(external)) && Number(external)>=(source.external??0) && remaining>=0;
  async function submit() {
    if (!valid || busy || result?.number) return;
    setBusy(true);
    try { setResult(await requestResolutionFunding({...identity,amount:shortage,external:Number(external),authority,reason})); }
    catch { setResult({error:"신청 결과를 확인할 수 없습니다. 예산변경 내역을 먼저 확인해 주세요."}); }
    finally { setBusy(false); }
  }
  return <LedgerDialog title="사업비 부대비용 사용 신청" close={()=>{if(!busy)close();}}>
    <b>운영비 › {name} · 저장된 결의서 {number}</b>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-lg font-bold">
      <span>지출금액 {won(amount)}</span> − <span>사용 가능 {won(amount-shortage)}</span> = <span className="text-amber-800">부족액 {won(shortage)}</span>
    </div>
    <p>2026. 4. 18. 정기총회 의결 한도 {won(source.ceiling)} · ERP 승인 {won(source.approved)} · 대기 {won(source.pending)}
      {" "}<a href="/finance/reports/business-budget" target="_blank" rel="noreferrer" className="underline">배정 내역 보기</a></p>
    <fieldset className="grid gap-3 font-bold" disabled={busy || !!result?.number}>
      <label>기존 배정·사용액 (ERP 승인·대기 제외, 최소 {won(source.external??0)})
        <input className={field} type="number" min={source.external??0} value={external} placeholder="ERP 외 장부 확인 후 입력" onChange={e=>setExternal(e.target.value)}/></label>
      <p>신청 후 예상 잔액　{valid?won(remaining):remaining<0?"부대비용 부족":"기존 배정·사용액 확인 필요"}</p>
      <label>사용 근거<input className={field} maxLength={500} value={authority} placeholder="해당 지출을 허용하는 의결 또는 규약 조항" onChange={e=>setAuthority(e.target.value)}/></label>
      <label>신청 사유<input className={field} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <button disabled={!valid || !authority.trim() || !reason.trim()} type="button" className={primary+" justify-self-end"} onClick={()=>void submit()}>{busy?"저장 중…":"신청서 임시 저장"}</button>
    </fieldset>
    {result?.error && <p role="alert" className="text-red-700">{result.error}</p>}
    <p role="status">{result?.number && result.number+" 임시저장 완료 · "}<a href="/basic-info/approval#budget-adjustments" target="_blank" rel="noreferrer" className="font-bold text-blue-900 underline">예산변경 이력에서 상신</a> 후 승인되면 한도에 반영됩니다. 승인 전 원 결의서가 바뀌면 다시 신청해야 합니다.</p>
  </LedgerDialog>;
}
