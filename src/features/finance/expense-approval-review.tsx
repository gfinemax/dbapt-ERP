"use client";

import { ArrowRight, ArrowUpRight, Check, CircleAlert, CircleCheck, ChevronDown, ExternalLink, LoaderCircle, Pencil, Undo2, Maximize2, Minimize2, Printer, X } from "lucide-react";
import { projectBudgetLabel } from "./expense-project";
import { useRouter } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { loadBankVoucherReview, type BankVoucherReview } from "@/app/approval/inbox/voucher-review";
import { getLegacyPendingExpenseApprovalRoute } from "./expense-approval-period";
import { ExpenseResolutionDetailWorkspace, type ExpenseResolutionDetailModal } from "./expense-resolution-detail-modal";
import { ExpenseCorrectionChanges } from "./expense-correction-changes";
import { ExpenseReviewWorkspace } from "./expense-review-workspace";
import { ExpenseResolutionPaperViewport, PaperZoomControls } from "./expense-resolution-paper-viewport";
import { openReviewWindow } from "./expense-review-window";
import { needsPostageReview, postageReview } from "./expense-postage-review";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { normalizeExpenseTiming } from "./expense-resolution-domain";
import { formatHistoryActor } from "./expense-resolution-calculations";
import { getDisplayApprovalLine, getDocumentApprovalParticipants, getEvidenceRows } from "./expense-resolution-document";
import { type ManagedExpenseResolution } from "./expense-resolution-types";
import { ExpenseResolutionPrintPreviewModal } from "./expense-resolution-print-preview";
import { ExpenseDebitPicker, type LinkExpenseDebit } from "./expense-debit-picker";
import { isPaidReview } from "./expense-payment-review";
import { paymentLabel } from "./expense-tax";
import { receiptCount } from "./expense-resolution-display";
import styles from "./expense-approval-review.module.css";

type ReviewProps = Pick<ComponentProps<typeof ExpenseResolutionDetailModal>,
  "resolution" | "actionSuccess" | "budgetDataError" | "canApprove" | "editHref" |
  "onApprove" | "onReject" | "onClose" | "loadCorrectionOptions" | "onCorrect" | "onConfirmVoucher" | "onCreateVoucher" | "voucherHref"
> & {
  legacyReview?: boolean;
  reviewReason?: string | null;
  documentNavigation: ReactNode;
  actionError?: ReactNode;
  needsReload?: boolean;
  createEvidenceDownloadUrl?: (path: string) => Promise<string>;
  processing: boolean;
  autoAdvance: boolean;
  setAutoAdvance: (enabled: boolean) => void;
  approvedOrder?: number;
  onNextPending?: () => void;
  onLinkDebit: LinkExpenseDebit;
};

function HistoryAppendix({ resolution }: { resolution: ManagedExpenseResolution }) {
  return <section className={styles.appendix}>
    <h2 className="mb-4 border-b-2 pb-3 text-xl font-bold">처리이력 · {resolution.resolutionNo}</h2>
    {resolution.history.map(item => <div key={item.id} className="break-inside-avoid border-b py-3">
      <strong>{item.actionAt} · {formatHistoryActor(item)} · {item.actionLabel}</strong>
      {item.comment && <p className="whitespace-pre-wrap">{item.comment}</p>}
      {item.changes && <ExpenseCorrectionChanges changes={item.changes} />}
    </div>)}
    {!resolution.history.length && <p>처리이력이 없습니다.</p>}
  </section>;
}

type PrintScope = "document" | "evidence" | "history" | "pdf";

const narrowScreen = "(max-width: 900px)";

