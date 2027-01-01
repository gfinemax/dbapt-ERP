"use client";

import { useActionState, useState } from "react";
import { BookOpen, Check, ChevronRight, Copy, Pencil, Printer, Search } from "lucide-react";
import { fields, fieldKeys, type Entry, type Guidance } from "./catalog";
import { current, findEntry, matches, needsReview } from "./model";
import { saveGuide } from "./actions";
import styles from "./manual.module.css";

const action = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#23466e] hover:bg-slate-50 disabled:opacity-50";
function Principles({entries}:{entries:Entry[]}) {
  const comparisons = entries.filter(row=>!row.standalone &&
    (matches(row,"커피쿠폰") || matches(row,"기프티콘") || row.code==="PROMOTION-MEETING"));
  return <div className="space-y-3 text-sm leading-6">
    <h2 className="font-bold text-[#23466e]">커피쿠폰·행사비 사용 기준 비교</h2>
    <div className="divide-y rounded-xl border">
      {comparisons.map(row => <div key={row.id} className="grid items-start gap-2 px-3 py-3 md:grid-cols-[10rem_1fr]">
        <strong className="text-[#23466e]">{row.title.replaceAll(">", " › ")}{needsReview(row) && " · 검토 필요"}</strong>
        <div><p>{current(row).purpose}</p>
          {row.rules.map(rule=><p key={rule} className="font-semibold">{rule}</p>)}
          <p className="text-slate-600">{current(row).caution}</p></div>
      </div>)}
      {!comparisons.length && <p className="p-3">해당 연도에 등록된 비교 기준이 없습니다.</p>}
    </div>
    <p>설문 답례나 총회 참석 독려는 지급 기준과 승인 근거를 먼저 확인하세요. 행사 공지, 구입 수량·단가, 발송 결과와 취소·환불 내역을 대조하고 수령자 정보는 필요한 범위만 남기세요.</p>
    <h2 className="font-bold text-[#23466e]">상신 전 확인할 사항</h2>
    <ol className="list-decimal space-y-1 pl-5">
      <li>거래일과 예산 귀속연도, 대상, 사용 목적, 지급 기준을 확인합니다. 예산이 부족하면 조정 절차를 검토합니다.</li>
      <li>한 번에 여러 목적으로 결제했다면 품목별 금액을 나누고 합계와 실제 지출액을 대조합니다.</li>
      <li>선출금은 통장 원본을 연결하고 사후결의 경위를 적습니다. 법인카드 사용분과 카드대금 출금이 같은 지출인지 확인합니다.</li>
      <li>증빙이 없으면 실제 사유와 대체 자료를 남기고 허용 기준을 확인합니다. 보완·반려 후에도 지급 사실은 남습니다.</li>
      <li>환불·환수가 발생하면 원본과 입금 내역, 정정전표를 연결합니다. 마감된 기간은 회계 담당자와 확인합니다.</li>
    </ol>
  </div>;
}

function CopySample({ value }: { value: string }) {
  const [state, setState] = useState("");
  return <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
    <button className={action} type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setState("복사했습니다."); }
      catch { setState("위 예문을 선택해 복사해 주세요."); }
    }}><Copy size={15}/>예문 복사</button>
    <span className="text-xs font-medium text-slate-600" role="status">{state || "대괄호 안을 실제 내용으로 바꿔 주세요."}</span>
  </div>;
}

function Description({ row, content, compact = false }: { row: Entry; content: Guidance; compact?: boolean }) {
  return <>
    <dl className="mt-4 divide-y border-y text-sm leading-6">
      {[
        ["예산 산출근거", row.basis], ["연결 계정과목", row.accounts.join(" · ") || "연결 계정 없음"],
        ["세부항목",row.details.join(" · ") || "등록된 세부항목 없음"],
        ...fieldKeys.slice(0,4).map(key => [fields[key], content[key]]),
      ].map(([label,value]) => <div key={label} className="grid gap-1 py-3 sm:grid-cols-[9.5rem_1fr]">
        <dt className="font-semibold text-slate-600">{label}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd>
      </div>)}
    </dl>
    <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-6">
      <h3 className="font-bold text-[#23466e]">{fields.sample}</h3>
      <p className="mt-1 whitespace-pre-wrap">{content.sample}</p>
      {!compact && <CopySample value={content.sample}/>}
    </div>
  </>;
}

