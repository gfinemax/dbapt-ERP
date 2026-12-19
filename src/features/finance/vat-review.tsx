"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyVatChanges, configureVat } from "@/app/finance/vat-review/actions";
import { createExpenseEvidenceDownloadUrlAction, getExpenseEvidenceOcrJobAction, uploadExpenseEvidenceAction } from "@/app/finance/expense-resolutions/actions";
import { compareReceipts, vatIssue, type VatDocument, type VatEdit, type ReviewItem } from "./vat-review-model";
import { splitGross, taxLabels, type Treatment } from "./expense-tax";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";

const field = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = field + " cursor-pointer font-semibold hover:border-blue-800 disabled:opacity-50";
const primary = "rounded-lg bg-[#23466e] px-4 py-2 text-sm font-bold text-white disabled:opacity-40";
const won = (n: number) => n.toLocaleString("ko-KR")+"원";
const sumVat = (edit: VatEdit) => edit.items.reduce((n,i) => n+i.vat,0);

async function readReceipt(row: VatDocument, file: File) {
  const body = new FormData();
  body.set("resolutionNo",row.number);
  body.set("file",file);
  body.set("evidenceType","영수증");
  const upload = await uploadExpenseEvidenceAction(body);
  if (!upload.ok) throw new Error(upload.message);
  for (let n=0;n<90;n++) {
    await new Promise(resolve => setTimeout(resolve,1500));
    const job = await getExpenseEvidenceOcrJobAction(upload.attachment.id);
    if (job.status === "FAILED" || job.status === "COMPLETED") {
      return { ...upload.attachment, ocrData: job.resultData };
    }
  }
  throw new Error("인식 시간이 초과되었습니다. 원본을 확인해 주세요.");
}

async function exportRows(rows: VatDocument[]) {
  const { default: write } = await import("write-excel-file/browser");
  await write([["결의번호","지출일","거래처","결제수단","총지출액","공급가액","부가세","전표","검토","증빙"],
    ...rows.map(row=>[row.number,row.date,row.vendor,row.method,row.gross,row.gross-row.vat,row.vat,row.voucher,
      row.reviewed ? "확인완료":"확인 필요",row.files.length])]).toFile("부가세-검토.xlsx");
}

