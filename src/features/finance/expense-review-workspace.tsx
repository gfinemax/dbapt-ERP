"use client";

import { ChevronDown, ChevronLeft, ChevronRight, GripVertical, List, LockKeyhole, Paperclip, Search, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { loadReviewDocument, loadReviewQueue } from "@/app/approval/inbox/expense-review";
import { buildCorrectionPreview, correctionItems, isReviewReceipt, reviewItemName, reviewReceiptError, reviewReceiptTypes, type ExpenseCorrectionInput, type ExpenseCorrectionOptions } from "./expense-resolution-correction";
import { ExpenseCorrectionChanges } from "./expense-correction-changes";
import { ClassificationPicker, useCorrectionOptions } from "./expense-resolution-correction-form";
import { getExpenseSubjectPresentation, getResolutionAccountTitle, receiptCount } from "./expense-resolution-display";
import { paymentLabel } from "./expense-tax";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { reviewEntry, type ReviewEntry } from "./expense-review-queue";
import styles from "./expense-review-workspace.module.css";

type Props = {
  resolution: ManagedExpenseResolution;
  popup?: Window | null;
  restorePosition?: () => Promise<void>;
  loadOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  onSave: (input: ExpenseCorrectionInput) => Promise<ManagedExpenseResolution>;
  onClose: (id: string, message?: string) => void;
};

const Original = lazy(() => import("./expense-resolution-print-preview").then(m => ({ default: m.ExpenseResolutionPrintPreviewModal })));
const money = (amount: number) => amount.toLocaleString("ko-KR") + "원";
const normalize = (text: string) => text.replace(/\s/g, "").toLowerCase();

export function ReviewPaper({ children, className, zoom = 1 }: {
  children: React.ReactNode; className?: string; zoom?: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const element = viewport.current;
    const sheet = element?.firstElementChild;
    if (!element || !sheet || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth && sheet.clientWidth) setFit(element.clientWidth / sheet.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={viewport} className={className} aria-label="결의서 원본 보기" role="region" tabIndex={0}>
    <div className={styles.sheet} style={{ zoom: fit * zoom }}>{children}</div>
  </div>;
}

function useReviewDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);

  function center() {
    drag.current = null;
    if (dialog.current) dialog.current.style.translate = "";
  }

  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    window.addEventListener("resize", center);
    return () => {
      window.removeEventListener("resize", center);
      element.close?.();
    };
  }, []);

  function move(left: number, top: number) {
    const element = dialog.current!;
    const { width, height } = element.getBoundingClientRect();
    // The fixed dialog is centered by its auto margins. Translate relative to that origin.
    const x = Math.max(0, (document.documentElement.clientWidth - width) / 2);
    const y = Math.max(0, (document.documentElement.clientHeight - height) / 2);
    element.style.translate = Math.min(x, Math.max(-x, left - x)) + "px " + Math.min(y, Math.max(-y, top - y)) + "px";
  }

  const handle: React.HTMLAttributes<HTMLElement> = {
    onPointerDown(event) {
      if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest("nav") || window.innerWidth <= 760) return;
      const rect = dialog.current!.getBoundingClientRect();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
    },
    onPointerMove(event) {
      const start = drag.current;
      if (start?.pointer === event.pointerId) move(event.clientX - start.x, event.clientY - start.y);
    },
    onLostPointerCapture(event) {
      if (drag.current?.pointer === event.pointerId) drag.current = null;
    },
    onDoubleClick(event) {
      if (!(event.target as Element).closest("nav")) center();
    },
    onKeyDown(event) {
      if ((event.target as Element).closest("nav")) return;
      const { left, top } = dialog.current!.getBoundingClientRect();
      switch (event.key) {
        case "ArrowLeft": move(left - 24, top); break;
        case "ArrowRight": move(left + 24, top); break;
        case "ArrowUp": move(left, top - 24); break;
        case "ArrowDown": move(left, top + 24); break;
        case "Home": center(); break;
        default: return;
      }
      event.preventDefault();
    },
  };
  return { dialog, handle };
}