function subscribeToWidth(notify: () => void) {
  const query = window.matchMedia?.(narrowScreen);
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

function DecisionStatus({ resolution, budgetDataError }: Pick<ReviewProps, "resolution" | "budgetDataError">) {
  const linked = resolution.bankTransactions?.length || Number(Boolean(resolution.bankTransactionId));
  const files = resolution.evidenceFiles ?? [];
  const receipts = receiptCount(files);
  const budget = resolution.budgetSnapshot.budgetCheckStatus;
  const budgetWarning = projectBudgetLabel(resolution) ? undefined : budgetDataError ? "예산 조회 실패" : budget !== "정상" && (budget === "주의" ? "예산 주의" : budget);

  return <div className={styles.statuses}>
    {linked > 0 && <span className={styles.connected}><CircleCheck aria-hidden size={15} />통장거래 {linked}건 연결</span>}
    {receipts > 0 ? <span className={styles.connected}><CircleCheck aria-hidden size={15} />영수증 {receipts}건 첨부</span>
      : (linked > 0 || !files.length) && <span className={styles.attention}><CircleAlert aria-hidden size={15} />{linked ? "영수증 미첨부" : "증빙 미첨부"}</span>}
    {files.length > receipts && <span className={styles.connected}><CircleCheck aria-hidden size={15} />{linked || receipts ? "기타 증빙" : "증빙"} {files.length - receipts}건 첨부</span>}
    {budgetWarning && <span className={styles.attention}><CircleAlert aria-hidden size={15} />{budgetWarning}</span>}
  </div>;
}

function useBankVoucherReview(resolution: ManagedExpenseResolution) {
  const enabled = resolution.expenseKind === "BANK_POST_APPROVAL"
    && ["승인대기", "승인완료"].includes(resolution.approvalStatus);
  const [attempt, setAttempt] = useState(0);
  const key = enabled ? [resolution.id, resolution.approvalStatus, resolution.authorization?.version, attempt].join(":") : "";
  const [result, setResult] = useState<{ key: string; data: BankVoucherReview }>();
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    loadBankVoucherReview(resolution.id).then(
      data => { if (!cancelled) setResult({ key, data }); },
      () => { if (!cancelled) setResult({ key, data: { state: "unavailable" } }); },
    );
    return () => { cancelled = true; };
  }, [key, resolution.id]);
  return { enabled, retried: attempt > 0, data: result?.key === key ? result.data : undefined, retry: () => setAttempt(n => n + 1) };
}

function accountIssue({ missingDebit, missingCredit }: { missingDebit: boolean; missingCredit: boolean }) {
  const sides = [missingDebit && "차변", missingCredit && "대변"].filter(Boolean).join("·");
  return sides && `${sides} 계정과목 미연결`;
}

function VoucherDetails({ children, credits }: { children: ReactNode; credits?: string[] }) {
  return <details className="mt-4 border-t pt-4">
    <summary>전표 정보{credits?.length ? <span className="ml-2 text-sm font-medium text-slate-600">대변 · {credits.join(", ")}</span> : null}</summary>
    <div className="mt-3">{children}</div>
  </details>;
}

