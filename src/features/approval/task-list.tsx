"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import type { InboxTask } from "./unified-inbox-model";

export function TaskList({ tasks, partial, monthLink }: { tasks: InboxTask[]; partial: boolean; monthLink?: string }) {
  const [term, setTerm] = useState("");
  const [period, setPeriod] = useState("");
  const months = [...new Set(tasks.map(t => t.date?.slice(0, 7)).filter(Boolean))].sort();
  const shown = tasks.filter(task => (!period || task.date?.startsWith(period)) &&
    [task.label, task.title, task.search].join(" ").toLowerCase().includes(term.trim().toLowerCase()))
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const amount = shown.reduce((sum, task) => sum + task.amount, 0);
  return <section className="rounded-xl border border-slate-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <h2 className="font-bold">{partial ? "조회된 내역" : "확인대기"} {shown.length}건</h2>
      {!!shown.length && <strong className="text-lg tabular-nums text-[#23466e]">합계 {amount.toLocaleString("ko-KR")}원</strong>}
      {monthLink && <Link className="text-sm font-semibold underline" href={monthLink}>월별 확인·담당자 관리</Link>}
    </div>
    {!!tasks.length && <div className="flex flex-wrap justify-between gap-2 border-y border-slate-100 bg-slate-50 px-4 py-2">
      <select aria-label="조회 기간" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={period} onChange={e => setPeriod(e.target.value)}>
        <option value="">전체 기간</option>{months.map(month => <option key={month}>{month}</option>)}
      </select>
      <input type="search" aria-label="대기 문서 검색" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:max-w-sm" value={term} onChange={e => setTerm(e.target.value)} placeholder="문서번호, 제목, 거래처, 작성자 검색"/>
    </div>}
    {shown.length ? <ul className="divide-y divide-slate-100">{shown.map(task => <li key={task.key}>
      <Link prefetch={false} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#eaf1f9]" href={task.href}>
        <div className="min-w-0"><p className="text-xs text-slate-500">{task.label}{task.date && task.kind !== "small" && " · " + task.date}</p><p className="mt-1 truncate font-semibold">{task.title}</p></div>
        <strong className="shrink-0 text-sm tabular-nums">{task.amount.toLocaleString("ko-KR")}원 →</strong>
      </Link></li>)}</ul> : <div role="status" className="space-y-3 border-t border-slate-100 px-4 py-12 text-center text-sm text-slate-600">
        {partial ? "일부 문서를 조회하지 못했습니다. 위 안내를 확인해주세요." : tasks.length ? "조회 조건에 맞는 문서가 없습니다." :
          <><CheckCircle2 className="mx-auto text-emerald-700" size={32}/><p>현재 확인할 문서가 없습니다.</p>
            <Link className="inline-block font-semibold text-[#23466e] underline" href="/approval/documents?scope=processed">처리 이력 보기</Link></>}
      </div>}
  </section>;
}