export function ExpenseReviewWorkspace({ resolution, popup: target, restorePosition, loadOptions, onSave, onClose }: Props) {
  const [popup] = useState(() => target && !target.closed ? target : null);
  const [placement, setPlacement] = useState<"ready" | "pending" | "done" | "error">("ready");
  const original = useRef<HTMLDialogElement>(null);
  const { dialog, handle } = useReviewDialog();
  const activeRow = useRef<HTMLButtonElement>(null);
  const listToggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState(resolution);
  const [queue, setQueue] = useState(() => [reviewEntry(resolution)]);
  const [query, setQuery] = useState("");
  const [onlyNeeded, setOnlyNeeded] = useState(queue[0].needsDetail);
  const [advance, setAdvance] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [savedVersion, setSavedVersion] = useState(0);
  const [error, setError] = useState("");
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const dirty = useRef(false);
  const locked = useRef(false);
  const entry = reviewEntry(current);
  const visible = queue.filter(row => (!onlyNeeded || row.needsDetail)
    && normalize(row.vendor + " " + row.number).includes(normalize(query)));
  const index = visible.findIndex(row => row.id === current.id);
  const next = index >= 0 ? visible[index + 1] : undefined;
  const previous = visible[index - 1];

  useEffect(() => {
    if (!popup) return;
    const parent = original.current!;
    const child = popup.document;
    // Include the styles loaded with the lazy editor as well as the ERP theme.
    const stylesheets = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'), node =>
      child.head.appendChild(child.importNode(node, true)));
    if (parent.showModal) parent.showModal();
    else parent.open = true;
    popup.focus();
    const closeChild = () => popup.close();
    window.addEventListener("pagehide", closeChild);
    return () => {
      window.removeEventListener("pagehide", closeChild);
      parent.close?.();
      stylesheets.forEach(node => node.remove());
      // React may replay effects without actually unmounting the dialog.
      queueMicrotask(() => { if (!parent.isConnected && !popup.closed) closeChild(); });
    };
  }, [popup]);

  useEffect(() => {
    if (!popup) return;
    popup.document.querySelector("title")?.replaceChildren("지출결의서 보완 · " + current.resolutionNo);
    const closed = () => onClose(current.id);
    popup.addEventListener("pagehide", closed);
    return () => popup.removeEventListener("pagehide", closed);
  }, [popup, current.id, current.resolutionNo, onClose]);

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (dirty.current || locked.current) { event.preventDefault(); event.returnValue = true; }
    }
    window.addEventListener("beforeunload", warn);
    popup?.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      popup?.removeEventListener("beforeunload", warn);
    };
  }, [popup]);

  useEffect(() => {
    if (listState !== "loading") return;
    let active = true;
    loadReviewQueue().then(rows => {
      if (!active) return;
      const selected = reviewEntry(current);
      setQueue(rows.some(row => row.id === selected.id)
        ? rows.map(row => row.id === selected.id ? selected : row) : [selected, ...rows]);
      setListState("ready");
    }, () => { if (active) setListState("error"); });
    return () => { active = false; };
  }, [listState, current]);

  useEffect(() => {
    if (listOpen) activeRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [index, listOpen, current.id]);

  useEffect(() => {
    if (!listOpen) return;
    search.current?.focus();
    const toggle = listToggle.current;
    return () => toggle?.focus();
  }, [listOpen]);

  function mayLeave() {
    return !locked.current && (!dirty.current || (popup ?? window).confirm("저장하지 않은 보완 내용이 있습니다. 변경 내용을 버릴까요?"));
  }

  function close() {
    if (mayLeave()) onClose(current.id);
  }

  function showSaved(saved: ManagedExpenseResolution) {
    setCurrent(saved);
    setSavedVersion(version => version + 1);
    if (!reviewEntry(saved).needsDetail) setOnlyNeeded(false);
  }

  async function select(row?: ReviewEntry) {
    if (!row) return;
    if (row.id === current.id) { setListOpen(false); return; }
    if (!mayLeave()) return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const loaded = await loadReviewDocument(row.id);
      if (loaded.id !== row.id) throw new Error();
      dirty.current = false;
      setCurrent(loaded);
      setListOpen(false);
      setNotice("");
    } catch {
      setListOpen(false);
      setError("선택한 결의서를 열지 못했습니다. 검토 권한과 연결 상태를 확인해 주세요.");
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  async function save(input: ExpenseCorrectionInput) {
    if (locked.current || input.id !== current.id) return;
    locked.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const saved = await onSave(input);
      dirty.current = false;
      const count = input.patch.banks?.length ?? (input.patch.bank ? 1 : 0);
      const message = count ? `계정·예산과 연결된 출금 ${count}건을 함께 저장했습니다. 회계검토 단계가 유지됩니다.`
        : input.patch.classification ? "계정·예산을 저장했습니다. 회계검토 단계가 유지됩니다."
        : "보완 내용을 저장했습니다. 계정·예산은 변경하지 않았습니다.";
      setQueue(rows => rows.map(row => row.id === saved.id ? reviewEntry(saved) : row));
      setNotice(`${current.resolutionNo} · ${message}`);
      if (!advance || !next) {
        if (saved.id === resolution.id) onClose(saved.id, message);
        else showSaved(saved);
        return;
      }
      try {
        const loaded = await loadReviewDocument(next.id);
        if (loaded.id !== next.id) throw new Error();
        setCurrent(loaded);
      } catch {
        showSaved(saved);
        setError("저장은 완료됐지만 다음 결의서를 열지 못했습니다. 목록에서 다시 선택해 주세요.");
      }
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  const editor = <dialog ref={dialog} className={styles.workspace} data-detached={!!popup} aria-labelledby="review-editor-title"
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (listOpen) setListOpen(false);
      else close();
    }}>
    <aside className={styles.sidebar} aria-label="검토 대기 목록" id="review-list" hidden={!listOpen}>
      <div className={styles.filters}>
        <h3>검토 대기 <span>{listState === "loading" ? "…" : visible.length}</span>
          <button type="button" className={styles.icon} onClick={() => setListOpen(false)} aria-label="검토 목록 닫기"><X /></button>
        </h3>
        <label className={styles.search}><Search size={17} />
          <input type="search" ref={search} aria-label="거래처 검색" placeholder="거래처 검색" value={query} disabled={pending} onChange={e => setQuery(e.target.value)} />
        </label>
        <div className={styles.tabs}>
          <button type="button" disabled={pending} aria-pressed={onlyNeeded} onClick={() => setOnlyNeeded(true)}>확인 필요</button>
          <button type="button" disabled={pending} aria-pressed={!onlyNeeded} onClick={() => setOnlyNeeded(false)}>전체</button>
        </div>
      </div>
      <div className={styles.list}>
        {listState === "error" && <button type="button" onClick={() => setListState("loading")}>목록 다시 불러오기</button>}
        {visible.map(row => <button key={row.id} type="button" disabled={pending}
          aria-current={row.id === current.id ? "true" : undefined} ref={row.id === current.id ? activeRow : undefined}
          title={row.number} onClick={() => void select(row)}>
          <strong>{row.vendor}</strong><b>{money(row.amount)}</b>
          <small>{row.date} · {row.number}</small>
        </button>)}
        {!visible.length && listState === "ready" && <p role="status">조건에 맞는 결의서가 없습니다.</p>}
      </div>
    </aside>
    <div className={styles.main} inert={listOpen}>
      <header className={styles.heading} {...(popup ? {} : handle)}>
        <h2 id="review-editor-title" tabIndex={popup ? undefined : 0} title={popup ? undefined : "끌거나 방향키로 이동 · 두 번 클릭하거나 Home 키로 가운데 정렬"}>
          {!popup && <GripVertical aria-hidden size={18} />}지출결의서 보완
        </h2><span>{entry.number}</span><b>{current.approvalStatus}</b>
        <strong>{money(entry.amount)}</strong>
        <nav aria-label="검토 문서 이동">
          {visible.length > 1 && <>
            <button className={styles.icon} aria-label="이전 검토 문서" type="button" disabled={!previous || pending} onClick={() => void select(previous)}><ChevronLeft /></button>
            <span aria-live="polite">{index < 0 ? "–" : index + 1} / {visible.length}</span>
            <button className={styles.icon} aria-label="다음 검토 문서" type="button" disabled={!next || pending} onClick={() => void select(next)}><ChevronRight /></button>
          </>}
          {(queue.length > 1 || listState === "error") && <button type="button" ref={listToggle} className={styles.icon} disabled={pending}
            aria-label="검토 목록 열기" title="검토 목록 열기" aria-controls="review-list" onClick={() => setListOpen(true)}><List /></button>}
          <button className={styles.icon} type="button" aria-label="보완 닫기" disabled={pending} onClick={close}><X /></button>
        </nav>
      </header>
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <ReviewEditor key={current.id + ":" + savedVersion} resolution={current} loadOptions={loadOptions}
        pending={pending} onCancel={close} onSave={save} onDirty={() => { dirty.current = true; }}
        advance={advance} setAdvance={next ? setAdvance : undefined} />
    </div>
  </dialog>;
  if (!popup) return editor;
  return <>
    <dialog ref={original} className={styles.original} aria-label="결의서 원본" onCancel={event => {
      event.preventDefault();
      popup.focus();
    }}>
      <header>
        <strong>결의서 원본 · {entry.number}</strong>
        {restorePosition && placement !== "done" && <button type="button" disabled={placement === "pending"}
          title="다른 모니터에 창을 배치하려면 브라우저의 창 관리 권한이 필요합니다."
          onClick={async () => {
            setPlacement("pending");
            try { await restorePosition(); setPlacement("done"); }
            catch { setPlacement("error"); }
          }}>이전 위치로 이동</button>}
        <button type="button" onClick={() => popup.focus()}>보완 창 보기</button>
      </header>
      {placement === "error" && <p role="status" className={styles.error}>브라우저에서 창 관리 권한을 허용하거나 보완 창을 직접 옮겨 주세요.</p>}
      <ReviewPaper key={current.id} className={styles.paper}>
        <Suspense fallback={<p role="status">원본을 불러오는 중…</p>}>
          <Original inline resolution={current} onClose={() => undefined} />
        </Suspense>
      </ReviewPaper>
    </dialog>
    {createPortal(editor, popup.document.body)}
  </>;
}

