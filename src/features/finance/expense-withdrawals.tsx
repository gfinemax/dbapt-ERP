"use client";

import { accountBudget, detailsForPeriod } from "./expense-account-budget";
import { finishFinanceTask } from "./finance-timing";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Pending, usePendingWithdrawals } from "./use-pending-withdrawals";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { withdrawalDraftSubject, type ExpenseResolutionFormOptions, type WithdrawalDraftEdits } from "./expense-resolution-form-options";
import { expenseResolutionHref } from "./expense-entry";
import { resolveWithdrawalDraftClassification, withdrawalDetailAccount } from "./expense-withdrawal-draft";

type Withdrawal = Pending["rows"][number];
type DraftRow = { source: Withdrawal; edits: WithdrawalDraftEdits; saved?: ManagedExpenseResolution; error?: string };

type DraftOptions = Pick<ExpenseResolutionFormOptions, "accountBudgetLinks" | "expenseDetails" | "primaryAccounts" | "vendorContext" | "recentWithdrawalClassifications" | "salaryRecipients">;
const emptyDraftOptions: DraftOptions = { expenseDetails: [] };

const pageSize = 25;
const withdrawalTime = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "Asia/Seoul" });
const button = "rounded-lg border bg-white px-3 py-2 text-sm font-semibold hover:bg-blue-50 disabled:opacity-50";

const primary = "rounded-lg bg-[var(--color-pressed-charcoal)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const formatAmount = (amount: number) => amount.toLocaleString("ko-KR") + "원";