function VoucherPanel({ data, retry, resolution, disabled, onLinkDebit, retried }: {
  retried: boolean;
  data?: BankVoucherReview; retry: () => void; resolution: ManagedExpenseResolution; disabled: boolean; onLinkDebit: LinkExpenseDebit;
}) {
  const approved = resolution.approvalStatus === "승인완료";
  const total = resolution.totalPaymentAmount;
  const label = approved ? "전표 처리 결과" : "전표 계정 확인";
  if (!data) return null;
  if (data.state === "accounts" && !approved) {
    const issue = accountIssue(data);
    const auto = data.automatic;
    const picker = data.selection && <ExpenseDebitPicker resolutionId={resolution.id} selection={data.selection} disabled={disabled}
      onLink={onLinkDebit} retry={retry} />;
    const ready = !issue && data.vatStatus === "확인완료";
    const panel = <section aria-label={label} className={styles.voucher} data-tone={ready ? "success" : "warning"}>
      <strong>{issue ? <CircleAlert /> : <CircleCheck />}{issue || (auto ? "전표 계정 미리보기" : "차변·대변 계정 연결 완료")}</strong>
      <p>{paymentLabel(resolution)}</p>
      {data.creditNames?.length ? <p>출금계좌 대변 · {data.creditNames.join(", ")}</p> : null}
      {auto && <p><b>{auto.name}</b><br/>예산 · {auto.budget}{auto.detail && " > "+auto.detail}</p>}
      {data.debitNames?.length ? <p role="status">연결된 차변 계정 · {data.debitNames.join(", ")}</p> : null}
      {data.missingDebit && <p>통장거래의 지출 계정이 확정되지 않았습니다. 이대로 최종 승인하면 전표초안으로 남습니다.</p>}
      {auto && picker ? <details><summary className="cursor-pointer font-bold">계정 변경</summary>{picker}</details> : picker}
      {!picker && data.missingDebit && <p>은행거래 관리자가 출금 내역의 계정 분류를 확인해야 합니다.</p>}
      <p>공급가액 {formatExpenseResolutionAmount(resolution.supplyAmount)} · 부가세 {formatExpenseResolutionAmount(resolution.vat)}</p>
      <p className="font-semibold">{ready ? "최종 승인 시 전표 자동확정 예정" : (issue || data.vatStatus || "확인 필요") + " · 회계 확인 예정"}</p>
      {data.missingCredit && <p>출금계좌의 대변 연결 계정을 확인해 주세요.{!data.missingDebit && " 이대로 최종 승인하면 전표초안으로 남습니다."}</p>}
    </section>;
    return issue || retried ? panel : <VoucherDetails key={resolution.id} credits={data.creditNames}>{panel}</VoucherDetails>;
  }
  if (data.state !== "vouchers" || !approved) {
    return <section aria-label={label} className={styles.voucher} data-tone="warning">
      <strong><CircleAlert />{data.state === "unlinked" ? (approved ? "연결된 전표가 없습니다" : "출금 원본 연결 확인 필요") : "전표 상태를 확인할 수 없습니다"}</strong>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="cursor-pointer font-semibold underline" onClick={retry}>다시 조회</button>
        {approved && <a href="/finance" target="_blank" rel="noopener noreferrer">전표관리 열기 <ExternalLink /></a>}
      </div>
    </section>;
  }
  const { vouchers } = data;
  const confirmed = vouchers.filter(v => v.confirmed).length;
  const mismatch = vouchers.reduce((sum, v) => sum + v.amount, 0) !== total;
  const complete = confirmed === vouchers.length && !mismatch;
  const automatic = vouchers.every(v => v.number.includes("-AUTO-"));
  const title = mismatch ? "전표 합계 확인 필요" : confirmed && !complete
    ? `전표확정 ${confirmed}건 · 초안 ${vouchers.length - confirmed}건`
    : complete ? (automatic ? "전표 자동확정 완료" : "전표확정 완료")
      : (automatic ? "전표초안 자동생성 완료" : "전표초안 생성 완료");
  const panel = <section aria-label={label} className={styles.voucher} data-tone={complete ? "success" : "warning"}>
    <strong>{complete ? <CircleCheck /> : <CircleAlert />}{title}</strong>
    <p>{paymentLabel(resolution)} · 부가세 {formatExpenseResolutionAmount(resolution.vat)}</p>
    {!complete && <a href={`/finance/vat-review?q=${encodeURIComponent(resolution.resolutionNo)}`} target="_blank" rel="noopener noreferrer">부가세 검토·보완 <ExternalLink /></a>}
    {mismatch && <p>전표 합계가 결의금액과 다릅니다. 연결된 출금 내역을 확인해 주세요.</p>}
    <ul>
      {vouchers.map(v => <li key={v.id}>
        <div className="flex flex-wrap justify-between gap-x-2 font-semibold text-slate-800">
          <span>{v.number}</span><span>{formatExpenseResolutionAmount(v.amount)}</span>
        </div>
        {accountIssue(v) && <p>{accountIssue(v)}</p>}
        <a href={`/finance?voucherId=${encodeURIComponent(v.id)}`} target="_blank" rel="noopener noreferrer">
          {v.confirmed ? "전표 보기" : "전표초안 보기"} <ExternalLink aria-hidden />
        </a>
      </li>)}
    </ul>
  </section>;
  if (!automatic || confirmed || mismatch) return panel;
  return <VoucherDetails key={resolution.id}>{panel}</VoucherDetails>;
}

function approvalReceipt(resolution: ManagedExpenseResolution, order: number) {
  const participants = getDocumentApprovalParticipants(resolution);
  const step = resolution.approvalLine.find(step => step.order === order);
  const approved = participants.find(person => person.approvalOrder === order);
  const entry = resolution.history.findLast(item => item.actionType === "APPROVED");
  const actor = entry ? formatHistoryActor(entry) : step?.approver;
  const next = resolution.approvalLine.find(step => step.status === "결재대기");
  const pending = next && participants.find(person => person.approvalOrder === next.order && person.name === next.approver);
  const final = resolution.approvalStatus === "승인완료";
  const role = approved?.action ?? step?.role;
  const action = role === "회계검토" || role === "검토" ? role : undefined;
  return {
    status: final ? "최종 승인 완료" : action ? `${action} 완료` : "승인 완료",
    actor: approved && actor === approved.name && approved.title !== approved.action ? `${actor} ${approved.title}` : actor,
    time: step?.processedAt ?? entry?.actionAt ?? resolution.approvedAt,
    result: final ? "최종 승인" : action ? `${action} 승인` : "승인",
    next: final ? undefined : pending ? `${pending.name} ${pending.title}` : resolution.currentApprover,
  };
}

