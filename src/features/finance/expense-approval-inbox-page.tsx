"use client";

import { isPaidReview, reviewFor, reviewGroups, reviewRequests, type ReviewCategory, type ReviewChecks } from "./expense-payment-review";
import { approvalOutcome } from "./expense-voucher-outcome";
import { awaitingPayment } from "./expense-payment-status";
import { canAmendExpenseAccountingReview, canApproveExpense, canEditExpense } from "./expense-access-model";
import type { ReimbursementMember } from "./reimbursement-domain";
import styles from "./expense-approval-inbox.module.css";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { compareInboxDates, defaultInboxSort, inboxFilters, type InboxDateSort, type InboxPagination } from "./expense-inbox-list";
import { type ReactNode, Fragment, useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import dynamic from "next/dynamic";

import { ErpShell } from "@/components/erp-shell";
import { linkExpenseDebit, type DebitLinkInput } from "@/app/approval/inbox/voucher-review";
import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { getResolutionSubject } from "./expense-resolution-display";
import { notifyExpenseApprovalChanged } from "./expense-approval-notifications";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { ExpenseCorrectionInput, ExpenseCorrectionOptions } from "./expense-resolution-correction";
import type { ApprovalTransitionRequest, ApprovalTransitionResult, BatchApprovalTransitionRequest } from "./expense-approval-workflow";
import type { DisbursementTransitionRequest, DisbursementTransitionResult } from "./expense-disbursement-workflow";
import { expenseResolutionHref } from "./expense-entry";

const ExpenseApprovalReview = dynamic(
  () => import("./expense-approval-review").then(module => module.ExpenseApprovalReview),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/25" role="status">
        <p className="rounded-xl bg-white px-6 py-4 text-sm font-semibold shadow-lg">결의서 상세를 불러오는 중…</p>
      </div>
    ),
  },
);

function DetailCell({ href, onOpen, primary, className = "", children }: {
  href: string;
  onOpen: () => void;
  primary?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <td className={`relative cursor-pointer ${className}`} onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onOpen();
    }}>
      <a href={href} tabIndex={primary ? 0 : -1} aria-haspopup="dialog"
        className="block after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-blue-600">
        {children}
      </a>
    </td>
  );
}

function Badge({ value }: { value: string }) {
  const classes: Record<string, string> = {
    작성중: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    승인대기: "bg-[#eaf1f9] text-[#23466e]",
    승인완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
    반려: "bg-red-50 text-[#b42318]",
    지급전: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
    지급대기: "bg-slate-100 text-slate-700",
    지급완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
    보류: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  };

  return <span className={`inline-flex whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${classes[value] ?? classes.작성중}`}>{value}</span>;
}

function useAutoAdvance(viewer?: ReimbursementMember) {
  const key = viewer && `erp.inbox.autoAdvance:${viewer.organization_id}:${viewer.user_id}`;
  function readPreference() {
    try {
      return { key, enabled: Boolean(key && typeof window !== "undefined" && localStorage.getItem(key) === "true") };
    } catch {
      return { key, enabled: false };
    }
  }
  const [preference, setPreference] = useState(readPreference);
  if (preference.key !== key) setPreference(readPreference());

  function setAutoAdvance(enabled: boolean) {
    setPreference({ key, enabled });
    if (key) {
      try { localStorage.setItem(key, String(enabled)); } catch { /* Keep the in-memory setting. */ }
    }
  }
  return { autoAdvance: preference.enabled, setAutoAdvance };
}