export function ExpenseWithdrawals({ pending, onDraft, busy, onStart, onSave, onFinish, draftOptions = emptyDraftOptions, loadDraftOptions }: {
  pending: ReturnType<typeof usePendingWithdrawals>;
  onDraft: (id: string) => void;
  onStart: () => void;
  onSave: (source: Withdrawal, edits: WithdrawalDraftEdits, saved: ManagedExpenseResolution[]) => Promise<ManagedExpenseResolution>;
  onFinish: (saved: ManagedExpenseResolution[], openReview: boolean) => void;
  draftOptions?: DraftOptions;
  loadDraftOptions?: () => Promise<DraftOptions>;
  busy: boolean;
}) {
  const { filter, setFilter, paged } = pending;
  const { query, month } = filter;
  const [selected, setSelected] = useState(new Map<string, Withdrawal>());
  const edited = useRef(new Map<string, WithdrawalDraftEdits>());
  const [review, setReview] = useState<DraftRow[]>([]);
  const [loadedOptions, setLoadedOptions] = useState<DraftOptions>();
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [active, setActive] = useState("");
  const running = useRef(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!pending.loading) finishFinanceTask("withdrawals", pending.failed);
  }, [pending.loading, pending.failed]);
  useEffect(() => {
    if (!active && !running.current) finishFinanceTask("drafts");
  }, [active, review]);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const search = query.trim().toLowerCase().replaceAll(",", "");
  const filtered = useMemo(() => paged ? pending.rows : pending.rows.filter(row =>
    (!month || (row.sourceTransactionDate ?? row.transactedAt).startsWith(month))
    && (!search || `${row.accountLabel ?? ""} ${row.counterparty ?? ""} ${row.description} ${row.withdrawalAmount}`.toLowerCase().replaceAll(",", "").includes(search))),
  [pending.rows, month, search, paged]);
  const count = paged ? pending.filteredTotal ?? filtered.length : filtered.length;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(pending.page, pages);
  const start = (current - 1) * pageSize;
  const visible = paged ? filtered : filtered.slice(start, start + pageSize);
  const checked = Array.from(selected.values());
  const checkedOnPage = visible.filter(row => selected.has(row.id)).length;
  const chosenAmount = checked.reduce((sum, row) => sum + row.withdrawalAmount, 0);
  const options = loadedOptions ?? draftOptions;
  const details = options.expenseDetails.filter(detail => detail.status === "CONFIRMED");
  const accounts = [...new Set([...(options.primaryAccounts ?? []), ...details.map(withdrawalDetailAccount)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ko"));

  function select(rows: Withdrawal[], value: boolean) {
    setSelected(current => {
      const next = new Map(current);
      for (const row of rows) {
        if (value) next.set(row.id, row);
        else next.delete(row.id);
      }
      return next;
    });
  }

  async function fetchDraftOptions() {
    if (!loadDraftOptions || loadedOptions || optionsLoading) return;
    setOptionsLoading(true);
    setOptionsFailed(false);
    try {
      setLoadedOptions(await loadDraftOptions());
    } catch {
      setOptionsFailed(true);
    } finally {
      setOptionsLoading(false);
    }
  }

  function updateEdits(row: DraftRow, patch: Partial<WithdrawalDraftEdits>) {
    const edits = { ...row.edits, ...patch };
    edited.current.set(row.source.id, edits);
    setReview(current => current.map(item => item.source.id === row.source.id ? { ...item, edits } : item));
  }

  async function saveDrafts() {
    if (running.current) return;
    running.current = true;
    stop.current = false;
    onStart();
    const saved: ManagedExpenseResolution[] = [];
    try {
      for (const row of review) {
        if (stop.current) break;
        if (row.saved || !row.edits.subject.trim()) continue;
        setActive(row.source.id);
        try {
          const draft = await onSave(row.source, row.edits, saved);
          saved.push(draft);
          select([row.source], false);
          edited.current.delete(row.source.id);
          setReview(current => current.map(item => item === row ? { ...row, saved: draft, error: undefined } : item));
        } catch (error) {
          const message = error instanceof Error && !/Server Components render|digest property/i.test(error.message)
            ? error.message : "저장에 실패했습니다. 출금내역을 다시 확인해 주세요.";
          setReview(current => current.map(item => item === row ? { ...row, error: message } : item));
        }
      }
    } finally {
      running.current = false;
      setActive("");
      setStopping(false);
      onFinish(saved, review.length === 1);
    }
  }

  if (review.length) {
    const remaining = review.filter(item => !item.saved);
    const failed = remaining.filter(item => item.error).length;
    const ready = remaining.filter(item => item.edits.subject.trim()).length;
    const savedCount = review.length - remaining.length;
    const amount = remaining.reduce((sum, row) => sum + row.source.withdrawalAmount, 0);
    return <section aria-label="출금별 초안 검토" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="font-bold">출금별 초안 검토 · {review.length}건</h2>
          <p className="mt-1 text-sm text-[var(--color-stone)]">{remaining.length
            ? "출금일·거래처·금액은 통장 내역에서 가져옵니다. 건명·계정과목·예산을 확인해 주세요."
            : "임시저장이 끝났습니다. 결의서 번호를 누르면 예산과 증빙을 보완할 수 있습니다."}</p>
        </div>
        <button className={button} disabled={Boolean(active)} onClick={() => setReview([])} type="button">
          {remaining.length ? "선택 목록으로" : "다음 출금 선택"}
        </button>
      </div>
      {optionsLoading && <p className="px-4 pb-2 text-sm" role="status">작성용 계정·예산 기준을 불러오는 중…</p>}
      {optionsFailed && <div className="flex items-center gap-3 px-4 pb-2 text-sm" role="alert">
        계정·예산 기준을 불러오지 못했습니다.
        <button className={button} type="button" onClick={() => void fetchDraftOptions()}>기준정보 다시 불러오기</button>
      </div>}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[68rem] text-left text-sm" aria-label="초안 검토 목록">
          <thead className="sticky top-0 bg-[var(--color-cloud-veil)] text-[var(--color-stone)]">
            <tr><th className="px-4 py-3">출금일 / 계좌</th><th>거래처 / 건명</th><th>계정과목</th><th>예산 세부항목</th><th className="text-right">출금액</th><th className="px-4">저장 결과</th></tr>
          </thead>
          <tbody>{review.map((row, index) => {
            const { source, saved } = row;
            const classification = resolveWithdrawalDraftClassification(source, row.edits, options);
            const period = source.sourceTransactionDate || source.transactedAt;
            const linked = row.edits.accountTitle && !classification.detail ? accountBudget(row.edits.accountTitle, period, options) : undefined;
            const budgetChoices = detailsForPeriod(details, period).filter(detail =>
              !classification.accountTitle || options.accountBudgetLinks?.some(l => l.accountTitle === classification.accountTitle && l.budgetId === detail.budgetId) || withdrawalDetailAccount(detail) === classification.accountTitle || detail.id === classification.detail?.id);
            return <tr key={source.id} className="border-b border-[var(--color-soft-border)]">
              <td className="w-40 whitespace-nowrap px-4 py-3 tabular-nums">{source.sourceTransactionDate ?? source.transactedAt.slice(0, 10)}
                <p className="text-xs text-[var(--color-stone)]">{source.accountLabel}</p>
              </td>
              <td className="py-2 pr-4">
                <p className="mb-1 text-xs text-[var(--color-stone)]">{source.counterparty || source.description}
                  {source.counterparty && source.counterparty !== source.description ? ` · ${source.description}` : ""}
                </p>
                {saved ? <p className="font-semibold">{saved.subject}</p> : <input aria-label={`초안 건명 ${index + 1}`} className="w-full rounded-lg border bg-white px-3 py-2" disabled={Boolean(active)}
                  value={row.edits.subject} onChange={event => updateEdits(row, { subject: event.target.value })} />}
              </td>
              <td className="w-44 py-2 pr-3">
                {saved ? saved.representativeAccountTitle || "미지정" : <select aria-label={`초안 계정과목 ${index + 1}`} className="w-full rounded-lg border bg-white px-2 py-2" value={classification.accountTitle}
                  disabled={Boolean(active) || optionsLoading || optionsFailed}
                  onChange={event => {
                    const accountTitle = event.target.value;
                    updateEdits(row, { accountTitle, detailId: accountBudget(accountTitle, period, options)?.detail?.id ?? "" });
                  }}>
                  <option value="">미지정</option>
                  {classification.accountTitle && !accounts.includes(classification.accountTitle) && <option>{classification.accountTitle}</option>}
                  {accounts.map(account => <option key={account}>{account}</option>)}
                </select>}
              </td>
              <td className="w-60 py-2 pr-4">
                {saved ? saved.budgetItem || "미지정" : <select aria-label={`초안 예산 세부항목 ${index + 1}`} className="w-full rounded-lg border bg-white px-2 py-2" value={classification.detail?.id ?? ""}
                  disabled={classification.accountTitle === "급여" || Boolean(active) || optionsLoading || optionsFailed}
                  onChange={event => {
                    const detail = details.find(item => item.id === event.target.value);
                    updateEdits(row, { detailId: detail?.id ?? "", accountTitle: detail && !options.accountBudgetLinks?.some(l => l.accountTitle === classification.accountTitle && l.budgetId === detail.budgetId) ? withdrawalDetailAccount(detail) : classification.accountTitle });
                  }}>
                  <option value="">{linked ? linked.budgetItem + " · 세부항목 선택" : "미지정"}</option>
                  {budgetChoices.map(detail => <option key={detail.id} value={detail.id}>{detail.name} · {detail.budgetItem}</option>)}
                </select>}
                {!saved && classification.label && <p className="mt-1 text-xs text-blue-900">{classification.label}</p>}
                {!saved && classification.recent && <p className="mt-1 text-xs text-[var(--color-stone)]">최근 승인된 거래처 기준</p>}
                {!(saved ? saved.budgetId : classification.detail?.budgetId ?? linked?.budgetId) && <p className="mt-1 text-xs font-semibold text-amber-800">예산 확인 필요</p>}
              </td>
              <td className="whitespace-nowrap text-right font-bold tabular-nums">{formatAmount(source.withdrawalAmount)}</td>
              <td className="w-48 px-4 py-2">
                {saved ? <Link prefetch={false} target="_blank" rel="noopener noreferrer" className="font-bold text-[var(--color-deep-cobalt)] underline" href={expenseResolutionHref({ resolutionId: saved.id, mode: "edit", editSection: "3" })}>{saved.resolutionNo} ↗</Link>
                  : active === source.id ? "저장 중…" : row.error ? <span className="text-xs text-red-700">{row.error}</span>
                  : !row.edits.subject.trim() ? "건명 입력 필요" : "대기"}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-white p-4 text-sm">
        <div role="status" className="font-bold tabular-nums">
          임시저장 {savedCount} / {review.length}건
          {failed > 0 && <span className="ml-3 text-red-700">실패 {failed}건</span>}
          {remaining.length > ready && <span className="ml-3 text-amber-800">건명 입력 필요 {remaining.length - ready}건</span>}
          {remaining.length > 0 && <span className="ml-3">남은 금액 {formatAmount(amount)}</span>}
        </div>
        {active ? <button className={button} type="button" disabled={stopping} onClick={() => { stop.current = true; setStopping(true); }}>{stopping ? "중단 중…" : "현재 건 저장 후 중단"}</button>
          : remaining.length ? <button type="button" className={primary} disabled={busy || !ready || optionsLoading || optionsFailed} onClick={() => void saveDrafts()}>
            {failed === ready && ready > 0 ? `실패 ${failed}건 다시 저장` : `${ready}건 일괄 임시저장`}
          </button>
          : <Link href={expenseResolutionHref({ resolutionId: review[0].saved!.id, mode: "edit", editSection: "3" })} className={primary}>첫 결의서 검토</Link>}
      </div>
    </section>;
  }
  return <>
    <div className="flex flex-wrap items-center gap-2 p-4">
      <input aria-label="미연결 출금 검색" className="min-w-40 flex-1 rounded-lg border bg-white px-3 py-2 text-sm" placeholder="계좌, 거래처, 적요, 출금액 검색" type="search" maxLength={150} value={query} onChange={e => { setFilter({ query: e.target.value, month, page: 1 }); }} />
      <input aria-label="출금월" className="rounded-lg border bg-white px-3 py-2 text-sm" type="month" value={month} onChange={e => { setFilter({ query, month: e.target.value, page: 1 }); }} />
      {(query || month) && <button type="button" className={button} onClick={() => { setFilter({ query: "", month: "", page: 1 }); }}>초기화</button>}
      <button type="button" className={button} disabled={pending.loading || busy} onClick={pending.refresh}>새로고침</button>
      <Link href="/finance/bank-transactions" prefetch={false} className={button}>전체 통장거래</Link>
    </div>
    {!pending.loading && !pending.failed && (checked.length > 0 || visible.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold tabular-nums" role="status">선택 {checked.length}건 · {formatAmount(chosenAmount)}</span>
            {checked.length > checkedOnPage && <span>현재 페이지 밖 {checked.length - checkedOnPage}건</span>}
            {checked.length > 0 && <button className="text-[var(--color-deep-cobalt)]" onClick={() => setSelected(new Map())} type="button">선택 해제</button>}
          </div>
          <button className={primary} type="button" disabled={busy || !checked.length}
            onClick={() => {
              setReview(checked.map(source => ({ source, edits: edited.current.get(source.id) ?? { subject: withdrawalDraftSubject(source) } })));
              void fetchDraftOptions();
            }}>선택 초안 자동작성</button>
        </div>
    )}
    {pending.loading ? <p role="status" className="p-6 text-center">미결의 출금을 불러오는 중…</p>
      : pending.failed ? <p role="alert" className="p-6 text-center">{pending.error || "출금내역을 불러오지 못했습니다. 새로고침해 주세요."}</p>
      : !filtered.length ? <p className="p-6 text-center">{pending.total ? "검색 조건에 맞는 출금이 없습니다." : "결의서가 연결되지 않은 출금이 없습니다."}</p>
      : <>
        <div className="min-h-0 overflow-auto">
          <table aria-label="결의서 미연결 출금" className="w-full min-w-[36rem] text-left text-sm">
            <thead className="sticky top-0 bg-[var(--color-cloud-veil)] text-[var(--color-stone)]">
              <tr><th className="w-10 pl-4"><input aria-label="현재 페이지 전체 선택" type="checkbox" className="size-4" checked={checkedOnPage === visible.length}
                ref={el => { if (el) el.indeterminate = checkedOnPage > 0 && checkedOnPage < visible.length; }}
                onChange={event => select(visible, event.target.checked)} /></th>
                <th className="px-4 py-3">출금일시</th><th>계좌</th><th>거래처 / 적요</th><th className="text-right">출금액</th><th className="text-center">지출결의</th></tr>
            </thead>
            <tbody>{visible.map(row => (
              <tr key={row.id} className={`border-b border-[var(--color-soft-border)] hover:bg-blue-50 ${selected.has(row.id) ? "bg-blue-50" : ""}`}>
                <td className="pl-4"><input type="checkbox" className="size-4" aria-label={`${row.description} ${formatAmount(row.withdrawalAmount)} 출금 선택`} checked={selected.has(row.id)} onChange={event => select([row], event.target.checked)} /></td>
                <td className="w-36 whitespace-nowrap px-4 py-3 tabular-nums">{row.sourceTransactionDate ?? row.transactedAt.slice(0, 10)}
                  <span className="block text-xs text-[var(--color-stone)]">{withdrawalTime.format(new Date(row.transactedAt))}</span>
                </td>
                <td className="whitespace-nowrap pr-3">{row.accountLabel ?? "–"}</td>
                <td className="break-words py-2 pr-3 font-bold">{row.counterparty || row.description}
                  {row.counterparty && row.description !== row.counterparty && <p className="text-xs font-normal text-[var(--color-stone)]">{row.description}</p>}
                </td>
                <td className="whitespace-nowrap text-right font-bold tabular-nums">{row.withdrawalAmount.toLocaleString("ko-KR")}원</td>
                <td className="w-32 py-2 text-center"><button className={button + " text-[var(--color-deep-cobalt)]"} type="button" disabled={busy} onClick={() => onDraft(row.id)}>이 거래로 작성</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <nav aria-label="출금내역 페이지" className="flex items-center justify-center gap-3 border-t p-3 text-sm">
          <span>{count.toLocaleString("ko-KR")}건</span>
          <button type="button" className={button} disabled={current <= 1} onClick={() => setFilter({ ...filter, page: current - 1 })}>이전</button>
          <span>{current} / {pages}</span>
          <button type="button" className={button} disabled={current >= pages} onClick={() => setFilter({ ...filter, page: current + 1 })}>다음</button>
        </nav>
      </>}
  </>;
}