type EditorProps = Pick<Props, "resolution" | "loadOptions"> & {
  onSave: (input: ExpenseCorrectionInput) => Promise<void>;
  onDirty: () => void;
  onCancel: () => void;
  pending: boolean;
  advance: boolean;
  setAdvance?: (value: boolean) => void;
};

function ReviewEditor({ resolution, loadOptions, onSave, onDirty, onCancel, pending, advance, setAdvance }: EditorProps) {
  const state = useCorrectionOptions(resolution.id, loadOptions, true);
  const { options, selected } = state;
  const { title, needsDetail } = getExpenseSubjectPresentation(resolution);
  const items = correctionItems(resolution);
  const batch = resolution.resolutionType === "BATCH";
  const [names, setNames] = useState<Record<string, string>>({});
  const [manualReason, setReason] = useState<string>();
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Extract<ReturnType<typeof buildCorrectionPreview>, { input: ExpenseCorrectionInput }>>();
  const subject = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [receipt, setReceipt] = useState<File>();
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const reviewReceipts = (resolution.evidenceFiles ?? []).filter(isReviewReceipt);
  const reason = manualReason ?? (removedIds.length ? (receipt ? "영수증 교체" : "영수증 삭제") : receipt ? "영수증 첨부" : "");
  const changes = useRef<HTMLDivElement>(null);
  const entry = reviewEntry(resolution);
  const account = getResolutionAccountTitle(resolution.budgetItem === "복리후생비" && resolution.expenseDetailId
    ? resolution : { ...resolution, operationExpenseDetail: "" });
  const budget = resolution.budgetItem || resolution.accountAllocations?.[0]?.budgetItem || "미지정";
  const withdrawal = resolution.bankTransactionId || resolution.bankTransactions?.length || resolution.expenseKind === "BANK_POST_APPROVAL";
  const receipts = receiptCount(resolution.evidenceFiles);
  const others = (resolution.evidenceFiles?.length ?? 0) - receipts;

  useEffect(() => {
    if (preview) changes.current?.focus();
    else subject.current?.focus({ preventScroll: true });
  }, [preview]);
  useEffect(() => { if (state.choice) onDirty(); }, [state.choice, onDirty]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = buildCorrectionPreview(resolution, true, options, new FormData(event.currentTarget), receipt);
    if ("error" in result) { setError(result.error ?? ""); return; }
    setError("");
    setPreview(result);
  }

  async function confirm() {
    if (!preview || pending) return;
    setError("");
    try { await onSave(preview.input); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "보완 내용을 저장하지 못했습니다."); }
  }

  const itemFields = items.map(item => <div key={item.id} className={styles.item}>
    <div className={styles.line}>
      <label htmlFor={"name-" + item.id}>{items.length > 1 && item.number + "행 "}품목명</label>
      <input id={"name-" + item.id} aria-label={item.number + "행 품목명"} name={"name:" + item.id} maxLength={4000}
        value={names[item.id] ?? reviewItemName(resolution, item, options, selected)}
        onChange={event => setNames({ ...names, [item.id]: event.target.value })} />
    </div>
    {batch && <div className={styles.line}>
      <label htmlFor={"item-" + item.id}>{item.number}행 업무목적</label>
      <textarea id={"item-" + item.id} name={"item:" + item.id} defaultValue={item.purpose} maxLength={4000} rows={2} />
    </div>}
  </div>);

  return <>
    <form id="expense-review-form" className={styles.fields} hidden={!!preview} onSubmit={review} onChange={onDirty}>
      <fieldset disabled={pending}>
        <section className={styles.source} aria-labelledby="review-source">
          <h3 id="review-source"><LockKeyhole aria-hidden size={20} />{withdrawal ? "출금 원본" : "지출 원본"}</h3>
          <strong>{money(entry.amount)}</strong>
          <dl>
            <dt>지출일</dt><dd>{entry.date || "미지정"}</dd>
            <dt>거래처</dt><dd>{entry.vendor}</dd>
            <dt>결제수단</dt><dd>{paymentLabel(resolution)}</dd>
          </dl>
          <div className={styles.classification}>
            <h4>현재 분류</h4>
            <dl>
              <dt>계정과목</dt><dd>{account}</dd>
              <dt>예산</dt><dd>{budget}
                <ClassificationPicker state={state}><b>분류 변경</b></ClassificationPicker>
              </dd>
            </dl>
            {state.loading && <p role="status">계정 불러오는 중…</p>}
            {state.optionsError && <p role="alert">{state.optionsError} <button type="button" onClick={state.retry}>다시 조회</button></p>}
            {options && !options.options.length && <p role="status">{options.blockedReason ?? "선택할 수 있는 확정 계정·예산 연결이 없습니다."}</p>}
            {selected && <p role="status"><strong>변경 예정</strong><br />{selected.accountName} · {selected.budgetName} · {selected.detailName}</p>}
            {options?.banks && <div className="grid gap-2 rounded-lg bg-blue-50 p-3 text-slate-800">
              <strong>연결된 출금 {options.banks.length}건 · 합계 {resolution.totalPaymentAmount.toLocaleString("ko-KR")}원</strong>
              <p>{selected ? "선택한 계정을 모든 출금에 함께 적용합니다. 최종 승인 시 전표 차변에 반영됩니다." : "계정과목을 선택하면 아래 출금 전체에 적용됩니다."}</p>
              <ol className="max-h-52 overflow-y-auto">
                {options.banks.map((bank, index) => (
                  <li className="flex flex-wrap justify-between gap-x-3 border-t py-1 tabular-nums" key={bank.id}>
                    <span>{index + 1}. {bank.transactionDate} · {bank.amount.toLocaleString("ko-KR")}원</span>
                    <span>{bank.name}{selected && <strong> → {selected.accountName}</strong>}</span>
                  </li>
                ))}
              </ol>
            </div>}
            {selected && options?.bank && <p className="rounded-lg bg-blue-50 p-3 text-slate-800">
              연결된 출금 1건만 반영 · {options.bank.amount.toLocaleString("ko-KR")}원<br />
              통장 계정 {options.bank.name} → {selected.accountName} · 최종 승인 시 전표 차변에 반영
            </p>}
          </div>
          <div className={styles.evidence}>
            <h4>증빙</h4>
            <div>
              {receipts > 0 && <span>영수증 {receipts}건 첨부{removedIds.length > 0 && ` · ${removedIds.length}건 삭제 예정`}</span>}
              {others > 0 && <span>기타 증빙 {others}건 첨부</span>}
            </div>
            {reviewReceipts.map(file => {
              const removing = removedIds.includes(file.id);
              return <div className={styles.savedReceipt} key={file.id} data-removing={removing}>
                {removing && <input type="hidden" name="removeReceiptId" value={file.id} />}
                <span title={file.fileName}>{file.fileName}</span>
                <button type="button" aria-label={file.fileName + (removing ? " 삭제 취소" : " 삭제")}
                  onClick={() => {
                    setRemovedIds(ids => removing ? ids.filter(id => id !== file.id) : [...ids, file.id]);
                    setError("");
                    onDirty();
                  }}>{removing ? "삭제 취소" : "삭제"}</button>
              </div>;
            })}
            <div className={styles.upload}>
              <input hidden type="file" ref={fileInput} aria-label="영수증 파일" accept={reviewReceiptTypes.join(",")}
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  const problem = reviewReceiptError(file);
                  setError(problem ?? "");
                  if (!problem) setReceipt(file);
                }} />
              <button type="button" className={styles.receiptLink} onClick={() => fileInput.current?.click()}>
                <Paperclip size={17} aria-hidden />{receipt ? "다른 파일 선택" : receipts ? "영수증 추가" : "영수증 미첨부"}
              </button>
              {receipt ? <>
                <span role="status">첨부 예정 · {receipt.name}</span>
                <button type="button" className={styles.receiptLink} onClick={() => {
                  setReceipt(undefined);
                  setError("");
                }}>선택 취소</button>
              </> : <small className={styles.fileHint}>파일 선택 · PDF, JPG, PNG, WEBP (4MB 이하)</small>}
            </div>
          </div>
        </section>
        <section className={styles.inputs} aria-labelledby="review-fields">
          <h3 id="review-fields">보완 내용</h3>
          <div className={styles.line}>
            <div><label htmlFor="review-subject">건명</label>{needsDetail &&
              <span className={styles.flag} title="저장된 건명은 자동 생성되었습니다. 실제 지출 내용을 확인해 건명을 수정해 주세요.">
                확인 필요
              </span>}</div>
            <input id="review-subject" name="subject" ref={subject} maxLength={60} defaultValue={needsDetail ? title : resolution.subject ?? ""} />
          </div>
          {items.length > 1 ? <details className={styles.more}><summary>지출 항목 보완 · {items.length}건<ChevronDown /></summary>{itemFields}</details> : itemFields}
          <div className={styles.line}>
            <label htmlFor="review-purpose">업무목적</label>
            <textarea id="review-purpose" name="reason" defaultValue={resolution.reason ?? ""} maxLength={4000} rows={3} />
          </div>
          {!receipts && <div className={styles.line} hidden={!!receipt}>
            <label htmlFor="review-missing-reason">영수증 미첨부 사유</label>
            <textarea id="review-missing-reason" disabled={!!receipt} name="missingEvidenceReason" rows={2} maxLength={4000}
              defaultValue={resolution.missingEvidenceReason ?? ""} placeholder="미첨부 사유 또는 대체 증빙을 입력해 주세요" />
          </div>}
          <details className={styles.more}>
            <summary>내부메모 <span>(선택)</span><ChevronDown /></summary>
            <textarea name="memo" aria-label="내부메모" defaultValue={resolution.memo ?? ""} maxLength={4000} rows={2} />
          </details>
          <div className={styles.line}>
            <label className={styles.required} htmlFor="review-reason">보완 사유</label>
            <div>
              <textarea id="review-reason" name="correctionReason" value={reason} maxLength={500} required minLength={2}
                placeholder="변경 이유를 입력해 주세요" rows={2} onChange={event => setReason(event.target.value)} />
              <div className={styles.quick}>빠른 입력
                {["거래 내용 확인 후 수정", "계정과목 재분류", "예산 항목 변경"].map(text =>
                  <button type="button" key={text} onClick={() => {
                    if (!reason.includes(text)) setReason([reason.trim(), text].filter(Boolean).join(" · ").slice(0, 500));
                    onDirty();
                  }}>{text}</button>)}
              </div>
            </div>
          </div>
        </section>
      </fieldset>
    </form>
    {preview && <div className={styles.changes} ref={changes} tabIndex={-1}>
      <h3>변경 내용 확인</h3>
      <ExpenseCorrectionChanges changes={preview.changes} />
      {preview.input.patch.removeReceiptIds && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        보완 저장 시 선택한 영수증이 이 결의서에서 삭제됩니다. 원본 파일과 변경 이력은 보관됩니다.
        {!receipt && removedIds.length === reviewReceipts.length && " 영수증을 추가하기 전의 증빙 정보가 복원됩니다."}
      </p>}
      {preview.input.patch.itemNames && !preview.input.patch.classification &&
        <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">품목명을 바꿔도 계정·예산은 유지됩니다. 계정 변경은 ‘다시 수정’에서 선택하세요.</p>}
      <p className="whitespace-pre-wrap"><strong>보완 사유</strong> {preview.input.reason}</p>
    </div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <footer className={styles.footer}>
      {setAdvance && <label><input type="checkbox" checked={advance} disabled={pending} onChange={event => setAdvance(event.target.checked)} />저장 후 다음 건 열기</label>}
      {preview ? <>
        <button type="button" disabled={pending} onClick={() => { setPreview(undefined); setError(""); }}>다시 수정</button>
        <button type="button" disabled={pending} onClick={() => void confirm()}>{pending ? "저장 중…" : "보완 저장"}</button>
      </> : <>
        <button type="button" disabled={pending} onClick={onCancel}>취소</button>
        <button type="submit" form="expense-review-form" disabled={pending}>변경 내용 확인</button>
      </>}
    </footer>
  </>;
}