export function VatReview({ rows, hasSubject, filed, initialQuery="" }: { rows: VatDocument[]; hasSubject: boolean; filed: string[]; initialQuery?: string }) {
  const router = useRouter();
  const [busy,start] = useTransition();
  const [search,setSearch] = useState(initialQuery);
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [method,setMethod] = useState("");
  const [stage,setStage] = useState(initialQuery ? "" : "미확인");
  const [selected,setSelected] = useState<string[]>([]);
  const [edits,setEdits] = useState<Record<string,VatEdit>>({});
  const [reason,setReason] = useState("");
  const [preview,setPreview] = useState(false);
  const [confirmed,setConfirmed] = useState(false);
  const [message,setMessage] = useState("");
  const [month,setMonth] = useState("");
  const [uploading,setUploading] = useState("");
  const visible = rows.filter(r => (!search || (r.number+" "+r.vendor).toLowerCase().includes(search.trim().toLowerCase()))
    && (!from || r.date>=from) && (!to || r.date<=to) && (!method || r.method===method)
    && (!stage || (stage==="미확인" ? !r.reviewed : stage==="증빙 미첨부" ? !r.files.length : stage==="검토완료" ? r.reviewed : r.voucher===stage)));
  const chosen = visible.filter(row => selected.includes(row.id));
  const get = (r: VatDocument): VatEdit => edits[r.id] ?? { items:r.items,files:[] };
  const problem = (r: VatDocument) => vatIssue(r,get(r),hasSubject);
  const blocked = chosen.some(r => !!problem(r));
  const loading = busy || !!uploading;
  function edit(row: VatDocument, value: VatEdit) {
    setEdits(prev => ({ ...prev,[row.id]:value }));
    setConfirmed(false);
  }
  function patch(row: VatDocument, item: ReviewItem, changes: Partial<ReviewItem>) {
    edit(row,{...get(row),items:get(row).items.map(i=>i===item ? {...i,...changes} : i)});
  }
  function inclusive() {
    for (const row of chosen) edit(row,{ ...get(row), items:get(row).items.map(i => ({
      ...i,vat:splitGross(i.gross,"INCLUDED").vat,category:"PENDING",
    })) });
  }
  async function attach(row: VatDocument, files: File[]) {
    const draft = get(row);
    const next = [...draft.files];
    try {
      for (const file of files) {
        setUploading(row.number+" · "+file.name);
        next.push(await readReceipt(row,file));
        edit(row,{...draft,files:[...next]});
      }
    } catch { setMessage(row.number+" 증빙 인식에 실패했습니다. 업로드한 파일과 형식을 확인해 주세요."); }
    finally { setUploading(""); }
  }
  async function attachBatch(files: File[]) {
    const groups = new Map<VatDocument,File[]>();
    for (const file of files) {
      const matches = chosen.filter(row => file.name.startsWith(row.number) && !/^\d/.test(file.name.slice(row.number.length)));
      if (matches.length !== 1) {
        setMessage(file.name+" 파일명 앞에 선택한 결의번호를 정확히 넣어 주세요. 업로드를 시작하지 않았습니다.");
        return;
      }
      const row = matches[0];
      groups.set(row,[...groups.get(row) ?? [],file]);
    }
    setMessage("");
    for (const [row,receipts] of groups) await attach(row,receipts);
  }
  async function openReceipt(file: ExpenseEvidenceAttachment) {
    try {
      const url=await createExpenseEvidenceDownloadUrlAction(file.storagePath);
      const link=document.createElement("a");
      link.href=url; link.target="_blank"; link.rel="noopener noreferrer"; link.click();
    } catch { setMessage("원본을 열 수 없습니다. 파일 접근 권한을 확인해 주세요."); }
  }
  function configure(value: string | null) {
    if (!window.confirm(value ? value+" 신고완료 표시 후 해당 월의 보완 저장이 잠깁니다. 계속할까요?" : "부가세대급금 자산 계정을 등록할까요?")) return;
    start(async () => {
      try {
        if (!await configureVat(value)) throw new Error();
        setMessage("설정을 반영했습니다."); router.refresh();
      } catch { setMessage("설정과 관리자 권한을 확인해 주세요."); }
    });
  }
  function save() {
    if (!confirmed || !preview || blocked || !reason.trim() || !chosen.length || busy) return;
    start(async () => {
      try {
        const result=await applyVatChanges(chosen.map(r=>({id:r.id,version:r.version,gross:r.gross,openPeriod:true,
          items:get(r).items,attachments:get(r).files.map(f=>({id:f.id,fileSize:f.fileSize}))})),reason);
        if (result.error) {setMessage(result.error);return;}
        setMessage(result.count+"건을 검토했습니다. 전표 상태를 확인해 주세요.");
        setEdits(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>!chosen.some(r=>r.id===id))));
        setSelected([]); setPreview(false); setConfirmed(false); setReason(""); router.refresh();
      } catch { setMessage("저장 결과를 확인할 수 없습니다. 다시 조회해 주세요."); }
    });
  }
  return <section className="space-y-4 text-sm text-slate-800">
    <header className="rounded-2xl border bg-white p-5">
      <h1 className="text-2xl font-bold">부가세 검토·보완</h1>
      <p className="mt-2 text-slate-600">최종 승인된 통장 선출금 사후결의입니다. 승인 내역과 지출 총액을 유지하고 증빙에 따라 세액을 검토합니다.</p>
      <div className="my-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {["전체","미확인","전표초안","전표확정"].map(s=><button key={s} disabled={preview || loading} onClick={()=>{setStage(s==="전체"?"":s);setSelected([]);}}
          className={"rounded-xl border p-4 text-left "+((stage||"전체")===s?"border-blue-800 bg-blue-50":"border-slate-200")}>
          {s}<b className="mt-1 block text-xl">{rows.filter(r=>s==="전체" || (s==="미확인" ? !r.reviewed : r.voucher===s)).length}건</b>
        </button>)}
      </div>
      <details><summary className="cursor-pointer font-semibold">신고 월 잠금 및 부가세대급금 설정</summary>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span>신고완료 월 {filed.join(", ") || "미등록"}</span>
          <input className={field} type="month" aria-label="신고완료 월" value={month} onChange={e=>setMonth(e.target.value)} />
          <button className={button} disabled={!month || loading || preview} onClick={()=>configure(month)}>신고완료로 잠금</button>
          {!hasSubject && <button className={button} disabled={loading || preview} onClick={()=>configure(null)}>부가세대급금 계정 등록</button>}
        </div>
      </details>
    </header>
    {message && <p role="status" className="rounded-lg bg-slate-100 p-3 font-semibold">{message}</p>}
    {uploading && <p role="status">증빙 인식 중 · {uploading}</p>}
    {!preview && <fieldset disabled={loading} className="flex flex-wrap items-center gap-2" onChange={()=>setSelected([])}>
      <input className={field} aria-label="거래처 또는 결의번호" placeholder="거래처 또는 결의번호" value={search} onChange={e=>setSearch(e.target.value)} />
      <input className={field} type="date" aria-label="시작일" value={from} onChange={e=>setFrom(e.target.value)} />
      <input className={field} type="date" aria-label="종료일" value={to} onChange={e=>setTo(e.target.value)} />
      <select className={field} aria-label="결제수단" value={method} onChange={e=>setMethod(e.target.value)}><option value="">전체 결제수단</option>
        {[...new Set(rows.map(r=>r.method))].map(m=><option key={m}>{m}</option>)}</select>
      <select className={field} aria-label="검토 상태" value={stage} onChange={e=>setStage(e.target.value)}><option value="">전체 상태</option>
        {["미확인","검토완료","증빙 미첨부","전표초안","전표확정"].map(s=><option key={s}>{s}</option>)}</select>
      <button className={button} onClick={()=>void exportRows(visible).catch(()=>setMessage("엑셀 파일을 생성하지 못했습니다."))}>조회 결과 엑셀</button>
    </fieldset>}
    <div className="rounded-xl border bg-white p-4">
      {preview ? <h2 className="text-lg font-bold">변경 내용 확인 · {chosen.length}건</h2> :
        <fieldset disabled={loading} className="flex flex-wrap items-center gap-3">
          <label><input type="checkbox" checked={chosen.length>0 && chosen.length===visible.filter(r=>!r.locked).length} onChange={e=>setSelected(e.target.checked?visible.filter(r=>!r.locked).slice(0,100).map(r=>r.id):[])} /> 전체 선택 (최대 100건)</label>
          <button className={button} disabled={!chosen.length} onClick={inclusive}>선택 건 부가세 포함 계산</button>
          <label className={button}>증빙 일괄 첨부
            <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" multiple disabled={!chosen.length}
              onChange={e=>{void attachBatch(Array.from(e.target.files??[]));e.target.value="";}}/>
          </label>
          <button className={primary} disabled={!chosen.length} onClick={()=>{setPreview(true);setConfirmed(false);setMessage("");}}>{chosen.length}건 미리보기</button>
          <small className="basis-full text-slate-600">일괄 첨부는 파일명 앞에 결의번호를 넣으세요. 예) 지결-2026-0105_영수증.pdf · 계산 결과는 정정 저장 전까지 반영되지 않습니다.</small>
        </fieldset>}
      <div className="mt-4 max-h-[65vh] overflow-auto">
        <table className="w-full min-w-[820px] text-left tabular-nums">
          <thead className="sticky top-0 bg-slate-100"><tr>{["결의번호 · 지출일","거래처 · 결제수단","총액","공급가액","부가세","전표","검토"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead>
          <tbody>{(preview?chosen:visible).map(row=>{
            const draft=get(row), vat=sumVat(draft), active=selected.includes(row.id);
            return <Fragment key={row.id}><tr className={"border-t "+(active?"bg-blue-50":"")}>
              <td className="p-3"><label>{!preview && <input type="checkbox" disabled={row.locked || loading || (!active && selected.length>=100)} checked={active}
                onChange={()=>setSelected(active?selected.filter(id=>id!==row.id):[...selected,row.id])} />} {row.number}</label><br/>{row.date}</td>
              <td className="max-w-48 p-2">{row.vendor}<br/><small>{row.method}</small></td>
              <td>{won(row.gross)}</td><td>{preview && <small>{won(row.gross-row.vat)} →<br/></small>}{won(row.gross-vat)}</td>
              <td>{preview && <small>{won(row.vat)} →<br/></small>}{won(vat)}</td>
              <td><a className="underline" href="/finance" target="_blank" rel="noreferrer">{row.voucher}</a></td>
              <td className="p-2">{row.locked?"별도 검토":active?problem(row)||"검토 가능":row.reviewed?"확인완료":"확인 필요"}</td>
            </tr>
            {active && <tr><td colSpan={7} className="p-4">
              <fieldset disabled={loading || preview} className="space-y-3">
                {draft.items.map(item=><div key={item.id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-48 flex-1">{item.name} · {won(item.gross)}</span>
                  {!preview && <button className={button} onClick={()=>patch(row,item,{vat:splitGross(item.gross,"INCLUDED").vat,category:"PENDING"})}>포함 계산</button>}
                  <label>부가세 <input className={field+" w-28 text-right"} type="number" min={0} max={item.gross-1} value={item.vat}
                    onChange={e=>patch(row,item,{vat:Number(e.target.value),category:"PENDING"})}/></label>
                  <select className={field} aria-label={item.name+" 공제 구분"} value={item.category} onChange={e=>patch(row,item,{category:e.target.value as Treatment,...(e.target.value==="NO_VAT"?{vat:0}:{})})}>
                    {Object.entries(taxLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                  </select>
                </div>)}
                {!preview && <label className="block font-bold">영수증 첨부 및 OCR
                  <input className="ml-3" type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf" onChange={e=>{
                    void attach(row,Array.from(e.target.files??[]));e.target.value="";
                  }} /></label>}
              </fieldset>
              {[...row.files,...draft.files].map(file=><div key={file.id} className="my-2 flex flex-wrap items-center gap-3">
                <button className="text-blue-800 underline" onClick={()=>void openReceipt(file)}>{file.fileName}</button>
                {file.ocrData?.issuer} {file.ocrData?.issuerBusinessNumber} {file.ocrData?.documentDate} {file.ocrData?.cardMethod}
                {file.ocrData?.supplyAmount!=null && <span>공급가액 {won(file.ocrData.supplyAmount)}</span>}
                {file.ocrData?.exemptAmount!=null && <span>면세 {won(file.ocrData.exemptAmount)}</span>}
                {file.ocrData?.totalAmount!=null && <span>합계 {won(file.ocrData.totalAmount)}</span>}
                {file.ocrData?.vatAmount!=null && <span>부가세 {won(file.ocrData.vatAmount)}</span>}
                {!preview && draft.items.length===1 && file.ocrData?.vatAmount!=null && file.ocrData.totalAmount===row.gross &&
                  <button className={button} disabled={loading} onClick={()=>patch(row,draft.items[0],{vat:Number(file.ocrData.vatAmount),category:"PENDING"})}>인식 세액 적용</button>}
                {!preview && draft.files.includes(file) && <button className={button} disabled={loading} onClick={()=>edit(row,{...draft,files:draft.files.filter(f=>f!==file)})}>제외</button>}
              </div>)}
              <p className="mt-3 font-semibold text-amber-800">{compareReceipts([...row.files,...draft.files],row.gross,vat)}
                {row.voucher==="전표확정" && " · 기존 확정전표를 유지하고 공제 차액은 정정전표로 반영합니다."}</p>
              {row.history.map((h,n)=><p className="mt-2 text-slate-500" key={n}>{h}</p>)}
            </td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
        {!visible.length && <p className="p-8 text-center">해당 조건의 결의서가 없습니다.</p>}
      </div>
      {preview && <div className="mt-4 grid gap-3">
        <label>정정 사유<input className={field+" ml-3 w-2/3"} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="증빙 확인 내역 및 변경 근거" /></label>
        <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 선택한 모든 건의 원본 증빙·공제 구분과 마감 전·미신고 기간임을 확인했습니다.</label>
        {blocked && <p role="alert">검토 열의 표시를 확인하고 누락된 내용을 보완하세요.</p>}
        <div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>setPreview(false)}>검토로 돌아가기</button>
        <button className={primary} disabled={busy || !confirmed || blocked || !reason.trim()} onClick={save}>{busy?"저장 중…":"정정 저장 및 전표 반영"}</button></div>
      </div>}
    </div>
  </section>;
}
