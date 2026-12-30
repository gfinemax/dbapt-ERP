import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadResolutionLedger, loadSavedBudgetSummary } from "@/app/finance/expense-resolutions/budget-ledger";
import { expenseResolutionHref } from "./expense-entry";
import { byParticipant, stateNames, total, won, type Ledger, type LedgerLine } from "./resolution-budget";

export function LedgerDialog({ title, close, children, returnLabel = "작성 화면으로 돌아가기" }: { title: string; returnLabel?: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => dialog.close?.();
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(96vw,68rem)] overflow-auto rounded-2xl bg-white text-sm text-slate-900 shadow-xl backdrop:bg-slate-900/45">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white p-4">
      <h2 className="text-xl font-black">{title}</h2>
      <button type="button" className="rounded-lg border px-3 py-2 font-bold" onClick={close}>{returnLabel}</button>
    </header>
    <div className="grid gap-4 p-4 sm:p-6">{children}</div>
  </dialog>;
}

type Summary = Awaited<ReturnType<typeof loadSavedBudgetSummary>>;

function BudgetTotals({ data, project }: { data: Summary; project: boolean }) {
  const tone = data.status === "부족" ? "text-red-700" : data.status === "주의" ? "text-amber-800" : "text-emerald-800";
  return <>
    <h4 className="mt-1 font-semibold text-slate-700">{data.year}년 · {data.name}</h4>
    <dl className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 @[38rem]:grid-cols-4">
      {([["연간 승인예산", data.limit], ["집행 완료", data.used], ["예약·결재 대기", data.pending],
        ["현재 가용액", data.available]] as const).map(([label, amount]) =>
        <div key={label}>
          <dt className="text-xs text-slate-600">{label}</dt>
          <dd className={`mt-0.5 text-base font-bold ${amount < 0 ? "text-red-700" : label === "현재 가용액" ? "text-blue-900" : ""}`}>{won(amount)}</dd>
        </div>)}
    </dl>
    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1">
      <span>미상신 {data.draftCount}건{data.draftCount > 0 && " · 추가 차감 " + won(data.additional)}</span>
      <span className={tone}>예상 잔액 <strong className="text-lg">{won(data.projected)}</strong> · {data.status}
        {data.limit > 0 && " " + data.rate.toFixed(1) + "%"}</span>
    </div>
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full bg-current ${tone}`} style={{ width: Math.max(0, Math.min(100, data.rate)) + "%" }} />
    </div>
    <p className="mt-2 text-xs leading-5 text-slate-600">
      {data.currentState === "PENDING" ? "이 결의서는 결재 대기액에 포함돼 있습니다."
        : data.currentState === "USED" ? "이 결의서는 집행 완료액에 포함돼 있습니다."
        : data.currentState === "DRAFT" ? "이 결의서는 미상신 초안으로 예상 잔액에 반영했습니다."
        : "이 결의서는 해당 항목의 집계 내역에 없습니다."}
      {data.unlinkedCount > 0 && " 귀속 미확정 " + data.unlinkedCount + "건은 제외했습니다."}
    </p>
    {project && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
      <span>프로젝트 기준 · 사업비 부대비용
        {data.funding && <>　의결 한도 {won(data.funding.ceiling)} · {data.funding.available === null
          ? "기존 배정액 미확인으로 잔액 산정 전" : "확인액 기준 잔액 " + won(data.funding.available)}</>}
      </span>
      <a href="/finance/reports/business-budget" target="_blank" rel="noreferrer" className="font-bold text-blue-900 underline">배정 현황 보기</a>
    </div>}
  </>;
}

export function SavedBudgetSummary({ budget, vendor, id, project }: {
  budget: string; vendor: string; id: string; project: boolean;
}) {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void loadSavedBudgetSummary(budget, id, project).then(
        result => { if (active) setData(result); },
        () => { if (active) setError(true); },
      );
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [budget, id, project, revision]);
  return <section aria-label="예산 집행 현황" className="@container mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm tabular-nums">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">{project ? "운영비 예산 집행 현황" : "예산 집행 현황"}</h3>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="text-xs text-blue-900 underline" disabled={!data && !error}
          onClick={() => { setError(false); setData(undefined); setRevision(n => n + 1); }}>다시 조회</button>
        <SavedLedger budget={budget} vendor={vendor} />
      </div>
    </div>
    {data ? <BudgetTotals data={data} project={project} /> : error
      ? <p role="alert" className="mt-2 text-amber-900">예산을 불러오지 못했습니다. 다시 조회해 주세요.</p>
      : <p role="status" className="mt-2 text-slate-600">예산과 집행 금액을 조회하고 있습니다.</p>}
  </section>;
}

export function SavedLedger({budget,vendor}: {budget:string;vendor:string}) {
  const [ledger,setLedger] = useState<Ledger>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  return <>
    <button className="rounded-lg border px-2.5 py-1.5 text-xs font-bold text-blue-900" type="button" disabled={busy}
      onClick={async()=>{
        setBusy(true); setError(false);
        try { setLedger(await loadResolutionLedger(budget)); }
        catch { setError(true); } finally { setBusy(false); }
      }}>{busy?"조회 중…":"예산 집행 내역 보기"}</button>
    {error && <p role="alert">집행 내역을 불러오지 못했습니다. 다시 시도해 주세요.</p>}
    {ledger && <LedgerView ledger={ledger} vendor={vendor} candidates={[]} close={()=>setLedger(undefined)}/>}
  </>;
}

const field = "min-w-0 rounded-lg border bg-white px-3 py-2";
export default function LedgerView({ ledger, vendor, close, candidates, toggle }: {
  ledger: Ledger; vendor: string; close: () => void; candidates: string[]; toggle?: (id: string) => void;
}) {
  const [tab, setTab] = useState("거래처별");
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("");
  const [state, setState] = useState("");
  const months = Array.from({length: 12}, (_,i) => String(i+1).padStart(2,"0"));
  const matching = ledger.rows.filter(r => (!search.trim() ||
    [r.vendor, r.title, r.number, r.author, ...(r.usage?.flatMap(d => [d.note,d.label,...d.people]) ?? [])].join(" ").includes(search.trim()))
    && (!state || r.state === state));
  const rows = matching.filter(r => !month || r.month?.slice(5,7) === month);
  const people = byParticipant(rows);
  const paid = new Map(byParticipant(rows.filter(row=>row.state==="USED")).map(p=>[p.name,p]));
  const groups = [
    ["전체", rows], ["집행 완료", rows.filter(r=>r.state==="USED")],
    ["예약·결재 대기", rows.filter(r=>r.state==="PENDING" || r.state==="RESERVED")],
    ["작성 중", rows.filter(r=>r.state==="DRAFT" || r.state==="UNLINKED")],
  ] as const;
  return <LedgerDialog title={ledger.year + "년 " + ledger.name + " 집행 내역"} close={close} returnLabel={toggle ? undefined : "결의서로 돌아가기"}>
    <div className="flex gap-5 border-b">
      {["월별","거래처별","참여자별"].map(t => <button key={t} type="button" aria-pressed={tab===t}
        onClick={()=>setTab(t)} className="border-b-[3px] border-transparent pb-2 font-bold aria-pressed:border-blue-900">{t}</button>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <input type="search" className={field+" grow"} aria-label="집행 내역 검색" placeholder="거래처, 결의번호, 작성자, 참여자" value={search} onChange={e=>setSearch(e.target.value)} />
      {vendor && <button type="button" className={field} onClick={()=>setSearch(vendor)}>{vendor}만 보기</button>}
      <select className={field} aria-label="귀속월" value={month} onChange={e=>setMonth(e.target.value)}><option value="">전체 월</option>
        {months.map(m=><option key={m} value={m}>{m}월</option>)}</select>
      <select className={field} aria-label="집행상태" value={state} onChange={e=>setState(e.target.value)}><option value="">전체 상태</option>
        {Object.entries(stateNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
    </div>
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-100 p-4 sm:grid-cols-4">
      {groups.map(([label, list])=><div key={label}>{label} {list.length}건<strong className="block text-lg">{won(total(list))}</strong></div>)}
    </div>
    <p className="text-xs text-slate-600">저장된 자료 기준입니다. 전체는 귀속 미확정·미상신 문서와 예약을 포함한 단순 합계입니다.</p>
    {tab==="월별" && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {months.map(m=>{
        const used = total(matching.filter(r=>r.month?.slice(5,7)===m && r.state==="USED"));
        return <button type="button" key={m} aria-pressed={month===m} onClick={()=>setMonth(month===m?"":m)}
          className="rounded-lg border p-2 text-left aria-pressed:border-blue-800 aria-pressed:bg-blue-50">
          <b>{m}월 · 집행 {won(used)}</b><span className="block text-xs">계획 {won(ledger.monthly ?? 0)} · 차액 {won((ledger.monthly ?? 0)-used)}</span>
        </button>;
      })}
      <p className="col-span-full text-xs">월 계획과 검색된 집행액의 차이입니다. 실제 가용액은 연간 기준입니다.</p>
    </div>}
    {tab==="참여자별" && <section>
      <p>선택한 내역의 참여자별 균등 배분액입니다. 남은 원 단위는 등록 순서대로 배분합니다.</p>
      <div className="mt-2 flex flex-wrap gap-2">{people.length ? people.map(p=><button key={p.name} type="button" className={field}
        onClick={()=>setSearch(p.name)}>{p.name} · 전체 {p.count}회 · {won(p.amount)}<b className="block text-emerald-800">집행 {paid.get(p.name)?.count ?? 0}회 · {won(paid.get(p.name)?.amount ?? 0)}</b></button>) : "참여자 기록이 없습니다."}</div>
    </section>}
    {tab==="거래처별" && !search && <div className="flex max-h-32 flex-wrap gap-2 overflow-auto">
      {Array.from(new Set(rows.map(r=>r.vendor).filter(Boolean))).map(v=><button type="button" key={v} className={field}
        onClick={()=>setSearch(v!)}>{v} · {won(total(rows.filter(r=>r.vendor===v)))}</button>)}
    </div>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left [&_td]:p-3 [&_th]:p-3">
        <thead className="bg-slate-100"><tr><th>지출일 / 귀속월</th><th>결의번호 / 작성자</th><th>거래처·내역</th><th className="text-right">금액</th><th>상태</th><th>참여자</th></tr></thead>
        <tbody>{rows.map((r,i)=><tr key={i} className="border-b">
          <td>{r.spent || r.month?.slice(0,7) || "미지정"}</td>
          <td>{r.number ? <a className="text-blue-800 underline" href={expenseResolutionHref({resolutionId:r.id})} target="_blank" rel="noreferrer">{r.number}</a> : r.kind}
            <small className="block">{r.author}</small></td>
          <td className="max-w-56">{r.vendor || r.title}</td><td className="text-right font-bold">{won(r.amount)}</td>
          <td>{stateNames[r.state]}{toggle && r.state==="UNLINKED" && <label className="block text-xs"><input type="checkbox" checked={candidates.includes(r.id)} onChange={()=>toggle(r.id)} /> 예상에 포함</label>}</td>
          <td><Participants row={r}/></td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-5 text-center">일치하는 내역이 없습니다.</p>}
    </div>
  </LedgerDialog>;
}

function Participants({row}: {row: LedgerLine}) {
  const names = [...new Set(row.usage?.flatMap(d=>d.people))];
  if (names.length) return names.join(", ");
  return row.number && (row.state==="DRAFT" || row.state==="UNLINKED")
    ? <a className="text-blue-800 underline" href={expenseResolutionHref({resolutionId:row.id,mode:"edit"})} target="_blank" rel="noreferrer">참여자 등록</a>
    : <>미기록</>;
}
