"use client";

import { useEffect, useState } from "react";
import type { BankTransactionResolutionCandidate as Withdrawal } from "./expense-compliance-repository";

type Pending = { total: number; rows: (Withdrawal & { accountLabel?: string })[] };
export type LoadPendingWithdrawals = (includeRows: boolean) => Promise<Pending>;

export function usePendingWithdrawals(load: LoadPendingWithdrawals | undefined, fallback: Pending["rows"], initiallyOpen: boolean) {
  const [open, setOpen] = useState(initiallyOpen);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number; expanded: boolean; data?: Pending }>();
  useEffect(() => {
    if (!load) return;
    let active = true;
    void load(open).then(
      data => { if (active) setResult({ version, expanded: open, data }); },
      () => { if (active) setResult({ version, expanded: open }); },
    );
    return () => { active = false; };
  }, [load, open, version]);
  const current = result?.version === version && result.expanded === open;
  const local = load ? [] : fallback.filter(row => !row.linkedResolutionId && row.withdrawalAmount > 0);
  return {
    open, setOpen,
    refresh: () => setVersion(value => value + 1),
    total: load ? result?.data?.total : local.length,
    rows: load ? result?.data?.rows ?? [] : local,
    loading: Boolean(load && !current),
    failed: Boolean(load && current && !result?.data),
  };
}

const pageSize = 25;
const withdrawalTime = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "Asia/Seoul" });
const button = "rounded-lg border bg-white px-3 py-2 text-sm font-semibold hover:bg-blue-50 disabled:opacity-50";

export function ExpenseWithdrawals({ pending, onDraft, busy }: {
  pending: ReturnType<typeof usePendingWithdrawals>;
  onDraft: (id: string) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("");
  const [page, setPage] = useState(1);
  const search = query.trim().toLowerCase().replaceAll(",", "");
  const filtered = pending.rows.filter(row =>
    (!month || (row.sourceTransactionDate ?? row.transactedAt).startsWith(month))
    && (!search || `${row.accountLabel ?? ""} ${row.counterparty ?? ""} ${row.description} ${row.withdrawalAmount}`.toLowerCase().replaceAll(",", "").includes(search)));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  return <>
    <div className="flex flex-wrap items-center gap-2 p-4">
      <input aria-label="미결의 출금 검색" className="min-w-40 flex-1 rounded-lg border bg-white px-3 py-2 text-sm" placeholder="계좌, 거래처, 적요, 출금액 검색" type="search" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} />
      <input aria-label="출금월" className="rounded-lg border bg-white px-3 py-2 text-sm" type="month" value={month} onChange={e => { setMonth(e.target.value); setPage(1); }} />
      {(query || month) && <button type="button" className={button} onClick={() => { setQuery(""); setMonth(""); setPage(1); }}>초기화</button>}
      <button type="button" className={button} disabled={pending.loading || busy} onClick={pending.refresh}>새로고침</button>
    </div>
    {pending.loading ? <p role="status" className="p-6 text-center">미결의 출금을 불러오는 중…</p>
      : pending.failed ? <p role="alert" className="p-6 text-center">출금내역을 불러오지 못했습니다. 새로고침해 주세요.</p>
      : !filtered.length ? <p className="p-6 text-center">{pending.total ? "검색 조건에 맞는 출금이 없습니다." : "미결의 출금내역이 없습니다."}</p>
      : <>
        <div className="min-h-0 overflow-auto">
          <table aria-label="미결의 출금내역" className="w-full min-w-[36rem] text-left text-sm">
            <thead className="sticky top-0 bg-[var(--color-cloud-veil)] text-[var(--color-stone)]">
              <tr><th className="px-4 py-3">출금일시</th><th>계좌</th><th>거래처 / 적요</th><th className="text-right">출금액</th><th className="text-center">지출결의</th></tr>
            </thead>
            <tbody>{filtered.slice(start, start + pageSize).map(row => (
              <tr key={row.id} className="border-b border-[var(--color-soft-border)] hover:bg-blue-50">
                <td className="w-36 whitespace-nowrap px-4 py-3 tabular-nums">{row.sourceTransactionDate ?? row.transactedAt.slice(0, 10)}
                  <span className="block text-xs text-[var(--color-stone)]">{withdrawalTime.format(new Date(row.transactedAt))}</span>
                </td>
                <td className="whitespace-nowrap pr-3">{row.accountLabel ?? "–"}</td>
                <td className="break-words py-2 pr-3 font-bold">{row.counterparty || row.description}
                  {row.counterparty && row.description !== row.counterparty && <p className="text-xs font-normal text-[var(--color-stone)]">{row.description}</p>}
                </td>
                <td className="whitespace-nowrap text-right font-bold tabular-nums">{row.withdrawalAmount.toLocaleString("ko-KR")}원</td>
                <td className="w-32 py-2 text-center"><button className={button + " text-[var(--color-deep-cobalt)]"} type="button" disabled={busy} onClick={() => onDraft(row.id)}>초안 작성</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <nav aria-label="출금내역 페이지" className="flex items-center justify-center gap-3 border-t p-3 text-sm">
          <span>{filtered.length.toLocaleString("ko-KR")}건</span>
          <button type="button" className={button} disabled={current <= 1} onClick={() => setPage(current - 1)}>이전</button>
          <span>{current} / {pages}</span>
          <button type="button" className={button} disabled={current >= pages} onClick={() => setPage(current + 1)}>다음</button>
        </nav>
      </>}
  </>;
}