function ApprovalReceipt({ receipt, onNextPending, onClose, processing, actionSuccess }:
  Pick<ReviewProps, "onNextPending" | "onClose" | "processing" | "actionSuccess"> & { receipt: ReturnType<typeof approvalReceipt> }) {
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => { result.current?.focus({ preventScroll: true }); }, []);
  return <div className={styles.decision} role="group" aria-label="승인 결과" ref={result} tabIndex={-1}>
    <div className={styles.receipt}>
      <p role="status"><CircleCheck aria-hidden size={18} />승인이 완료되었습니다.</p>
      <dl>
        <dt>승인자</dt><dd>{receipt.actor || "기록 없음"}</dd>
        <dt>승인일시</dt><dd>{receipt.time || "기록 없음"}</dd>
        <dt>처리결과</dt><dd>{receipt.result}</dd>
        {receipt.next && <><dt>다음 결재자</dt><dd>{receipt.next}</dd></>}
      </dl>
      {actionSuccess?.label.includes(" · ") && <p className="text-sm font-semibold">{actionSuccess.label.split(" · ").slice(1).join(" · ")}</p>}
      {actionSuccess?.href && <a className="text-xs font-semibold underline" href={actionSuccess.href}>내 처리 이력 보기</a>}
    </div>
    <div className={styles.actions}>
      {onNextPending && <Button className={styles.approve} disabled={processing} onClick={onNextPending}>다음 결의서 보기 <ArrowRight aria-hidden /></Button>}
      <Button variant="outline" className="only:col-span-full" disabled={processing} onClick={onClose}>목록으로</Button>
    </div>
  </div>;
}

export type InboxBudgets = Promise<{
  snapshots: Record<string, ManagedExpenseResolution["budgetSnapshot"]>;
  error?: string;
}>;

type BudgetReviewProps = ReviewProps & { budgets?: InboxBudgets };

export function ExpenseApprovalReview(props: BudgetReviewProps) {
  return <Suspense fallback={
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/25">
      <div className="rounded-xl bg-white p-5 shadow-lg">
        <span role="status">공식 예산을 확인하는 중…</span>
        <button type="button" className="ml-4 rounded-lg border px-3 py-2" onClick={props.onClose}>닫기</button>
      </div>
    </div>
  }>
    <BudgetReview {...props} />
  </Suspense>;
}

function BudgetReview({ budgets, ...props }: BudgetReviewProps) {
  const result = budgets ? use(budgets) : undefined;
  const snapshot = result?.snapshots[props.resolution.id];
  return <ReviewContent {...props}
    resolution={snapshot ? { ...props.resolution, budgetSnapshot: snapshot } : props.resolution}
    budgetDataError={result?.error ?? props.budgetDataError}
  />;
}

