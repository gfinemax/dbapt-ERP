import { useState } from "react";
import { importUsage, total, usageError, won, type UsageDetail } from "./resolution-budget";

const input = "min-w-0 rounded-lg border bg-white px-2 py-2 text-sm";
export default function UsageEditor({ staff, name, amount, date, items, change }: {
  staff: string[]; name: string; amount: number; date: string; items: UsageDetail[]; change: (items: UsageDetail[])=>void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const meal = /복리후생|식대/.test(name);
  const label = meal ? "중식" : /우편|인쇄/.test(name) ? "발송" : /여비|교통/.test(name) ? "출장" :
    /회의/.test(name) ? "회의" : /수수료/.test(name) ? "계약" : /소모품/.test(name) ? "구매" : "사용";
  const issue = usageError(items,amount,staff);
  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      if (file.size>2_000_000) throw new Error("2MB 이하의 파일을 선택해 주세요.");
      const { readExpenseResolutionImportFile } = await import("./expense-resolution-file");
      const lines = importUsage(await readExpenseResolutionImportFile(file),staff);
      if (items.length+lines.length > 200) throw new Error("합계 200행을 초과합니다.");
      change([...items,...lines]);
    } catch (e) { setError(e instanceof Error ? e.message : "파일 내용을 확인해 주세요."); }
    finally { setBusy(false); }
  }
  return <section className="grid min-w-0 gap-2 rounded-xl border bg-white p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">{meal?"식사 참여자":"사용 내역·참여자"} {items.length||""}</h3>
      <button className={input+" font-semibold"} type="button" disabled={busy || items.length>=200}
        onClick={()=>change([...items,{date,label,amount:Math.max(0,amount-total(items)),quantity:1,note:"",people:[]}])}>+ {meal?"참여자":"내역"} 추가</button>
    </div>
    <details className="text-xs text-slate-600"><summary className="cursor-pointer font-bold text-blue-900">엑셀·CSV 일괄 등록</summary>
      <p className="my-2">첫 줄은 제목, 다음 줄부터 사용일(YYYY-MM-DD), 구분, 금액, 참여자(쉼표 구분), 메모, 수량 순으로 작성하세요. 기존 내역에 추가됩니다.</p>
      <a download="사용내역.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent("\uFEFF사용일,구분,금액,참여자,메모,수량\r\n")} className="underline">양식 받기</a>
      <input aria-label="사용 내역 파일" className="mt-2 block w-full file:mr-1 file:rounded file:border file:p-2" type="file" accept=".xlsx,.csv" disabled={busy}
        onChange={e=>{const file=e.target.files?.[0]; e.target.value=""; if(file) void upload(file);}}/>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </details>
    {items.map((d,i)=>{
      function patch(values: Partial<UsageDetail>) {
        change(items.map((item,index)=>i===index?{...item,...values}:item));
      }
      return <fieldset disabled={busy} className="grid min-w-0 gap-2 border-t pt-2" key={i}>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} aria-label="사용일" type="date" value={d.date} onChange={e=>patch({date:e.target.value})}/>
          <input className={input} aria-label="사용 구분" list="usage-labels" placeholder="구분" maxLength={60} value={d.label} onChange={e=>patch({label:e.target.value})}/>
          <label className="grid">금액(원)<input type="number" min={1} className={input} value={d.amount||""} onChange={e=>patch({amount:Number(e.target.value)})}/></label>
          <label className="grid">수량(건)<input type="number" min={1} className={input} value={d.quantity||""} onChange={e=>patch({quantity:Number(e.target.value)})}/></label>
        </div>
        <input className={input} aria-label="사용 메모" value={d.note} maxLength={200} placeholder="품목·사용처·출장 목적·회의명 등" onChange={e=>patch({note:e.target.value})}/>
        <div className="flex flex-wrap gap-2">{[...new Set([...staff,...d.people])].map(person=>
          <label key={person} className="rounded border p-1.5 has-checked:bg-blue-50"><input type="checkbox" checked={d.people.includes(person)}
            onChange={e=>patch({people:e.target.checked?[...d.people,person]:d.people.filter(p=>p!==person)})}/> {person}</label>)}</div>
        <div className="flex justify-between text-xs">
          <span>{d.people.length ? d.people.length+"명 · 1인 평균 "+won(Math.round(d.amount/d.people.length)) : "참여자 미등록"}</span>
          <button type="button" className="text-red-700 underline" onClick={()=>change(items.filter((_,j)=>j!==i))}>내역 삭제</button>
        </div>
      </fieldset>;
    })}
    <datalist id="usage-labels">{["조식","중식","석식","회의 식사","간식","발송","출장","구매","회의","계약"].map(v=><option key={v}>{v}</option>)}</datalist>
    {items.length>0 && <p className={issue?"text-amber-900":"text-emerald-800"}>합계 {won(total(items))} · {issue||"결의금액 일치"}</p>}
  </section>;
}
