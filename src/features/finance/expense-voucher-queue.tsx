"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { retryExpenseVoucher, type VoucherQueueRow } from "@/app/finance/expense-resolutions/voucher-preview";
import { Button } from "@/components/ui/button";
import { expenseResolutionHref } from "./expense-entry";
import { expenseResolutionListPageSize as pageSize } from "./expense-resolution-list";
import VoucherConfirmationDialog from "./voucher-confirmation-dialog";

const money = (amount: number) => amount.toLocaleString("ko-KR") + "원";
const filters = ["확인 필요", "확정 가능", "자동확정", "수정 이력", "전체"] as const;
type Filter = typeof filters[number];

function matches(row: VoucherQueueRow, filter: Filter) {
  if (filter === "수정 이력") return row.revision > 0 || row.memoChanges > 0;
  if (filter === "자동확정") return row.voucherStatus === "전표확정" && row.automatic;
  if (filter === "확정 가능") return row.voucherStatus !== "전표확정" && row.reason === "확인완료";
  if (filter === "확인 필요") return row.voucherStatus !== "전표확정" && row.reason !== "확인완료";
  return true;
}

export function ExpenseVoucherQueue({ rows, actor }: { rows: VoucherQueueRow[]; actor: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [filter, setFilter] = useState<Filter>(() => rows.some(row => matches(row,"확인 필요")) ? "확인 필요" : "전체");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [review, setReview] = useState<VoucherQueueRow[]>();
  const searched = rows.filter(row => [row.subject,row.resolutionNo,row.voucherNo,row.reason].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const result = searched.filter(row => matches(row,filter));
  const pages = Math.max(1, Math.ceil(result.length / pageSize));
  const current = Math.min(pages, page);
  const visible = result.slice((current-1)*pageSize,current*pageSize);
  const ready = visible.filter(row => matches(row,"확정 가능"));
  function refresh() { start(() => router.refresh()); }

  return <main className="mx-auto max-w-6xl space-y-4 text-slate-900">
    <header className="rounded-2xl border bg-white p-5">
      <Link href="/finance" className="text-sm font-semibold text-blue-800">← 수입·지출 전표관리</Link>
      <h1 className="mt-3 text-2xl font-bold">지출결의 전표 검증</h1>
      <p className="mt-2 text-sm text-slate-600">승인과 지급이 끝난 결의서를 거래일순으로 표시합니다. 재검증은 전표를 변경하지 않습니다. 통합 회계에 연결된 건은 전표 목록에서 확인하세요.</p>
    </header>
    <section className="overflow-hidden rounded-2xl border bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="flex flex-wrap gap-1">{filters.map(value =>
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}
            className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-slate-100 aria-pressed:bg-slate-900 aria-pressed:text-white">
            {value} {searched.filter(row => matches(row,value)).length}
          </button>)}</div>
        <input type="search" aria-label="전표 검색" className="rounded-lg border px-3 py-2 text-sm" value={query}
          onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="결의서·전표번호·내용·사유" />
      </div>
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-4 py-3 text-sm">
        <strong className="mr-auto tabular-nums" role="status">{result.length}건 · {money(result.reduce((sum,row) => sum+row.totalPaymentAmount,0))}</strong>
        <Button disabled={busy} onClick={refresh} variant="outline" size="sm">{busy ? "검증 중…" : "다시 검증"}</Button>
        {ready.length > 0 && <Button disabled={busy} onClick={() => setReview(ready)} size="sm">이 페이지 {ready.length}건 확정 검토</Button>}
      </div>
      {!visible.length && <p className="p-8 text-center text-sm text-slate-600">해당하는 결의서가 없습니다.</p>}
      <ul className="divide-y">{visible.map(row => <li key={row.id} className="grid items-center gap-3 px-4 py-4 text-sm md:grid-cols-[1fr_8rem_12rem_10rem]">
        <div><Link className="font-bold text-blue-900 hover:underline" href={expenseResolutionHref({ resolutionId: row.id })}>{row.subject || row.resolutionNo}</Link>
          <p className="mt-1 text-xs text-slate-600">{row.date} · {row.resolutionNo}{row.revision > 0 && " · 정정 " + row.revision + "회"}{row.memoChanges > 0 && " · 적요 정정 " + row.memoChanges + "회"}</p></div>
        <strong className="tabular-nums md:text-right">{money(row.totalPaymentAmount)}</strong>
        <div><span className={matches(row,"확인 필요") ? "font-semibold text-amber-800" : "font-semibold text-teal-800"}>
          {row.voucherStatus === "전표확정" ? row.automatic ? "자동확정" : "확정 완료" : row.reason === "확인완료" ? "확정 가능" : row.reason || "회계 확인 필요"}</span>
          {row.voucherNo && <Link className="mt-1 block text-xs underline" href={"/finance?resolutionId=" + encodeURIComponent(row.id)}>{row.voucherNo}</Link>}</div>
        <div className="flex justify-end gap-2">
          {matches(row,"확정 가능") ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setReview([row])}>확정 검토</Button>
            : matches(row,"확인 필요") && row.expenseKind === "BANK_POST_APPROVAL" &&
              <Link className="font-semibold text-blue-800 underline" href={"/finance/vat-review?q="+encodeURIComponent(row.resolutionNo)}>증빙·부가세 검토</Link>}
          {row.voucherStatus === "전표확정" && <Link className="font-semibold text-blue-800 underline"
            href={"/finance/expense-vouchers/memo?id="+encodeURIComponent(row.id)}>적요·이력</Link>}
          <Link className="font-semibold text-slate-700 underline" href={expenseResolutionHref({ resolutionId: row.id })}>상세</Link>
        </div>
      </li>)}</ul>
      {pages>1 && <footer className="flex items-center justify-center gap-3 border-t p-3 text-sm">
        <Button variant="outline" size="sm" disabled={current===1} onClick={() => setPage(current-1)}>이전</Button>
        {current} / {pages}
        <Button variant="outline" size="sm" disabled={current===pages} onClick={() => setPage(current+1)}>다음</Button>
      </footer>}
    </section>
    {review && <VoucherConfirmationDialog rows={review} actor={actor} transition={retryExpenseVoucher}
      onClose={changed => { setReview(undefined); if (changed) refresh(); }} />}
  </main>;
}
