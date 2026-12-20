"use client";

import { Suspense, use, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { Landmark } from "lucide-react";
import { expenseResolutionHref } from "@/features/finance/expense-entry";
import type { CashSource } from "./cash-flow-repository";

export type CashRow = {
  id: string;
  accountId: string | null;
  balanceAfter: number | null;
  date: string;
  income: number;
  expense: number;
  page: number;
  stage: string;
  evidence: string | null;
  resolution: string | null;
};
type Mode = "일별" | "월별" | "분기별";
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const bank = "/finance/bank-transactions?origin=BANK_TRANSACTION";
const pad = (n: number) => String(n).padStart(2, "0");

function transactionHref(row: CashRow) {
  return bank + "&" + new URLSearchParams({
    from: row.date,
    to: row.date,
    page: String(row.page),
    transactionId: row.id,
  });
}

export function periods(rows: CashRow[], year: number, mode: Mode, month: number) {
  const daily = mode === "일별";
  const size = mode === "분기별" ? 3 : 1;
  const length = daily ? new Date(year, month, 0).getDate() : 12 / size;
  const points = Array.from({ length }, (_, i) => {
    const start = daily ? month : i * size + 1;
    const end = start + size - 1;
    const from = [year, pad(start), pad(daily ? i + 1 : 1)].join("-");
    const to = daily ? from : [year, pad(end), pad(new Date(year, end, 0).getDate())].join("-");
    return { label: i + 1 + mode.slice(0, -1), from, to, rows: [] as CashRow[], income: 0, expense: 0 };
  });
  for (const row of rows) {
    const m = Number(row.date.slice(5, 7));
    if (daily && m !== month) continue;
    const point = points[daily ? Number(row.date.slice(8)) - 1 : Math.floor((m - 1) / size)];
    point.rows.push(row);
    point.income += row.income;
    point.expense += row.expense;
  }
  return points;
}

type CashPoint = ReturnType<typeof periods>[number];
const tooltipWidth = 208;
const tooltipGap = 8;

function tooltipPosition(bounds: DOMRect, rect: DOMRect): CSSProperties {
  const left = rect.left - bounds.left;
  const right = bounds.right - rect.right;
  // Keep the hovered bars clear. On narrow screens place the card above the plot.
  if (Math.max(left, right) < tooltipWidth + tooltipGap) {
    const centered = left + (rect.width - tooltipWidth) / 2;
    return { bottom: "100%", left: Math.max(0, Math.min(centered, bounds.width - tooltipWidth)) };
  }
  return right >= left
    ? { top: tooltipGap, left: left + rect.width + tooltipGap }
    : { top: tooltipGap, right: right + rect.width + tooltipGap };
}

function CashChart({ points, active, select }: {
  points: CashPoint[];
  active: CashPoint;
  select: (index: number) => void;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  const [preview, setPreview] = useState<{ index: number; position: CSSProperties } | null>(null);
  const point = preview && points[preview.index];
  const open = !!point;
  const max = Math.max(1, ...points.flatMap((p) => [p.income, p.expense]));

  useEffect(() => {
    if (!open) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") setPreview(null);
    }
    function outside(event: PointerEvent) {
      if (!chart.current?.contains(event.target as Node)) setPreview(null);
    }
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  function show(index: number, button: HTMLButtonElement) {
    if (!chart.current) return;
    const position = tooltipPosition(chart.current.getBoundingClientRect(), button.getBoundingClientRect());
    setPreview({ index, position });
  }

  return (
    <div ref={chart} className="relative" role="group" aria-label="기간별 입출금 그래프">
      <div className="overflow-x-auto" onScroll={() => setPreview(null)}>
        <div
          className="flex bg-[linear-gradient(#eef2f7_1px,transparent_1px)] bg-[length:100%_40px]"
          style={{ minWidth: points.length * 40 }}
        >
          {points.map((p, i) => (
            <button
              key={p.from}
              type="button"
              aria-label={p.rows.length
                ? p.label + " 입금 " + won(p.income) + " 출금 " + won(p.expense)
                : p.label + " 등록 거래 없음"}
              aria-describedby={point === p ? tooltipId : undefined}
              aria-pressed={active === p}
              onMouseEnter={(event) => show(i, event.currentTarget)}
              onMouseLeave={() => setPreview(null)}
              onFocus={(event) => show(i, event.currentTarget)}
              onBlur={() => setPreview(null)}
              onClick={(event) => {
                select(i);
                show(i, event.currentTarget);
              }}
              className="min-w-0 flex-1 cursor-pointer rounded-lg px-0.5 text-xs hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-700"
            >
              <span className="flex h-40 items-end justify-center gap-0.5">
                {[p.income, p.expense].map((n, j) => (
                  <span
                    key={j}
                    className={"w-1/3 max-w-6 rounded-t " + (j ? "bg-blue-500" : "bg-rose-500")}
                    style={{ height: (n / max) * 100 + "%", minHeight: n ? 1 : 0 }}
                  />
                ))}
              </span>
              <span className="block pt-2 font-semibold">{p.label}</span>
              <span className="block pb-1 text-[11px] text-slate-500">{p.rows.length ? p.rows.length + "건" : "–"}</span>
            </button>
          ))}
        </div>
      </div>
      {preview && point && (
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute z-20 max-w-full rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg"
          style={{ width: tooltipWidth, ...preview.position }}
        >
          <div className="flex items-center justify-between font-bold">
            <span>{point.from.slice(0, 4)}년 {point.label.endsWith("일") && Number(point.from.slice(5, 7)) + "월 "}{point.label}</span>
            <span className="text-slate-500">{point.rows.length ? point.rows.length + "건" : "등록 거래 없음"}</span>
          </div>
          {!!point.rows.length && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-y-1">
              <dt>입금</dt><dd className="text-right font-bold text-rose-600">{won(point.income)}</dd>
              <dt>출금</dt><dd className="text-right font-bold text-blue-700">{won(point.expense)}</dd>
              <dt className="mt-1 border-t border-slate-200 pt-1">순증감</dt>
              <dd className="mt-1 border-t border-slate-200 pt-1 text-right font-bold">
                {won(point.income - point.expense)}
              </dd>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}

function Transactions({ rows, source }: { rows: CashRow[]; source: CashSource }) {
  const accounts = use(source.accounts);
  const names = new Map(accounts?.map((account) => [account.id, account.name]));
  return (
    <div className="mt-2 max-h-60 overflow-auto">
      <table aria-label="은행 거래 내역" className="w-full whitespace-nowrap text-right text-xs">
        <thead className="sticky top-0 bg-slate-50 text-slate-600">
          <tr>
            <th className="p-2 text-left">거래일 · 계좌</th>
            <th className="p-2">입금</th>
            <th className="p-2">출금</th>
            <th className="p-2">거래 후 잔액</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="p-2 text-left">
                <a className="font-semibold text-blue-700 hover:underline" href={transactionHref(row)}>
                  {row.date} ↗
                </a>
                <span className="block max-w-40 whitespace-normal text-slate-500">
                  {(row.accountId && names.get(row.accountId)) || "계좌명 미확인"}
                </span>
              </td>
              <td className="p-2 text-rose-600">{row.income ? won(row.income) : "–"}</td>
              <td className="p-2 text-blue-700">{row.expense ? won(row.expense) : "–"}</td>
              <td className="p-2">{row.balanceAfter === null ? "미등록" : won(row.balanceAfter)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Processing({ rows }: { rows: CashRow[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = new Map<string, CashRow[]>();
  function add(label: string, row: CashRow) {
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  }
  for (const row of rows) {
    add(row.stage, row);
    if (row.evidence === "NONE" || row.evidence === "DEFICIENT") add("증빙 없음·불비", row);
    if (row.evidence === "UNKNOWN") add("증빙 조회 불가", row);
  }
  return (
    <div className="mt-2 max-h-60 divide-y divide-slate-100 overflow-auto text-sm">
      {Array.from(groups, ([label, items]) => (
        <details key={label} onToggle={event => {
          const open = event.currentTarget.open;
          setExpanded(previous => ({ ...previous, [label]: open }));
        }}>
          <summary className="cursor-pointer py-2 font-semibold">
            <span className={label === "전표완료" ? "text-emerald-700" : "text-blue-700"}>
              {label} {items.length}건
            </span>
            <span className="float-right">{won(items.reduce((n, r) => n + r.income + r.expense, 0))}</span>
          </summary>
          {expanded[label] && items.map((row) => (
            <a
              key={row.id}
              className="flex justify-between gap-2 bg-slate-50 p-2 text-xs hover:underline"
              href={
                label.startsWith("증빙") && row.resolution
                  ? expenseResolutionHref({ resolutionId: row.resolution })
                  : transactionHref(row)
              }
            >
              <span>
                {row.date} · {row.income ? "입금" : "출금"} {won(row.income + row.expense)}
              </span>
              상세 보기 ↗
            </a>
          ))}
        </details>
      ))}
      {groups.has("증빙 없음·불비") && (
        <p className="pt-2 text-xs text-slate-500">증빙 건은 전표 처리 단계와 중복됩니다.</p>
      )}
    </div>
  );
}

export function CashFlow({ source }: { source: CashSource }) {
  const result = use(source.flow);
  const [mode, setMode] = useState<Mode>("월별");
  const [detail, setDetail] = useState<"거래 내역" | "전표 처리">("거래 내역");
  const [month, setMonth] = useState(Number(result?.rows[0]?.date.slice(5, 7) || 1));
  const [selected, select] = useState<number | null>(null);
  const points = useMemo(() => periods(result?.rows ?? [], source.year, mode, month), [result, source.year, mode, month]);
  const active =
    points[
      selected ??
        Math.max(
          0,
          points.findLastIndex((p) => p.rows.length),
        )
    ];
  const count = points.reduce((n, p) => n + p.rows.length, 0);
  const income = points.reduce((n, p) => n + p.income, 0);
  const expense = points.reduce((n, p) => n + p.expense, 0);
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">자금 입출금</h3>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {(["일별", "월별", "분기별"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              className="rounded-lg px-3 py-2 font-semibold aria-pressed:bg-blue-50 aria-pressed:text-blue-700"
              onClick={() => {
                if (mode === "월별" && m === "일별") setMonth(Number(active.from.slice(5, 7)));
                setMode(m);
                select(null);
              }}
            >
              {m}
            </button>
          ))}
          <form action="/#cash" className="flex gap-1">
            <input
              aria-label="입출금 조회 연도"
              className="w-20 rounded-lg border border-slate-200 p-1"
              type="number"
              name="year"
              min="2000"
              max="2100"
              required
              defaultValue={source.year}
            />
            <button className="rounded-lg bg-slate-100 px-2">조회</button>
          </form>
          {mode === "일별" && (
            <select
              aria-label="조회 월"
              value={month}
              onChange={(e) => {
                setMonth(Number(e.target.value));
                select(null);
              }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}월
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {!result ? (
        <p className="py-5 text-sm">거래 조회 불가 · 권한 또는 연결 상태를 확인해 주세요.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-slate-500">
            은행 거래일 기준(한국 시간) · 계좌 간 이체 및 결의서 작성 전 거래 포함
          </p>
          {result.rows.length > 0 && (
            <p className="mt-1 text-xs font-semibold text-slate-700">
              {source.year}년 {mode === "일별" && month + "월 "}합계 {count.toLocaleString("ko-KR")}건
              {" · "}조회 연도 마지막 거래일 {result.rows[0].date}
            </p>
          )}
          {!count ? (
            <p className="py-6 text-sm">이 기간에 등록된 거래가 없습니다.</p>
          ) : (
            <>
              <div className="my-4 grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["입금", income, "text-rose-600"],
                    ["출금", expense, "text-blue-700"],
                    ["순증감", income - expense, "text-emerald-700"],
                  ] as const
                ).map(([title, value, color]) => (
                  <div className="rounded-xl bg-slate-50 p-3 text-xs font-semibold" key={title}>
                    {title}
                    <div className={"mt-1 break-all text-base font-bold " + color}>{won(value)}</div>
                  </div>
                ))}
              </div>
              <CashChart key={mode + month} points={points} active={active} select={select} />
              <div className="mt-3 flex flex-wrap justify-between border-t border-slate-200 pt-3 text-sm font-bold">
                <h4>
                  {mode === "일별" && month + "월 "}
                  {active.label} 입출금 {active.rows.length}건
                </h4>
                <a className="text-blue-700" href={bank + "&from=" + active.from + "&to=" + active.to}>
                  거래 전체 보기 ↗
                </a>
              </div>
              {!active.rows.length ? (
                <p className="py-3 text-sm text-slate-500">이 기간에 등록된 거래가 없습니다.</p>
              ) : (
                <>
                  <p className="my-1 text-xs">
                    입금 {won(active.income)} · 출금 {won(active.expense)} · 순증감 {won(active.income - active.expense)}
                  </p>
                  <div className="mt-2 flex gap-1 text-xs">
                    {(["거래 내역", "전표 처리"] as const).map((label) => (
                      <button
                        key={label}
                        aria-pressed={detail === label}
                        className="rounded-lg px-3 py-2 font-semibold aria-pressed:bg-blue-50 aria-pressed:text-blue-700"
                        onClick={() => setDetail(label)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {detail === "거래 내역" ? (
                    <Suspense fallback="계좌명 조회 중…">
                      <Transactions key={active.from} rows={active.rows} source={source} />
                    </Suspense>
                  ) : (
                    <Processing key={mode + active.from} rows={active.rows} />
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export function Balances({ source }: { source: CashSource }) {
  const accounts = use(source.accounts);
  const known = accounts?.filter((a) => a.balance !== null) ?? [];
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="flex items-center gap-2 font-bold">
        <Landmark size={18} />
        등록 계좌 잔액
      </h3>
      <p className="mt-2 text-xl font-bold">
        {!accounts
          ? "조회 불가"
          : !accounts.length
            ? "사용 계좌 없음"
            : !known.length
              ? "잔액 미등록"
              : won(known.reduce((n, a) => n + (a.balance ?? 0), 0))}
      </p>
      {!!accounts?.length && (
        <p className="text-xs text-slate-600">
          ERP 등록 기준 · 잔액 확인 {known.length}/{accounts.length}개 계좌 합계
        </p>
      )}
      <div className="mt-2 max-h-36 overflow-auto">
        {accounts?.map((a) => (
          <a
            className="flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 py-2 text-xs hover:underline"
            key={a.id}
            href={bank + "&accountId=" + encodeURIComponent(a.id)}
          >
            <span>
              {a.name}
              <small className="block text-slate-500">
                {a.synced ? "동기화 " + a.synced : "동기화 기록 없음"}
              </small>
            </span>
            <b className="text-blue-700">{a.balance === null ? "미등록" : won(a.balance)} ↗</b>
          </a>
        ))}
      </div>
    </section>
  );
}