function useReviewPosition(viewer?: ReimbursementMember) {
  const key = viewer ? "erp.inbox.review:" + viewer.organization_id + ":" + viewer.user_id : null;
  const [position, setPosition] = useState<{ key: string | null; id: string }>();

  useEffect(() => {
    if (!key) return;
    const frame = requestAnimationFrame(() => {
      try {
        const id = sessionStorage.getItem(key);
        if (id) setPosition({ key, id });
      } catch { /* Storage may be disabled. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);

  function remember(id: string) {
    setPosition({ key, id });
    if (key) {
      try { sessionStorage.setItem(key, id); } catch { /* Keep the in-memory position. */ }
    }
  }

  const restoreRow = useCallback((row: HTMLTableRowElement | null) => {
    if (!row || document.activeElement?.matches('input[type="search"], input[type="text"], input:not([type])')) return;
    row.querySelector<HTMLAnchorElement>('a[tabindex="0"]')?.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, []);

  return { rememberedId: position?.key === key ? position.id : undefined, remember, restoreRow };
}

export function ExpenseApprovalInboxPage({ reviewPromise, pagination, budgets, viewer, amendAccountingReview, loadAccountingReviewOptions, budgetDataError, createEvidenceDownloadUrl, dataLoadError, initialResolutions, transitionApproval, transitionBatchApproval, embedded = false, initialDetailId }: {
  amendAccountingReview?: (input: ExpenseCorrectionInput) => Promise<ManagedExpenseResolution>;
  loadAccountingReviewOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  reviewPromise?: Promise<ReviewChecks | null>;
  budgets?: import("./expense-approval-review").InboxBudgets;
  budgetDataError?: string;
  createEvidenceDownloadUrl?: (storagePath: string) => Promise<string>;
  embedded?: boolean;
  pagination?: InboxPagination;
  initialDetailId?: string;
  viewer?: ReimbursementMember;
  dataLoadError?: string;
  initialResolutions?: ManagedExpenseResolution[];
  transitionApproval?: (input: ApprovalTransitionRequest) => Promise<ApprovalTransitionResult>;
  transitionBatchApproval?: (input: BatchApprovalTransitionRequest) => Promise<{ ok: true; data: ManagedExpenseResolution[] } | { ok: false; error: string }>;
  transitionDisbursement?: (input: DisbursementTransitionRequest) => Promise<DisbursementTransitionResult>;
} = {}) {
  const currentApproverLabel = viewer?.display_name ?? "로그인 필요";
  const router = useRouter();
  const busy = useRef(false);
  const [processing, setProcessing] = useState(false);
  const [filter, setFilter] = useState(pagination?.filter ?? "내 결재대기");
  const [search, setSearch] = useState(pagination?.search ?? "");
  const [dateSort, setDateSort] = useState<InboxDateSort>(pagination?.sort ?? defaultInboxSort);
  const [folded, setFolded] = useState<string[]>([]);
  const monthly = pagination?.view === "monthly";
  const [navigating, startNavigation] = useTransition();
  const inboxHref = useCallback((page: number, status = filter, sort = dateSort, id?: string, view = pagination?.view, period = pagination?.period) => {
    const params = new URLSearchParams({ type: "expense", filter: status, page: String(page) });
    if (view) params.set("view", view);
    if (period) params.set("period", period);
    if (id) params.set("id", id);
    if (search) params.set("q", search);
    params.set("sort", sort.key + "." + sort.direction);
    return "/approval/inbox?" + params;
  }, [dateSort, filter, search, pagination?.view, pagination?.period]);
  const navigate = useCallback((...args: Parameters<typeof inboxHref>) => {
    startNavigation(() => router.replace(inboxHref(...args), { scroll: false }));
  }, [inboxHref, router]);
  useEffect(() => {
    if (!pagination || search === pagination.search) return;
    const timer = setTimeout(() => navigate(1), 350);
    return () => clearTimeout(timer);
  }, [search, pagination, navigate]);

  const [resolutions, setResolutions] = useState<ManagedExpenseResolution[]>(() => initialResolutions ?? []);
  const [previousInitialResolutions, setPreviousInitialResolutions] = useState(initialResolutions);
  if (initialResolutions !== previousInitialResolutions) {
    setPreviousInitialResolutions(initialResolutions);
    setResolutions(initialResolutions ?? []);
  }
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(initialDetailId ?? null);
  const { rememberedId, remember, restoreRow } = useReviewPosition(viewer);
  const { autoAdvance, setAutoAdvance } = useAutoAdvance(viewer);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [workflowError, setWorkflowError] = useState<string | { reloadHref: string; documentNo?: string }>("");
  const needsReload = typeof workflowError !== "string";
  // A full navigation loads the new action references without replaying the decision.
  const errorNotice = needsReload ? <>
    화면이 업데이트되어 결재 요청이 처리되지 않았습니다. 최신 화면에서 내용을 확인한 후 다시 처리해 주세요.{" "}
    <a className="font-bold underline" href={workflowError.reloadHref}>
      {workflowError.documentNo ? `${workflowError.documentNo} 다시 열기` : "결재함 다시 열기"}
    </a>
  </> : workflowError;
  const [actionSuccess, setActionSuccess] = useState<{
    label: string;
    resolution?: ManagedExpenseResolution;
    returnId?: string;
    approvedOrder?: number;
    nextPending?: { id: string; page?: number };
  }>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchReferenceDate, setBatchReferenceDate] = useState("");
  const [batchReason, setBatchReason] = useState("");
  const lastProcessed = actionSuccess?.resolution;
  const approvedOrder = lastProcessed?.id === selectedDetailId ? actionSuccess?.approvedOrder : undefined;
  const nextPending = actionSuccess?.nextPending;
  // Keep the saved result on screen even when the refreshed inbox no longer contains it.
  const selectedDetail = lastProcessed?.id === selectedDetailId ? lastProcessed
    : resolutions.find(resolution => resolution.id === selectedDetailId);
  const canAmendSelectedReview = Boolean(amendAccountingReview && selectedDetail && canAmendExpenseAccountingReview(selectedDetail, viewer));
  const rejectTarget = rejectTargetId ? resolutions.find((resolution) => resolution.id === rejectTargetId) : undefined;

  const listed = pagination ? resolutions.filter(row => pagination.ids.includes(row.id)) : resolutions;
  const myPending = listed.filter(r => viewer && canApproveExpense(r, viewer));
  const [verified, setVerified] = useState<{ request: Promise<ReviewChecks | null>; checks: ReviewChecks | null }>();
  useEffect(() => {
    if (!reviewPromise) return;
    let current = true;
    reviewPromise.then(checks => { if (current) setVerified({ request: reviewPromise, checks }); });
    return () => { current = false; };
  }, [reviewPromise]);
  const verifying = reviewPromise && verified?.request !== reviewPromise;
  const checks = reviewPromise ? verifying ? {} : verified?.checks : undefined;
  const [category, setCategory] = useState<ReviewCategory>();
  const groups = reviewGroups(myPending, checks ?? {});
  const paidReview = (row: ManagedExpenseResolution) => checks !== null && isPaidReview(row);
  const eligible = (id: string) => !checks || reviewFor(checks, id).category === "정상 거래";
  const shown = (id: string) => !category || reviewFor(checks ?? {}, id).category === category;
  const selectable = myPending.filter(row => eligible(row.id) && shown(row.id)).filter(row => !monthly || !folded.includes(row.actualExpenseDate?.slice(0, 7) || "미입력"));
  const selectedPending = selectable.filter((resolution) => selectedIds.includes(resolution.id));
  const summary = pagination?.summary ?? {
    myPendingCount: myPending.length,
    completedCount: resolutions.filter(r => r.approvalStatus === "승인완료").length,
    rejectedCount: resolutions.filter(r => r.approvalStatus === "반려").length,
    waitingAmount: myPending.reduce((sum, r) => sum + r.totalPaymentAmount, 0),
  };
  const filtered = listed.filter(r => {
    const matchesStatus = filter === "전체" || (filter === "내 결재대기" && !!viewer && canApproveExpense(r, viewer)) ||
      (filter === "결재완료" && r.approvalStatus === "승인완료") || (filter === "반려" && r.approvalStatus === "반려") ||
      (filter === "지급대기" && awaitingPayment(r));
    return shown(r.id) && matchesStatus && (pagination || [r.resolutionNo, r.subject, getResolutionSubject(r), r.author, r.representativeVendorName, r.currentApprover].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  });
  const sortedFiltered = pagination ? filtered : filtered.sort(compareInboxDates(dateSort));

  const detailIndex = sortedFiltered.findIndex(row => row.id === selectedDetailId);
  const previousId = sortedFiltered[detailIndex - 1]?.id ?? pagination?.previousId;
  const nextId = sortedFiltered[detailIndex + 1]?.id ?? pagination?.nextId;
  const position = detailIndex < 0 ? undefined
    : `${(pagination?.offset ?? 0) + detailIndex + 1} / ${pagination?.total ?? sortedFiltered.length}`;

  function openDetail(id: string, page?: number) {
    if (busy.current || navigating) return;
    setWorkflowError("");
    if (pagination && !pagination.ids.includes(id)) {
      navigate(page ?? pagination.page + (id === pagination.previousId ? -1 : 1), filter, dateSort, id);
    } else {
      setActionSuccess(undefined);
      setSelectedDetailId(id);
    }
  }

  function closeDetail() {
    if (busy.current || navigating || rejectTargetId || !selectedDetail) return;
    const id = detailIndex >= 0 ? selectedDetail.id : actionSuccess?.returnId;
    if (id) {
      remember(id);
      const month = sortedFiltered.find(row => row.id === id)?.actualExpenseDate?.slice(0, 7) || "미입력";
      if (monthly && folded.includes(month)) setFolded(current => current.filter(m => m !== month));
    }
    setWorkflowError("");
    setSelectedDetailId(null);
    // A deep link or cross-page navigation can leave the modal ID in the URL.
    const url = new URL(window.location.href);
    if (initialDetailId && url.searchParams.get("id") === initialDetailId) {
      url.searchParams.delete("id");
      if (pagination && pagination.page > 1) url.searchParams.set("page", String(pagination.page));
      window.history.replaceState(null, "", url);
    }
  }

  function toggleDateSort(key: InboxDateSort["key"]) {
    if (pagination) return navigate(1, filter, { key, direction: dateSort.key === key && dateSort.direction === "desc" ? "asc" : "desc" });
    setDateSort((current) => current.key === key
      ? { key, direction: current.direction === "desc" ? "asc" : "desc" }
      : { key, direction: "desc" });
  }

  function sortIndicator(key: InboxDateSort["key"]) {
    if (dateSort.key !== key) return "↕";
    return dateSort.direction === "desc" ? "↓" : "↑";
  }

  async function runTransition(resolution: ManagedExpenseResolution, command: "APPROVE" | "REJECT", reason?: string) {
    if (busy.current || !viewer || !canApproveExpense(resolution, viewer)) return false;
    busy.current = true; setProcessing(true);
    setWorkflowError("");
    setActionSuccess(undefined);
    try {
      if (!transitionApproval) {
        setWorkflowError("승인 저장 기능에 연결하지 못했어. 새로고침 후 다시 시도해줘.");
        return false;
      }
      const result = await transitionApproval({ actorLabel: currentApproverLabel, command, expectedCurrentApprover: resolution.currentApprover, expectedStatus: resolution.approvalStatus, expectedAuthorizationVersion: resolution.authorization?.version, reason, resolutionId: resolution.id });
      if (!result.ok) {
        setWorkflowError(result.error);
        return false;
      }
      const transitioned = result.data;
      setResolutions((current) => current.map((item) => item.id === transitioned.id ? transitioned : item));
      setSelectedIds((current) => current.filter((id) => id !== transitioned.id));
      // Capture the next assignment before refresh removes this row from the pending list.
      const index = sortedFiltered.findIndex(row => row.id === resolution.id);
      const approved = command === "APPROVE";
      const hasPosition = approved && index >= 0;
      const next = hasPosition ? sortedFiltered.slice(index + 1).find(row => canApproveExpense(row, viewer)) : undefined;
      const laterPage = hasPosition && !next ? pagination?.nextPending : undefined;
      const advance = approved && autoAdvance && selectedDetailId === resolution.id;
      setSelectedDetailId(advance && next ? next.id : transitioned.id);
      const returnId = index < 0 ? undefined : sortedFiltered[index + 1]?.id
        ?? pagination?.nextId ?? sortedFiltered[index - 1]?.id ?? pagination?.previousId;
      setActionSuccess({
        label: approved ? approvalOutcome([transitioned]) : paidReview(resolution) ? "작성자에게 검토를 요청했습니다." : "반려했습니다.", resolution: transitioned, returnId,
        nextPending: next ? { id: next.id, page: pagination?.page } : laterPage,
        approvedOrder: approved ? resolution.approvalLine.find(step => step.status === "결재대기")?.order : undefined,
      });
      notifyExpenseApprovalChanged();
      if (advance && laterPage) navigate(laterPage.page, filter, dateSort, laterPage.id);
      else router.refresh();
      return true;
    } catch (error) {
      setWorkflowError(unstable_isUnrecognizedActionError(error)
        ? { reloadHref: inboxHref(pagination?.page ?? 1, filter, dateSort, resolution.id), documentNo: resolution.resolutionNo }
        : "결재 처리 결과를 확인하지 못했습니다. 새로고침 후 처리이력을 확인해 주세요.");
      return false;
    } finally { busy.current = false; setProcessing(false); }
  }

  async function linkDebit(input: DebitLinkInput) {
    if (busy.current || navigating || input.resolutionId !== selectedDetailId) return "다른 작업이 진행 중입니다.";
    busy.current = true;
    setProcessing(true);
    try {
      const result = await linkExpenseDebit(input);
      return result.ok ? undefined : result.error;
    } catch (error) {
      if (unstable_isUnrecognizedActionError(error)) return "화면이 업데이트되었습니다. 새로고침 후 다시 확인해 주세요.";
      return "저장 결과를 확인할 수 없습니다. 다시 조회해 주세요.";
    } finally {
      busy.current = false;
      setProcessing(false);
    }
  }

  async function approveResolution(id: string) {
    const resolution = resolutions.find((item) => item.id === id);
    if (resolution) await runTransition(resolution, "APPROVE");
  }

  function openBatchApproval() {
    if (!selectedPending.length) return;
    setWorkflowError("");
    const expenseMonths = [...new Set(selectedPending.map((resolution) => resolution.actualExpenseDate?.slice(0, 7)).filter(Boolean))];
    const month = expenseMonths.length === 1 ? expenseMonths[0]! : undefined;
    setBatchReferenceDate(month ? firstDayOfNextMonth(month) : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }));
    setBatchReason(!selectedPending.every(isPaidReview) && checks ? "지출 근거 및 예산 확인 후 일괄 승인" : month
      ? `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월 조합통장 출금분 일괄 사후승인(현금카드 포함)`
      : "조합통장 출금분 일괄 사후승인(현금카드 포함)");
    setBatchOpen(true);
  }

  async function approveSelectedBatch() {
    if (!selectedPending.length || busy.current || !transitionBatchApproval || !batchReferenceDate || !batchReason.trim()) return;
    busy.current = true;
    setProcessing(true);
    setWorkflowError("");
    setActionSuccess(undefined);
    try {
      const result = await transitionBatchApproval({
        idempotencyKey: crypto.randomUUID(),
        items: selectedPending.map((resolution) => ({
          expectedAuthorizationVersion: resolution.authorization?.version,
          expectedCurrentApprover: resolution.currentApprover,
          expectedStatus: resolution.approvalStatus,
          resolutionId: resolution.id,
        })),
        reason: batchReason.trim(),
        referenceDate: batchReferenceDate,
      });
      if (!result.ok) {
        setWorkflowError(result.error);
        return;
      }
      const transitioned = result.data;
      const changed = new Map(transitioned.map((resolution) => [resolution.id, resolution]));
      setResolutions((current) => current.map((resolution) => changed.get(resolution.id) ?? resolution));
      setSelectedIds([]);
      setBatchOpen(false);
      setActionSuccess({ label: approvalOutcome(transitioned) });
      notifyExpenseApprovalChanged();
      router.refresh();
    } catch (error) {
      setWorkflowError(unstable_isUnrecognizedActionError(error)
        ? { reloadHref: inboxHref(pagination?.page ?? 1) }
        : "일괄 결재 결과를 확인하지 못했습니다. 새로고침 후 처리이력을 확인해 주세요.");
    } finally {
      busy.current = false;
      setProcessing(false);
    }
  }

  function openRejectModal(id: string) {
    setWorkflowError("");
    setRejectTargetId(id);
    setRejectionReason("");
  }

  function closeRejectModal() {
    setWorkflowError("");
    setRejectTargetId(null);
    setRejectionReason("");
  }

  async function rejectResolution(kind: typeof reviewRequests[number]) {
    const reason = rejectionReason.trim();
    if (!rejectTargetId || !reason) {
      return;
    }

    const resolution = resolutions.find((item) => item.id === rejectTargetId);
    if (resolution && await runTransition(resolution, "REJECT", paidReview(resolution) ? `[${kind}] ${reason}` : reason)) closeRejectModal();
  }

  const Container = embedded ? Fragment : ErpShell;
  return (
    <Container {...(embedded ? {} : { userLabel: currentApproverLabel, activeDetailLabel: "지출 승인함", activeLabel: "회계·자금", activeWorkspaceLabel: "전표·증빙" })}>
      {dataLoadError ? <div className="mx-auto mb-4 max-w-[1480px] rounded-xl border border-[var(--color-tangerine)]/30 bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">{dataLoadError}</div> : null}
      {errorNotice && !selectedDetail && !rejectTarget && !batchOpen ? <div className="mx-auto mb-4 max-w-[1480px] rounded-xl border border-[var(--color-tangerine)]/30 bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">{errorNotice}</div> : null}
      <div className={styles.workspace}>
        {!embedded && <h1 className="text-2xl font-bold">지출결의 승인</h1>}
        {embedded ? <section aria-label="지출결의 현황" className="flex flex-wrap items-baseline justify-between gap-2 px-1 text-sm font-semibold text-slate-600">
          <span>결재대기 {summary.myPendingCount}건</span><span>대기금액 <strong className="ml-2 text-lg tabular-nums text-[#23466e]">{formatExpenseResolutionAmount(summary.waitingAmount)}</strong></span>
        </section> : <section aria-label="지출결의 현황" className={styles.summary}>
          <SummaryTile label="내 결재대기" value={`${summary.myPendingCount}건`} />
          <SummaryTile label="내 승인 대기금액" value={formatExpenseResolutionAmount(summary.waitingAmount)} />
          <SummaryTile label="결재완료" value={`${summary.completedCount}건`} />
          <SummaryTile label="반려 문서" value={`${summary.rejectedCount}건`} />
        </section>}

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white">
          {actionSuccess && !selectedDetail ? (
            <div className="mb-3 flex flex-wrap items-center gap-x-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              <p className="font-bold" role="status">{actionSuccess.resolution ? `${actionSuccess.resolution.resolutionNo} ` : ""}{actionSuccess.label}</p>
              <Link className="font-semibold underline" href={expenseResolutionHref({ scope: "processed" })}>내 처리 이력 보기</Link>
            </div>
          ) : null}
          {verifying ? <p className="px-4 pt-3 text-sm text-slate-600" role="status">원본·예산·증빙 대조 중…</p> : checks && <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-xs font-semibold">
            <span className="text-slate-500">현재 페이지</span>
            {groups.map(g => <button type="button" key={g.category} aria-pressed={category === g.category}
              className="rounded-lg border px-3 py-2 aria-pressed:bg-[#23466e] aria-pressed:text-white"
              onClick={() => { setCategory(category === g.category ? undefined : g.category); setSelectedIds([]); }}>
              {g.category} {g.items.length}건 · {formatExpenseResolutionAmount(g.total)}
            </button>)}
            <Link className="ml-auto py-2 text-[#23466e] underline" prefetch={false} href="/finance/expense-followup">사후검토·환수</Link>
          </div>}
          <div className={styles.toolbar}>
            {embedded && pagination ? <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="목록 보기 방식" className="flex rounded-lg bg-slate-100 p-1">
                {["list", "monthly"].map(view => <button type="button" key={view} aria-pressed={pagination.view === view}
                  className="rounded-md px-3 py-1.5 text-sm font-semibold text-slate-600 aria-pressed:bg-[#23466e] aria-pressed:text-white"
                  onClick={() => navigate(1, filter, dateSort, undefined, view)}>{view === "list" ? "목록 보기" : "월별 보기"}</button>)}
              </div>
              <select aria-label="거래월" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={pagination.period}
                onChange={event => navigate(1, filter, dateSort, undefined, pagination.view, event.target.value)}>
                <option value="">전체 기간</option>
                {Array.from(new Set([...pagination.months, pagination.period].filter(Boolean))).map(month => <option key={month}>{month}</option>)}
              </select>
            </div> : <div className="flex flex-wrap items-center gap-1" role="group" aria-label="결재 상태">
              {inboxFilters.map(label => (
                <button key={label} aria-pressed={filter === label} type="button"
                  className="rounded-md px-2.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 aria-pressed:bg-slate-900 aria-pressed:text-white"
                  onClick={() => pagination ? navigate(1, label) : setFilter(label)}>
                  {label}
                </button>
              ))}
            </div>}
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm focus-within:border-blue-600">
              <Search aria-hidden="true" className="size-4 shrink-0 text-slate-500" />
              <input aria-label="지출결의 검색" className="min-w-0 flex-1 text-slate-900 outline-none" placeholder="결의서번호, 작성자, 거래처 검색" value={search} onChange={e => { setSearch(e.target.value); if (pagination) setSelectedIds([]); }} />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 px-3 py-2 sm:px-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-bold">결재함 목록</h2>
              {pagination && <nav aria-label="결재함 페이지" className="flex items-center gap-3 text-xs font-medium text-slate-600">
                <span aria-live="polite">{navigating ? "조회 중…" : `총 ${pagination.total}건`}</span>
                {pagination.pages > 1 && <>
                  <button type="button" disabled={processing || navigating || pagination.page <= 1} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => navigate(pagination.page - 1)}>이전</button>
                  <span>{pagination.page} / {pagination.pages}</span>
                  <button type="button" disabled={processing || navigating || pagination.page >= pagination.pages} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => navigate(pagination.page + 1)}>다음</button>
                </>}
              </nav>}
              {embedded && pagination && (pagination.period || search) && <span className="text-sm font-semibold">조회 합계 {formatExpenseResolutionAmount(pagination.amount)}</span>}
            </div>
            {selectable.length > 0 && (
              <div className={styles.batch}>
                <button className="rounded-md border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" onClick={() => setSelectedIds(selectedPending.length === selectable.length ? [] : selectable.map(row => row.id))} type="button">
                  {selectedPending.length === selectable.length ? "선택 해제" : `${pagination ? "이 페이지 " : ""}${checks ? "정상 거래" : "내 결재대기"} ${selectable.length}건 선택`}
                </button>

              </div>
            )}
          </div>
          <div>
            <table aria-label="결재함 목록" className={styles.list}>
              <thead className="bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)]">
                <tr>
                  <th className="px-3 py-3 text-center"><span className="sr-only">일괄 선택</span></th>
                  <th className="px-4 py-3 text-center">결의서번호</th>
                  <th aria-sort={dateSort.key === "createdAt" ? dateSort.direction === "asc" ? "ascending" : "descending" : "none"} className="px-4 py-3 text-center">
                    <button aria-label="작성일 정렬" className="inline-flex items-center gap-1 font-semibold hover:text-[var(--color-deep-cobalt)]" onClick={() => toggleDateSort("createdAt")} type="button">
                      작성일 <span aria-hidden="true">{sortIndicator("createdAt")}</span>
                    </button>
                  </th>
                  <th aria-sort={dateSort.key === "actualExpenseDate" ? dateSort.direction === "asc" ? "ascending" : "descending" : "none"} className="px-4 py-3 text-center">
                    <button aria-label="거래일 정렬" className="inline-flex items-center gap-1 font-semibold hover:text-[var(--color-deep-cobalt)]" onClick={() => toggleDateSort("actualExpenseDate")} type="button">
                      거래일 <span aria-hidden="true">{sortIndicator("actualExpenseDate")}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3 text-center">작성자</th>
                  <th className="px-4 py-3 text-center">거래처</th>
                  <th className="px-4 py-3 text-center">지출구분</th>
                  <th className="px-4 py-3 text-center">총지급액</th>
                  <th className="px-4 py-3 text-center">현재결재자</th>
                  <th className="px-4 py-3 text-center">승인상태</th>
                  <th className="px-4 py-3 text-center">지급상태</th>
                  <th className="px-4 py-3 text-center">결재 처리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-soft-border)]">
              {sortedFiltered.map((resolution, index) => {
                const month = resolution.actualExpenseDate?.slice(0, 7) || "미입력";
                const first = !index || month !== (sortedFiltered[index - 1].actualExpenseDate?.slice(0, 7) || "미입력");
                const group = monthly && first ? pagination.groups[month] : undefined;
                const monthRows = group ? selectable.filter(row => (row.actualExpenseDate?.slice(0, 7) || "미입력") === month) : [];
                const collapsed = monthly && folded.includes(month);
                const budgetMonth = resolution.budgetMonth?.slice(0, 7) || resolution.budgetSnapshot?.budgetPeriod;
                const canApprove = !!viewer && canApproveExpense(resolution, viewer);

                const highlighted = !selectedDetail && rememberedId === resolution.id;
                const detail = {
                  href: "/approval/inbox?" + new URLSearchParams({ type: "expense", id: resolution.id }),
                  onOpen: () => openDetail(resolution.id),
                };

                  return (
                    <Fragment key={resolution.id}>
                    {group && <tr className={styles.month}><td colSpan={12}>
                      <div className="flex flex-wrap items-center gap-3 px-2">
                        <button className="flex grow items-center gap-3 text-sm font-bold" type="button" aria-expanded={!collapsed}
                          onClick={() => {
                            setFolded(current => collapsed ? current.filter(m => m !== month) : [...current, month]);
                            if (!collapsed) setSelectedIds(ids => ids.filter(id => !monthRows.some(row => row.id === id)));
                          }}>
                          {collapsed ? "▸" : "▾"} {month} · {group.count}건
                          <span className="ml-auto">{formatExpenseResolutionAmount(group.amount)}</span>
                        </button>
                        {!collapsed && <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                          onClick={() => setSelectedIds(monthRows.map(row => row.id))}>{monthRows.length < group.count ? "현재 페이지 " : ""}이 달 {monthRows.length}건 선택</button>}
                      </div>
                    </td></tr>}
                    {!collapsed && <tr ref={highlighted ? restoreRow : undefined}
                      aria-current={highlighted ? "true" : undefined}
                      className="hover:bg-slate-50 focus-within:bg-slate-50 has-checked:bg-[#eaf1f9]">
                      <td className="px-3 py-4 text-center">
                        <input
                          aria-label={`${resolution.resolutionNo} 일괄 선택`}
                          checked={selectedIds.includes(resolution.id)}
                          className="size-4 accent-[#23466e]"
                          disabled={!canApprove || !eligible(resolution.id) || processing || navigating}
                          onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, resolution.id] : current.filter((id) => id !== resolution.id))}
                          type="checkbox"
                        />
                      </td>
                      <DetailCell {...detail} primary className="font-bold text-[#23466e]">{resolution.resolutionNo}</DetailCell>
                      <DetailCell {...detail} className="text-[var(--color-stone)]">{resolution.createdAt}</DetailCell>
                      <DetailCell {...detail} className="text-[var(--color-stone)]">{resolution.actualExpenseDate ?? "미입력"}{monthly && budgetMonth && month !== budgetMonth && <span className="block text-xs font-semibold text-amber-800">예산 {budgetMonth}</span>}</DetailCell>
                      <DetailCell {...detail}>{resolution.author}</DetailCell>
                      <DetailCell {...detail} className="font-semibold">{resolution.vendorName}</DetailCell>
                      <DetailCell {...detail}>{resolution.expenseType}</DetailCell>
                      <DetailCell {...detail} className="text-right font-bold">{formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</DetailCell>
                      <DetailCell {...detail} className="text-[var(--color-stone)]">{resolution.currentApprover ?? "없음"}</DetailCell>
                      <DetailCell {...detail}>
                        <Badge value={resolution.approvalStatus} />
                        {resolution.evidenceStatus === "NONE" ? <p className="mt-1 rounded bg-red-50 px-2 py-1 text-xs font-bold text-red-700">증빙 없음 · 추가 확인 필수</p> : resolution.evidenceStatus === "DEFICIENT" ? <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">증빙불비</p> : null}
                        {resolution.rejectionReason ? <p className="mt-1 text-xs text-[var(--color-tangerine)]">{resolution.rejectionReason}</p> : null}
                      </DetailCell>
                      <DetailCell {...detail}>
                        {checks && paidReview(resolution) ? <span className="text-xs font-semibold text-slate-600">{reviewFor(checks, resolution.id).paid ? "기지출" : "원본 확인"}</span> : <Badge value={resolution.paymentStatus} />}
                        {checks && !verifying && reviewFor(checks, resolution.id).reason && <p className="mt-1 text-xs text-amber-800">{reviewFor(checks, resolution.id).reason}</p>}
                      </DetailCell>
                      <td className="px-4 py-4">
                        <div className={styles.actions}>
                          <button
                            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-[var(--color-stone)]"
                            onClick={() => openDetail(resolution.id)}
                            type="button"
                          >
                            {canApprove && !eligible(resolution.id) ? "개별 검토" : "상세보기"}
                          </button>
                          {canApprove && <>
                          {eligible(resolution.id) && <button
                            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-[var(--color-deep-cobalt)] disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={processing || navigating || needsReload}
                            onClick={() => approveResolution(resolution.id)}
                            type="button"
                          >
                            {paidReview(resolution) ? "적정 확인" : "승인"}
                          </button>}
                          <button
                            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-[var(--color-tangerine)] disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={processing || navigating || needsReload}
                            onClick={() => openRejectModal(resolution.id)}
                            type="button"
                          >
                            {paidReview(resolution) ? "보완 요청" : "반려"}
                          </button>
                          </>}
                        </div>
                      </td>
                    </tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {!sortedFiltered.length && !dataLoadError && (
              <p role="status" className="px-4 py-10 text-center text-sm text-slate-500">{search ? "검색 조건에 맞는 결의서가 없습니다." : pagination?.period ? "선택한 거래월에 결재할 문서가 없습니다." : "해당 상태의 결의서가 없습니다."}</p>
            )}
          </div>
        </section>
      </div>

      {selectedPending.length > 0 && !selectedDetail && !batchOpen && !rejectTarget && (
        <div className="sticky bottom-3 z-10 mx-auto flex w-full max-w-[1480px] flex-wrap items-center justify-end gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-lg" aria-label="일괄 결재" role="group">
          <strong className="mr-auto text-[#23466e]">선택금액 {formatExpenseResolutionAmount(selectedPending.reduce((sum, row) => sum + row.totalPaymentAmount, 0))}</strong>
          <button type="button" onClick={() => setSelectedIds([])}>전체 해제</button>
          <button className="rounded-lg bg-[#23466e] px-4 py-2 font-bold text-white disabled:opacity-50" disabled={processing || navigating || !transitionBatchApproval} onClick={openBatchApproval} type="button">선택 {selectedPending.length}건 일괄 승인</button>
        </div>
      )}
      {selectedDetail ? (
        <ExpenseApprovalReview
          key={`${selectedDetail.id}:${approvedOrder ?? "review"}`}
          // A locally updated document already has a newer snapshot than the initial read.
          legacyReview={checks === null}
          reviewReason={verifying ? "원본 검증 중" : checks ? reviewFor(checks, selectedDetail.id).reason : undefined}
          budgets={initialResolutions?.includes(selectedDetail) ? budgets : undefined}
          autoAdvance={autoAdvance}
          setAutoAdvance={setAutoAdvance}
          approvedOrder={approvedOrder}
          onNextPending={nextPending ? () => openDetail(nextPending.id, nextPending.page) : undefined}
          processing={processing || navigating}
          createEvidenceDownloadUrl={createEvidenceDownloadUrl}
          actionError={rejectTarget ? undefined : errorNotice}
          needsReload={needsReload}
          documentNavigation={position && (
            <nav aria-label="결의서 이동" className="flex items-center gap-1">
              <span aria-live="polite" className="mr-1 text-sm font-semibold tabular-nums text-slate-600">{position}</span>
              <Button aria-label="이전 결의서" disabled={!previousId || processing || navigating} onClick={() => openDetail(previousId)} size="sm" variant="outline"><ChevronLeft className="size-4" /></Button>
              <Button aria-label="다음 결의서" disabled={!nextId || processing || navigating} onClick={() => openDetail(nextId)} size="sm" variant="outline"><ChevronRight className="size-4" /></Button>
            </nav>
          )}
          actionSuccess={lastProcessed && actionSuccess ? {
            label: lastProcessed.id === selectedDetail.id ? actionSuccess.label
              : `${lastProcessed.resolutionNo} ${actionSuccess.label} · 다음 결재 문서를 열었습니다.`,
            href: expenseResolutionHref({ scope: "processed", resolutionId: lastProcessed.id }),
          } : undefined}
          budgetDataError={budgetDataError}
          canApprove={!navigating && !!viewer && canApproveExpense(selectedDetail, viewer)}
          editHref={viewer && canEditExpense(selectedDetail, viewer)
            ? expenseResolutionHref({ resolutionId: selectedDetail.id, mode: "edit" })
            : undefined}
          onApprove={() => approveResolution(selectedDetail.id)}
          onLinkDebit={linkDebit}
          onClose={closeDetail}
          loadCorrectionOptions={canAmendSelectedReview ? loadAccountingReviewOptions : undefined}
          onCorrect={amendAccountingReview && canAmendSelectedReview ? async input => {
            const saved = await amendAccountingReview(input);
            setResolutions(current => current.map(item => item.id === saved.id
              ? { ...saved, workflowTransactionId: item.workflowTransactionId }
              : item));
            return saved;
          } : undefined}
          onReject={() => openRejectModal(selectedDetail.id)}
          resolution={selectedDetail}
          voucherHref={`/finance?resolutionId=${selectedDetail.id}`}
        />
      ) : null}


      {rejectTarget ? (
        <RejectReasonModal
          error={errorNotice}
          needsReload={needsReload}
          processing={processing}
          onCancel={() => { if (!processing) closeRejectModal(); }}
          onChange={setRejectionReason}
          onSubmit={rejectResolution}
          reason={rejectionReason}
          paid={paidReview(rejectTarget)}
          resolutionNo={rejectTarget.resolutionNo}
        />
      ) : null}

      {batchOpen ? (
        <div aria-label="일괄 승인 확인" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="dialog">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div><h2 className="text-xl font-bold">선택 {selectedPending.length}건 일괄 승인</h2><p className="mt-2 text-sm leading-6 text-slate-600">업무 기준일은 거래 정리 기준이야. 전자결재 승인 시각은 현재 결재 계정에서 실제로 승인한 시각으로 별도 기록돼.</p></div>
              <button aria-label="일괄 승인 닫기" className="rounded-full p-2 text-slate-500 hover:bg-slate-100" onClick={() => setBatchOpen(false)} type="button"><X className="size-5" /></button>
            </div>
            <label className="mt-5 block text-sm font-bold">업무 기준일<input className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2" onChange={(event) => setBatchReferenceDate(event.target.value)} type="date" value={batchReferenceDate} /></label>
            <label className="mt-4 block text-sm font-bold">일괄 승인 사유<textarea className="mt-2 min-h-24 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm leading-6" maxLength={300} onChange={(event) => setBatchReason(event.target.value)} value={batchReason} /></label>
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">한 건이라도 결재자·상태·계정 연결이 달라졌으면 전체 승인이 취소돼.</p>
            {errorNotice && <p role="alert" className="mt-3 text-sm text-red-800">{errorNotice}</p>}
            <div className="mt-5 flex justify-end gap-2"><Button onClick={() => setBatchOpen(false)} type="button" variant="outline">취소</Button><Button disabled={processing || needsReload || !batchReferenceDate || !batchReason.trim()} onClick={approveSelectedBatch} type="button">{processing ? "검증 중..." : `${selectedPending.length}건 승인`}</Button></div>
          </div>
        </div>
      ) : null}
    </Container>
  );
}

function firstDayOfNextMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, monthNumber, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function RejectReasonModal({
  paid,
  error,
  needsReload,
  processing,
  onCancel,
  onChange,
  onSubmit,
  reason,
  resolutionNo,
}: {
  error: ReactNode;
  needsReload: boolean;
  processing: boolean;
  onCancel: () => void;
  onChange: (value: string) => void;
  paid: boolean;
  onSubmit: (kind: typeof reviewRequests[number]) => void;
  reason: string;
  resolutionNo: string;
}) {
  const [kind, setKind] = useState<typeof reviewRequests[number]>("보완 요청");
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--color-sky-wash)]/88 px-4" onClick={onCancel}>
      <section
        aria-labelledby="reject-reason-title"
        aria-modal="true"
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] shadow-[0_24px_80px_rgba(16,20,24,0.22)]"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-soft-border)] px-6 py-5">
          <div>
            <h2 className="text-xl font-bold" id="reject-reason-title">
              {paid ? "사후검토 요청" : "반려사유 입력"}
            </h2>
            <p className="mt-2 text-sm text-[var(--color-stone)]">{resolutionNo} {paid ? "· 결재를 돌려보내도 기존 지출은 유지됩니다." : "문서를 반려하는 사유를 입력합니다."}</p>
          </div>
          <button aria-label="닫기" className="rounded-full border border-[var(--color-soft-border)] bg-white p-2 text-[var(--color-stone)]" onClick={onCancel} type="button">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-6">
          {paid && <div className="mb-4 flex gap-2">
            {reviewRequests.map(label => <button type="button" key={label} aria-pressed={kind === label} disabled={processing}
              className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-[#23466e] aria-pressed:text-white" onClick={() => setKind(label)}>{label}</button>)}
          </div>}
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="자주 쓰는 반려 사유">
            {["증빙자료를 첨부해 주세요.", "결의금액을 확인해 주세요.", "예산항목을 확인해 주세요."].map(text => (
              <button key={text} type="button" disabled={processing || reason.includes(text)}
                className="rounded-full border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                onClick={() => onChange([reason.trim(), text].filter(Boolean).join("\n"))}>{text}</button>
            ))}
          </div>
          {error && <p className="mb-2 text-sm text-red-700" role="alert">{error}</p>}
          <label className="grid gap-2 text-sm font-semibold">
            <span>{paid ? "요청 사유" : "반려사유"}</span>
            <textarea
              className="min-h-28 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm"
              onChange={(event) => onChange(event.target.value)}
              disabled={processing}
              maxLength={950} value={reason}
            />
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--color-soft-border)] px-6 py-4">
          <Button className="rounded-full" onClick={onCancel} variant="outline">
            취소
          </Button>
          <Button className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" disabled={processing || needsReload || !reason.trim()} onClick={() => onSubmit(kind)}>
            {paid ? "요청 보내기" : "반려 처리"}
          </Button>
        </div>
      </section>
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return <div><p>{label}</p><strong>{value}</strong></div>;
}