function ReviewContent(props: ReviewProps) {
  const { resolution, processing, actionSuccess, onClose, onCorrect, createEvidenceDownloadUrl } = props;
  const router = useRouter();
  const voucher = useBankVoucherReview(resolution);
  const paidReview = !props.legacyReview && isPaidReview(resolution);
  const bankPost = resolution.expenseKind === "BANK_POST_APPROVAL";
  const [scope, setScope] = useState<PrintScope>();
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [editing, setCorrecting] = useState<ReturnType<typeof openReviewWindow>>();
  const [postage, setPostage] = useState<ReturnType<typeof postageReview>>();
  const [pendingPostage, setPendingPostage] = useState(false);
  const postageLock = useRef(false);
  const correcting = Boolean(editing || postage || pendingPostage);
  async function handlePostage() {
    if (postageLock.current || !onCorrect || !props.loadCorrectionOptions) return;
    postageLock.current = true;
    setPendingPostage(true);
    setFileError("");
    setAmendment("");
    try {
      if (!postage) {
        setPostage(postageReview(resolution, await props.loadCorrectionOptions(resolution.id)));
      } else {
        await onCorrect(postage.input);
        setPostage(undefined);
        setAmendment("우편발송비를 도서인쇄비로 저장했습니다. 회계검토 단계가 유지됩니다.");
      }
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "우편발송비 보완 내용을 확인해 주세요.");
    } finally {
      postageLock.current = false;
      setPendingPostage(false);
    }
  }
  const [amendment, setAmendment] = useState("");
  const [fileError, setFileError] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);
  const line = getDisplayApprovalLine(resolution).sort((a, b) => a.order - b.order);
  const needsReview = line.length !== resolution.approvalLine.length || Boolean(getLegacyPendingExpenseApprovalRoute(resolution));
  const receipt = props.approvedOrder !== undefined ? approvalReceipt(resolution, props.approvedOrder) : undefined;
  const canDecide = !receipt && props.canApprove && !needsReview && resolution.approvalStatus === "승인대기";
  const evidence = getEvidenceRows(resolution);
  const mobile = useSyncExternalStore(subscribeToWidth, () => window.matchMedia?.(narrowScreen).matches ?? false, () => false);

  useEffect(() => {
    if (!amendment) return;
    const timer = window.setTimeout(() => setAmendment(""), 3000);
    return () => window.clearTimeout(timer);
  }, [amendment]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || processing || correcting) return;
      if (scope) setScope(undefined);
      else if (menu.current?.open) menu.current.open = false;
      else if (full) setFull(false);
      else onClose();
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [correcting, full, onClose, processing, scope]);

  function preview(value: PrintScope) {
    if (menu.current) menu.current.open = false;
    setScope(value);
  }

  function openFullEdit() {
    if (!props.editHref || processing || props.needsReload) return;
    if (window.confirm(`${resolution.resolutionNo} 전체 수정 화면을 열까요?\n\n수정 내용을 저장하면 현재 결재 진행이 초기화되고 문서가 작성중으로 돌아갑니다. 저장 후 다시 승인 요청해야 합니다.`)) {
      router.push(props.editHref);
    }
  }

  async function openEvidence(path: string) {
    if (!createEvidenceDownloadUrl) return;
    setFileError("");
    const tab = window.open("about:blank", "_blank");
    if (!tab) return setFileError("팝업을 허용한 후 다시 시도해 주세요.");
    tab.opener = null;
    try {
      tab.location.replace(await createEvidenceDownloadUrl(path));
    } catch {
      tab.close();
      setFileError("증빙을 열지 못했습니다. 다시 시도해 주세요.");
    }
  }

  if (editing && onCorrect) return <ExpenseReviewWorkspace resolution={resolution} {...editing}
    loadOptions={props.loadCorrectionOptions} onSave={onCorrect}
    onClose={(id, message) => {
      setCorrecting(undefined);
      if (id !== resolution.id) onClose();
      else if (message) setAmendment(message);
    }} />;

  const decision = receipt ? <ApprovalReceipt receipt={receipt} onNextPending={props.onNextPending}
    onClose={onClose} processing={processing} actionSuccess={actionSuccess} /> :
    canDecide && <div role="group" aria-label="결재 처리" className={styles.decision}>
    {paidReview && <p className="text-sm font-semibold text-[#23466e]">사후결의 · 지출 적정성 검토</p>}
    {props.reviewReason && <p className="text-sm font-medium text-amber-800">{props.reviewReason} · 개별 확인 필요</p>}
    <DecisionStatus resolution={resolution} budgetDataError={props.budgetDataError} />
    {resolution.approvalLine.at(-1)?.status === "결재대기" && (
      !bankPost ? <p className="text-sm text-slate-600">지급 완료 후 전표를 검증합니다.</p>
        : !voucher.data ? <p role="status" className="text-sm text-slate-600">자동확정 조건 확인 중…</p>
        : voucher.data.state === "accounts" && !accountIssue(voucher.data) && voucher.data.vatStatus === "확인완료"
          ? <p className="text-sm font-semibold text-teal-800">승인 시 전표 자동확정 예정</p>
          : <p className="text-sm font-semibold text-amber-800">승인 후 회계 확인 필요 · {voucher.data.state === "accounts"
            ? accountIssue(voucher.data) || voucher.data.vatStatus || "증빙 검토" : "전표 연결 확인"}</p>
    )}
    {onCorrect && <Button type="button" variant="outline" className={styles.amend}
      disabled={processing || props.needsReload} title="현재 결재 단계를 유지하고 계정·예산과 지출 내용을 보완합니다"
      onClick={() => { setAmendment(""); setCorrecting(openReviewWindow()); }}>
      <Pencil aria-hidden />결의서 보완
    </Button>}
    <div className={styles.actions}>
      <Button className={styles.approve} disabled={processing || props.needsReload}
        onClick={event => { if (event.detail < 2) void props.onApprove(); }}>
        {processing ? <><LoaderCircle aria-hidden className="animate-spin" />처리 중</> : <><Check aria-hidden strokeWidth={2.5} />{paidReview ? "적정 확인" : "승인"}</>}
      </Button>
      <Button className={styles.reject}
        variant="outline" disabled={processing || props.needsReload} onClick={props.onReject}><Undo2 aria-hidden />{paidReview ? "보완 요청" : "반려"}</Button>
    </div>
    <label className="flex w-fit cursor-pointer items-center gap-2 py-1 text-sm font-medium text-slate-700">
      <input className="size-4" type="checkbox" checked={props.autoAdvance} disabled={processing} onChange={event => props.setAutoAdvance(event.target.checked)} />
      승인 후 다음 문서 열기
    </label>
  </div>;

  return <div className={styles.overlay} onClick={event => { if (!pendingPostage && event.target === event.currentTarget) onClose(); }}>
    <section inert={Boolean(scope)} className={styles.dialog} data-full={full}
      role="dialog" aria-modal="true" aria-labelledby="review-title" onClick={event => event.stopPropagation()}
      onPointerDown={event => { if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false; }}>
      <header className={styles.header}>
        <div className={styles.title}>
          <h2 id="review-title" className="text-lg font-black">지출결의서 상세</h2>
          <strong>{resolution.resolutionNo}</strong>
          <span className={styles.state} data-status={receipt ? "승인완료" : resolution.approvalStatus}>{receipt?.status ?? resolution.approvalStatus}</span>
          <strong className="text-xl tabular-nums">{formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</strong>
        </div>
        <div className={styles.tools}>
          {!correcting && <>
            <Button variant="outline" aria-pressed={full} onClick={() => setFull(!full)}>{full ? <Minimize2 /> : <Maximize2 />}{full ? "결재창 보기" : "전체보기"}</Button>
            <details ref={menu} className={styles.menu} onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}>
              <summary role="button"><Printer size={16} />인쇄하기<ChevronDown size={14} /></summary>
              <div role="menu">
                <button role="menuitem" aria-label="A4 출력 미리보기" onClick={() => preview("document")}>A4 출력 미리보기<span>지출결의서만</span></button>
                <button role="menuitem" onClick={() => preview("evidence")}>결의서 + 증빙</button>
                <button role="menuitem" onClick={() => preview("history")}>결의서 + 증빙 + 처리이력</button>
                <button role="menuitem" aria-label="보관용 PDF 생성" onClick={() => preview("pdf")}>보관용 PDF 생성<span>인쇄 창에서 PDF로 저장</span></button>
              </div>
            </details>
            {props.documentNavigation}
          </>}
          <Button variant="outline" size="icon" aria-label="상세 닫기" disabled={processing || pendingPostage} onClick={onClose}><X /></Button>
        </div>
      </header>
      {actionSuccess && !receipt && <div className="bg-emerald-50 px-4 py-2 text-sm text-emerald-900" role="status">
        <strong>{actionSuccess.label}</strong> <a className="underline" href={actionSuccess.href}>내 처리 이력 보기</a>
      </div>}
      {(props.actionError || fileError) && <p className="bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">{props.actionError || fileError}</p>}
      {amendment && !correcting && !receipt && <p role="status" className="bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">{amendment}</p>}
      {!correcting && needsPostageReview(resolution) && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          <p><strong>우편발송비 · 도서인쇄비</strong>　원본 예산은 아직 통신비입니다. 회계검토자가 보완을 저장하면 원본과 연결된 출금 {resolution.expenseItems.length}건이 함께 변경됩니다.</p>
          {canDecide && onCorrect && props.loadCorrectionOptions && <Button disabled={processing || props.needsReload}
            onClick={() => void handlePostage()}>도서인쇄비로 보완</Button>}
        </div>
      )}
      {postage ? <section className="min-h-0 flex-1 overflow-y-auto bg-slate-50 px-5 py-3">
        <h3 className="mb-2 text-lg font-bold">우편발송비 보완안 · 저장 전</h3>
        <p className="mb-3 text-sm">{postage.input.reason} · {resolution.expenseItems.length}건 · {formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</p>
        <ExpenseCorrectionChanges changes={postage.changes} />
        <div className="sticky bottom-0 flex items-center justify-end gap-3 bg-white p-3">
          <span className="text-sm">저장 후에도 회계검토 단계가 유지됩니다.</span>
          <Button variant="outline" disabled={pendingPostage} onClick={() => { setPostage(undefined); setFileError(""); }}>취소</Button>
          <Button disabled={pendingPostage || processing || props.needsReload} onClick={() => void handlePostage()}>{pendingPostage ? "저장 중" : "보완 저장"}</Button>
        </div>
      </section> : pendingPostage ? <p className="p-5" role="status">연결된 출금과 예산을 확인하고 있습니다.</p> :
        <ExpenseResolutionDetailWorkspace
          resolution={resolution} approvalLine={line} approvalLineNeedsReview={needsReview} budgetDataError={props.budgetDataError}
          canApprove={Boolean(canDecide)} canRequestApproval={false} onRequestApproval={() => undefined}
          isCorporateCardPayment={normalizeExpenseTiming(resolution) === "REIMBURSEMENT" && resolution.expenseBurdenType === "CORPORATE_CARD"}
          isApprovalActionPending={processing} initiallyShowHistory={false}
          evidenceRows={evidence} onOpenEvidence={createEvidenceDownloadUrl ? openEvidence : undefined}
          onConfirmVoucher={bankPost ? undefined : props.onConfirmVoucher} onCreateVoucher={bankPost ? undefined : props.onCreateVoucher}
          timelineItems={[...resolution.history].sort((a,b) => b.actionAt.localeCompare(a.actionAt))}
          transferReceiptAttached={resolution.paymentStatus === "지급완료" || resolution.transferReceiptStatus ? "첨부" : "미첨부"}
          review={{
            hasApprovalResult: Boolean(receipt),
            voucherBelow: resolution.approvalStatus === "승인완료" || (voucher.data?.state === "accounts" && !accountIssue(voucher.data)),
            voucher: voucher.enabled && <VoucherPanel data={voucher.data} retry={voucher.retry} retried={voucher.retried} resolution={resolution}
              disabled={!canDecide || processing || Boolean(props.needsReload)} onLinkDebit={props.onLinkDebit} />,
            voucherNumbers: voucher.data?.state === "vouchers" ? voucher.data.vouchers.map(v => v.number).join(", ") : undefined,
            decision: mobile ? null : decision,
            footer: <>
              {!bankPost && props.voucherHref && (resolution.voucherStatus === "전표확정" || resolution.voucherStatus === "전표초안") &&
                <a className={styles.secondaryAction} href={props.voucherHref} target="_blank" rel="noopener noreferrer">
                  {resolution.voucherStatus === "전표초안" ? "전표초안 보기" : "전표보기"} <ExternalLink aria-hidden size={15} />
                </a>}
              {props.editHref && (resolution.approvalStatus === "승인대기"
                ? <button type="button" className={styles.secondaryAction} disabled={processing || props.needsReload}
                    onClick={openFullEdit}>전체 수정 후 재요청 <ArrowUpRight aria-hidden size={16} /></button>
                : <a className={styles.secondaryAction} href={props.editHref}>
                    {resolution.approvalStatus === "작성중" ? "수정" : "전체 수정 후 재요청"} <ArrowUpRight aria-hidden size={16} />
                  </a>)}
            </>,
            original: <ExpenseResolutionPaperViewport className={styles.viewport} zoom={zoom}>
              <ExpenseResolutionPrintPreviewModal inline resolution={resolution} onClose={() => undefined} />
            </ExpenseResolutionPaperViewport>,
            zoom: <PaperZoomControls zoom={zoom} onChange={setZoom} />,
          }} />}
      {mobile && !correcting && !full && decision}
    </section>
    {scope && <ExpenseResolutionPrintPreviewModal resolution={resolution} onClose={() => setScope(undefined)}
      createEvidenceDownloadUrl={createEvidenceDownloadUrl} includeEvidence={scope !== "document"}
      pdfGuide={scope === "pdf"}
      appendix={scope === "history" ? <HistoryAppendix resolution={resolution} /> : undefined} />}
  </div>;
}