function Editor({ row, start, close }: { row: Entry; start: Guidance; close: () => void }) {
  const [result, submit, pending] = useActionState(saveGuide, "");
  const [draft, setDraft] = useState(start);
  const [note, setNote] = useState("");
  return <form data-guide-edit className="mt-4 grid gap-3 text-sm" action={submit}>
    <input type="hidden" name="id" value={row.id}/>
    <input type="hidden" name="revision" value={row.history[0]?.revision ?? 0}/>
    <p className="rounded-lg bg-slate-50 p-3">이 연도의 설명만 변경됩니다. 공식 예산·계정 연결과 자동 추천 규칙은 유지됩니다. 개인 정보와 실제 계좌번호는 입력하지 마세요.</p>
    {fieldKeys.map(key => <label className="grid gap-1 font-semibold" key={key}>{fields[key]}
      <textarea className="rounded-lg border px-3 py-2 font-normal" name={key} required maxLength={600} rows={3} value={draft[key]}
        onChange={e => setDraft({ ...draft, [key]: e.target.value })}/>
    </label>)}
    <label className="grid gap-1 font-semibold">변경 사유
      <input className="rounded-lg border px-3 py-2 font-normal" name="reason" maxLength={200} required value={note} onChange={e => setNote(e.target.value)}/>
    </label>
    {result && result !== "saved" && <p role="alert" className="text-red-800">{result}</p>}
    <div className="flex justify-end gap-2">
      <button className={action} type="button" disabled={pending} onClick={close}>취소</button>
      <button className="rounded-lg bg-[#23466e] px-4 font-bold text-white disabled:opacity-50" type="submit"
        disabled={pending || !note.trim() || fieldKeys.some(k => !draft[k].trim())}>{pending ? "저장 중…" : "설명 저장"}</button>
    </div>
  </form>;
}

function Rules({row}:{row:Entry}) {
  return <section className="mt-4 rounded-lg bg-slate-50 p-3 text-sm leading-6">
    <h3 className="font-bold text-[#23466e]">현재 계정·세부항목 적용 기준</h3>
    <p className="mb-1 text-xs text-slate-600">아래 설명과 기준이 다르면 집행 전에 담당자에게 확인하세요.</p>
    {row.rules.map(rule=><p key={rule}>{rule}</p>)}
  </section>;
}

