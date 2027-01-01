"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { submitTransition } from "./actions";
import { groupChart, lineKey, money, suggestedLine, type ChartLine, type Command, type Overview, type Resolution } from "./model";

const panel = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const field = "max-w-full rounded-md border border-slate-300 bg-white p-2 text-sm";
const button = "rounded-lg bg-blue-800 px-4 py-2 text-sm font-bold text-white hover:bg-blue-900 disabled:opacity-40";
const table = "w-full text-left text-sm tabular-nums [&_td]:p-3 [&_th]:p-3 [&_th]:font-semibold [&_thead]:bg-slate-50 [&_tr]:border-b [&_tr]:border-slate-100";

export function TransitionPanel({ overview, rows }: { overview: Overview; rows: Resolution[] }) {
  const { chart, decision, total, mismatch } = overview;
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const status = decision.status;
  const active = Boolean(decision.activated_at);
  const grouped = groupChart(chart);
  const sum = grouped.reduce((s, x) => s + x.amount, 0);
  const [revision, setRevision] = useState(0);
  function run(input: Command) {
    setMessage("");
    setError("");
    start(async () => {
      try {
        const result = await submitTransition(input);
        if (result.error) return setError(result.error);
        setMessage(input.action === "TRANSFER" ? input.changes.length + "건을 전환했습니다." : "저장했습니다.");
        setRevision(n => n + 1);
        router.refresh();
      } catch { setError("저장 결과를 확인하지 못했습니다. 새로고침 후 확인해 주세요."); }
    });
  }
  return <fieldset disabled={pending} className="grid min-w-0 gap-5">
    <section className={panel}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">12월 26일 임시총회 · 제11호</h2>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-900">
          {status ? { PENDING: "총회 승인 대기", APPROVED: "가결 · 예산 반영 완료", REJECTED: "부결 · 기존 예산 유지" }[status] : "변경안 미등록"}
        </span>
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        {([["최초 승인 예산", 242254968], ["변경 예산안", sum], ["현재 적용 예산", total ?? 0]] as const).map(([label, n]) =>
          <div key={label} className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-600">{label}</p><b className="text-xl tabular-nums">{money(n)}</b></div>)}
      </div>
      <p className="text-sm leading-6">직원 급여는 1~6월 월 230만 원, 7~12월 월 350만 원으로 연 720만 원 증액합니다. 상여금 증액 240만 원은 월평균 20만 원씩 예산에 배분합니다. 실제 지급 내역은 유지합니다.</p>
      {status && <Link className="inline-block text-sm font-bold text-blue-800 underline underline-offset-4" href="/finance/reports?section=budget">인건비 예산안 및 월별 편성액 보기</Link>}
      {mismatch && <p role="alert" className="text-red-800">기존 확정 예산과 변경안의 기준이 다릅니다. 2026년 예산 버전과 항목별 금액을 확인해 주세요.</p>}
      <details>
        <summary className="cursor-pointer font-semibold text-blue-800">계정과목 17개 · 예산 항목 23개 비교</summary>
        <div className="mt-3 overflow-auto">
          <table className={table}>
            <thead><tr>{["기존 예산", "대분류", "계정과목", "세목", "변경 연 예산"].map(x => <th key={x}>{x}</th>)}</tr></thead>
            <tbody>{grouped.map(l => <tr key={l.pos} className={l.code === "OPERATING-REGISTRATION" ? "bg-amber-50" : ""}>
              <td>{l.sources.join(" + ")}</td><td>{l.section}</td><td>{l.account}</td><td>{l.detail}</td>
              <td className="text-right">{money(l.amount)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
      {!status && <button className={button} disabled={mismatch || total !== 242254968} onClick={() => run({ action: "PREPARE" })}>변경안 등록 · 기존 예산 유지</button>}
      {status === "PENDING" && !overview.meetingReached && <p className="rounded-lg bg-amber-50 p-3 text-sm">12월 26일 총회 이후 이 화면에서 의결 결과와 의사록을 등록할 수 있습니다. 자동으로 승인되지 않습니다.</p>}
      {status === "PENDING" && overview.meetingReached && <form className="grid gap-3 border-t border-slate-200 pt-4" onSubmit={e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const action = form.get("decision");
        if (action === "APPROVE" || action === "REJECT") run({ action, reference: String(form.get("reference")), minutes: String(form.get("minutes")), confirmed: form.has("confirm") });
      }}>
        <p className="text-sm">총회 개최 후 실제 의결 결과를 등록해 주세요. 가결을 저장하면 960만 원을 증액하고, 부결을 저장하면 변경안을 종료합니다.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1">의결 결과<select name="decision" className={field} required defaultValue="">
            <option value="">직접 선택</option><option disabled={mismatch} value="APPROVE">원안 가결</option><option value="REJECT">부결</option></select></label>
          <label className="grid gap-1">의결번호<input name="reference" className={field} required minLength={2} maxLength={160} /></label>
          <label className="grid gap-1">의사록 링크<input name="minutes" type="url" className={field} placeholder="https://" required /></label>
        </div>
        <label className="text-sm"><input name="confirm" type="checkbox" required /> 2026년 12월 26일 제11호 의사록과 입력 결과가 일치하며 저장 후 변경할 수 없음을 확인했습니다.</label>
        <button className={button + " justify-self-start"}>의결 결과 저장</button>
      </form>}
      {decision.minutes_url && <a className="text-sm text-blue-800 underline" href={decision.minutes_url} target="_blank" rel="noreferrer">{decision.decision_no} · 의사록 열기</a>}
    </section>
    <section className={panel}>
      <h2 className="text-lg font-bold">계정과목 연결 {active && "· 적용 완료"}</h2>
      <p className="text-sm leading-6">기존 예산별 집행 한도를 유지합니다. 사무등록비는 복사기 임차·문구류 등·회선료에 각각 120만 원씩 표시하고, 사무용품비와 소모품비는 합쳐서 표시합니다.</p>
      {status === "APPROVED" && !active && <form className="grid gap-3" onSubmit={e => {
        e.preventDefault();
        run({ action: "ACTIVATE", confirmed: true });
      }}>
        <label className="text-sm"><input type="checkbox" required /> 세 항목의 배분과 정책 검토 대상 예산을 포함한 전체 계정 연결을 확인했습니다. 신규 지출에 사용합니다.</label>
        <button disabled={mismatch || total !== sum} className={button + " justify-self-start"}>계정과목 및 세목 적용</button>
      </form>}
    </section>
    {(message || error || pending) && <p role="status" className={"sticky top-2 z-10 rounded-lg p-4 font-semibold " + (error ? "bg-red-50 text-red-900" : "bg-blue-50 text-blue-900")}>{pending ? "처리 중입니다…" : error || message}</p>}
    <ResolutionTable key={revision} rows={rows} lines={chart} active={active && !mismatch} run={run} />
  </fieldset>;
}

function ResolutionTable({ rows, lines, active, run }: { rows: Resolution[]; lines: ChartLine[]; active: boolean; run: (c: Command) => void }) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [review, setReview] = useState(false);
  const selected = rows.flatMap(row => {
    const line = lines.find(l => lineKey(l) === choices[row.id]);
    return line && !row.blocked ? [{ row, line }] : [];
  });
  const visible = review ? selected.map(x => x.row) : rows.filter(r =>
    (!filter || (filter === "검토" ? !r.blocked && !suggestedLine(r, lines) : filter === "제외" ? !!r.blocked : filter === r.status))
    && [r.number, r.subject, r.budget, r.account].join(" ").includes(query.trim()));
  const approved = rows.filter(r => r.status === "승인완료");
  return <section className={panel}>
    <h2 className="text-lg font-bold">지출결의서 {rows.length}건 · 전환 미리보기</h2>
    <p className="text-sm">승인완료 {approved.length}건 · 결의금액 {money(approved.reduce((s, r) => s + r.amount, 0))} · 연결 전표 {rows.reduce((s, r) => s + r.vouchers, 0)}건</p>
    {!active && <p className="rounded-md bg-amber-50 p-3 text-sm">예산 가결과 계정 적용 후 문서를 선택할 수 있습니다. 현재는 조회만 가능합니다.</p>}
    {!review && <div className="flex flex-wrap gap-2">
      <input aria-label="결의서 검색" value={query} onChange={e => setQuery(e.target.value)} className={field} placeholder="문서번호, 건명, 계정 검색" />
      <select aria-label="대상 필터" value={filter} onChange={e => setFilter(e.target.value)} className={field}>
        <option value="">전체 상태</option>{["작성중","승인대기","승인완료","검토","제외"].map(x => <option key={x} value={x}>{x === "검토" ? "직접 선택 필요" : x === "제외" ? "전환 완료·제외" : x}</option>)}
      </select>
      {active && <><button className={field} onClick={() => {
        const next = { ...choices };
        for (const row of visible) {
          const line = suggestedLine(row, lines);
          if (line && !next[row.id]) next[row.id] = lineKey(line);
        }
        setChoices(next);
      }}>조회된 추천 항목 선택</button><button className={field} onClick={() => setChoices({})}>전체 해제</button></>}
    </div>}
    <div className="max-h-[55vh] overflow-auto">
      <table className={table + " min-w-[860px]"}>
        <thead className="sticky top-0"><tr>{["문서 · 건명","상태","결의금액","현재 예산 · 계정","출금 / 전표 · 차변","전환 대상"].map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{visible.map(r => {
          const suggested = suggestedLine(r, lines);
          const chosen = lines.find(l => lineKey(l) === choices[r.id]);
          return <tr key={r.id} className={chosen ? "bg-blue-50" : ""}>
            <td className="max-w-56 break-words"><div className="text-xs text-slate-500">{r.number}</div>{r.subject}</td>
            <td className="whitespace-nowrap">{r.status}{r.batch && <div className="text-xs">일괄결의</div>}</td>
            <td className="text-right">{money(r.amount)}</td>
            <td>{r.split ? r.split.map(x => <div key={x.id}>{x.budgetItem} · {money(x.amount)}</div>) : r.budget || "미연결"}<div>{r.account}</div></td>
            <td>{r.withdrawals.length ? <details>
              <summary className="cursor-pointer text-blue-800">{r.banks} / {r.vouchers} · {r.debits || "출금 확인"}</summary>
              {r.withdrawals.map((w, index) => <div className="mt-2 text-xs" key={index}>
                {money(w.amount)} · {w.account ?? "통장 미연결"}
                {w.voucher && <div>{w.voucher} · {w.status} · {w.debit ?? "차변 미연결"}</div>}
              </div>)}
            </details> : "—"}</td>
            <td>{r.blocked ? <span className="text-slate-600">{r.blocked}</span> : r.split ?
              <label>{active && !review && <input type="checkbox" checked={!!chosen} onChange={e =>
                setChoices({ ...choices, [r.id]: e.target.checked ? r.split![0].budgetId + "/14" : "" })} />} 소모품비 · 사무용품+소모품 (배분 유지)</label>
              : review || !active
              ? [chosen ?? suggested].map(l => l ? <span key={l.pos}>{l.account} · {l.detail} ({l.budget})</span> : "직접 선택 필요")
              : <select className={field + " w-64"} aria-label={r.number + " 전환 계정"} value={choices[r.id] ?? ""} onChange={e => setChoices({ ...choices, [r.id]: e.target.value })}>
                <option value="">{suggested ? "미선택 · 추천 " + suggested.account : "미선택 · 직접 검토"}</option>
                {lines.filter(l => !r.budgetId || l.budgetId === r.budgetId).map(l => <option key={lineKey(l)} value={lineKey(l)}>{l.account} · {l.detail} ({l.budget})</option>)}
              </select>}</td>
          </tr>;
        })}</tbody>
      </table>
      {!visible.length && <p className="p-6 text-center">해당 문서가 없습니다.</p>}
    </div>
    {active && <p className="font-semibold">선택 합계 {selected.length}건 · 승인완료 {selected.filter(s => s.row.status === "승인완료").length}건 · {money(selected.reduce((s, x) => s + x.row.amount, 0))}</p>}
    {active && !review && <button disabled={!selected.length} className={button} onClick={() => setReview(true)}>선택 내역 최종 검토</button>}
    {active && review && <form className="grid gap-3" onSubmit={e => {
      e.preventDefault();
      run({ action: "TRANSFER", reason: String(new FormData(e.currentTarget).get("reason")), confirmed: true,
        changes: selected.map(({ row, line }) => ({ id: row.id, stamp: row.stamp, pos: line.pos, budgetId: row.split ? null : line.budgetId })) });
    }}>
      <input name="reason" className={field} aria-label="계정 전환 사유" minLength={2} maxLength={500} placeholder="계정 전환 사유" required />
      <label className="text-sm"><input type="checkbox" required /> 선택한 결의서, 연결 출금 및 전표 차변을 함께 변경합니다. 기존 결재와 지급 내역은 유지됩니다.</label>
      <div className="flex gap-3"><button type="button" className={field} onClick={() => setReview(false)}>다시 선택</button><button className={button}>선택한 {selected.length}건 전환</button></div>
    </form>}
  </section>;
}