function Article({ row, canEdit }: { row: Entry; canEdit: boolean }) {
  const latest = row.history[0];
  const content = latest ?? row.initial;
  const [editing, setEditing] = useState<Guidance>();
  return <article className="min-w-0 rounded-2xl border bg-white p-5 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{row.title.replaceAll(">", " › ")}</h2>
      {canEdit && !row.standalone && !editing && <button className={action} type="button" onClick={() => setEditing(content)}><Pencil size={14}/>설명 수정</button>}
    </div>
    <p className="mt-1 text-xs text-slate-500" role="status">{latest ? `수정 ${latest.revision}회 · ${latest.author_name} · ${new Date(latest.created_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}` : row.standalone ? "현재 계정과목 · "+row.code : row.hasTemplate ? "기본 안내" : "신규 항목 · 설명 등록 필요"}</p>
    {!!row.rules.length && <Rules row={row}/>}
    {needsReview(row) && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
      {row.standalone ? "예산 미연결 계정" : !row.confirmed ? "예산 기준 검토 중" : !row.accounts.length ? "계정 미연결" : "사용 기준 검토 필요"} · 집행 전에 담당자에게 적용 기준을 확인하세요.
    </p>}
    {row.standalone ? <p className="mt-4 text-sm leading-6">{content.purpose}</p> : editing ? <Editor row={row} start={editing} close={() => setEditing(undefined)}/> :
      <><Description row={row} content={content}/>
      {!!latest && <details className="mt-4 border-t pt-4 text-sm"><summary className="cursor-pointer font-bold">변경 이력 {row.history.length}건</summary>
        {row.history.map(item => <details key={item.revision} className="mt-3">
          <summary className="cursor-pointer">{item.revision}차 · {item.author_name} · {new Date(item.created_at).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"})} · {item.reason}</summary>
          <Description row={row} content={item} compact/>
          {canEdit && item !== latest && <button type="button" className={action} onClick={() => setEditing(item)}>이 버전으로 수정</button>}
        </details>)}
        {canEdit && <button type="button" className={action + " mt-3"} onClick={() => setEditing(row.initial)}>기본 안내로 수정</button>}
      </details>}</>}
  </article>;
}

export function Manual({ entries, year, years, requested, initialItem, initialId, initialCode, initialQuery, canEdit }: {
  entries: Entry[]; year: number; years: number[]; requested?: string; initialItem?: string; initialId?:string; initialCode?:string; initialQuery?: string; canEdit: boolean;
}) {
  const initial = initialCode ? entries.find(row=>!row.standalone && row.code===initialCode) : findEntry(entries,initialItem,initialId);
  const [selected, setSelected] = useState(initial?.id);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [group, setGroup] = useState("");
  const filtered = entries.filter(row => (!group || row.group === group) && matches(row,query));
  const unresolved = !selected && !initial && !!(initialItem || initialId || initialCode) && !query && !group;
  const row = filtered.find(r => r.id === selected) ?? (unresolved ? undefined : filtered[0]);
  const groups = [...new Set(entries.map(r => r.group))];
  return <div className={styles.manual}>
    <div className="space-y-3 print:hidden">
      <header className="rounded-2xl border bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <BookOpen aria-hidden className="text-[#23466e]" size={24}/>
          <h1 className="mr-auto text-xl font-black">운영비 사용 매뉴얼</h1>
          <select className={action} aria-label="예산연도" value={year} onChange={e => {
            const target = row?.standalone ? "&id="+encodeURIComponent(row.id) : row?.code
              ? "&code="+encodeURIComponent(row.code) : "&item="+encodeURIComponent(row?.title??"");
            window.location.assign("?year="+e.target.value+target);
          }}>{years.map(y => <option key={y} value={y}>{y}년 예산</option>)}</select>
          <button className={action} onClick={() => window.print()} type="button"><Printer size={16}/>전체 인쇄</button>
        </div>
        <p className="mt-2 text-sm text-slate-600">대상과 목적을 기준으로 예산항목을 찾으세요. 실제 집행 시 해당 연도의 승인 예산과 조합 규정을 우선 확인하세요.</p>
        {requested && Number(requested) !== year && <p role="alert" className="mt-2 text-sm text-amber-900">요청한 연도의 예산이 없어 {year}년 기준을 참고용으로 표시합니다.</p>}
        {(initialItem || initialId || initialCode) && !initial && !selected && <p className="mt-2 text-sm text-amber-900">선택한 항목과 일치하는 예산이 없습니다. 아래에서 직접 찾아보세요.</p>}
        <details open={!!initialQuery} className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-sm font-bold text-[#23466e]">커피쿠폰·행사비 비교표와 상신 전 점검 열기</summary>
          <div className="mt-3"><Principles entries={entries}/></div>
        </details>
      </header>
      <div className="grid items-start gap-3 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <aside className="rounded-2xl border bg-white p-4">
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-3 text-slate-500" size={17}/>
            <input type="search" className="w-full rounded-lg border py-2.5 pl-9 pr-2 text-sm" aria-label="계정·지출 목적 검색"
              value={query} placeholder="커피쿠폰, 주차비, SMS 등" onChange={e => setQuery(e.target.value)}/>
          </div>
          <div className="my-3 flex items-center justify-between gap-2 text-sm">
            <select aria-label="분류" value={group} onChange={e => setGroup(e.target.value)} className="rounded-lg border p-2">
              <option value="">전체 분류</option>{groups.map(g => <option key={g}>{g}</option>)}
            </select>
            <span role="status" className="text-slate-500">{filtered.length} / {entries.length}개</span>
          </div>
          <nav aria-label="운영비 예산항목" className="max-h-52 overflow-y-auto lg:max-h-[65vh]">
            {filtered.map(item => <button key={item.id} aria-current={item === row ? "true" : undefined}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-slate-50 aria-current:bg-[#eaf1f9] aria-current:text-[#23466e]"
              onClick={() => setSelected(item.id)} type="button">
              <span>{item.title.replaceAll(">", " › ")}
                {item.standalone ? <small className="block text-slate-500">예산 미연결 · {item.code}</small> :
                  item.accounts.some(name=>name!==item.title) && <small className="block text-slate-500">{item.accounts.join(" · ")}</small>}
              </span>
              {!needsReview(item) ? <ChevronRight size={15} aria-hidden/> : <span className="shrink-0 text-xs text-amber-800">검토</span>}
            </button>)}
          </nav>
        </aside>
        {row ? <Article key={row.id + ":" + (row.history[0]?.revision ?? 0)} row={row} canEdit={canEdit}/> :
          <div className="rounded-xl border bg-white p-6"><p className="mb-3">{unresolved ? "왼쪽 목록에서 확인할 항목을 선택하세요." : "조건에 맞는 항목이 없습니다."}</p>
          <button type="button" className={action} onClick={() => {setGroup("");setQuery("");setSelected(entries[0]?.id);}}>검색 초기화</button></div>}
      </div>
    </div>
    <div className={styles.printOnly} aria-hidden="true">
      <h1 className="mb-6 text-2xl font-bold">{year}년 운영비 사용 매뉴얼</h1>
      <Principles entries={entries}/>
      {entries.map(entry => <article key={entry.id}>
        <p className="text-xs text-slate-600">{year}년 운영비 사용 매뉴얼 · {entry.history[0] ? `수정 ${entry.history[0].revision}회` : "기본 안내"}</p>
        <h2 className="flex items-center gap-2 text-xl font-bold">{entry.title.replaceAll(">", " › ")}
          {!needsReview(entry) ? <Check size={16}/> : " · 기준 확인 필요"}</h2>
        {!!entry.rules.length && <Rules row={entry}/>}
        {entry.standalone ? <p>예산 미연결 계정 · {entry.code} · {entry.initial.purpose}</p> : <Description compact row={entry} content={current(entry)}/>}
      </article>)}
    </div>
  </div>;
}
