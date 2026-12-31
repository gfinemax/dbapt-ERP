"use client";

import { ArrowDown, ChevronDown, FileSpreadsheet, History, Upload } from "lucide-react";
import Link from "next/link";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";
import type { RegisteredBankAccount } from "@/features/basic-info/business-partner-data";
import { formatKrw } from "./finance-data";
import {
  bankUploadAccountLabel,
  buildBankTransactionUploadPreview,
  type BankUploadResult,
  type BankRegistrationPreview,
  type BankRegistrationInput,
  type BankTransactionUploadInput,
} from "./bank-transaction-upload-input";
import { BankTransactionUploadReceipt } from "./bank-transaction-upload-receipt";
import { bankUploadTime, BankTransactionUploadReview } from "./bank-transaction-upload-review";
import type { BankTransactionReplacementPreview, BankTransactionReplacementResult } from "./bank-transaction-replacement";
import type { BankSheetEnrichmentPreview, BankSheetEnrichmentResult, BankSheetSourceRow } from "./bank-transaction-sheet-enrichment";
import { BankTransactionSheetEnrichmentPanel } from "./bank-transaction-sheet-enrichment-panel";
import type { ApplyBankSheetEnrichmentInput } from "./bank-transaction-sheet-enrichment-repository";
import type { BankTransactionSheetImportHistoryEntry } from "./bank-transaction-sheet-import-history";

type BankTransactionUploadPageProps = {
  accessError?: string;
  bankAccountLoadError?: string;
  applyBankTransactionSheetEnrichment?: (input: ApplyBankSheetEnrichmentInput) => Promise<BankSheetEnrichmentResult>;
  applyBankTransactionReplacement?: (input: BankTransactionUploadInput & {
    expectedOldCount: number;
    reason: string;
  }) => Promise<BankTransactionReplacementResult>;
  createBankTransactions?: (input: BankTransactionUploadInput) => Promise<BankUploadResult>;
  previewRegistration?: (rows: BankRegistrationInput[]) => Promise<BankRegistrationPreview[]>;
  initialAccountSubjects?: RegisteredAccountSubject[];
  initialBankAccounts?: RegisteredBankAccount[];
  historyUnavailable?: boolean;
  initialSheetImportHistory?: BankTransactionSheetImportHistoryEntry[];
  loadBankTransactionReplacementPreview?: (bankAccountId: string) => Promise<BankTransactionReplacementPreview>;
  logoutAction?: () => Promise<void>;
  previewBankTransactionSheetEnrichment?: (input: { bankAccountId: string; sourceRows: BankSheetSourceRow[] }) => Promise<BankSheetEnrichmentPreview>;
  userLabel?: string;
};

const noSubjects: RegisteredAccountSubject[] = [];
const noAccounts: RegisteredBankAccount[] = [];

export function BankTransactionUploadPage({
  accessError,
  bankAccountLoadError,
  applyBankTransactionSheetEnrichment,
  applyBankTransactionReplacement,
  createBankTransactions,
  previewRegistration,
  initialAccountSubjects = noSubjects,
  initialBankAccounts = noAccounts,
  initialSheetImportHistory = [],
  historyUnavailable,
  loadBankTransactionReplacementPreview,
  logoutAction,
  previewBankTransactionSheetEnrichment,
  userLabel = "로그인 필요",
}: BankTransactionUploadPageProps = {}) {
  const bankAccounts = initialBankAccounts;
  const accountSubjects = initialAccountSubjects;
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [accountMappings, setAccountMappings] = useState<Record<string, string>>({});
  const [tableText, setTableText] = useState("");
  const [fileName, setFileName] = useState("");
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const fileVersion = useRef(0);
  const tableInput = useRef<HTMLTextAreaElement>(null);
  const accountInput = useRef<HTMLSelectElement>(null);
  const accountMappingPanel = useRef<HTMLDetailsElement>(null);
  const mappingInputs = useRef(new Map<string, HTMLSelectElement>());
  const [editorOpen, setEditorOpen] = useState(true);
  const [focusTarget, setFocusTarget] = useState<{ kind: "source" | "account" | "preview" | "receipt"; line?: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [receipt, setReceipt] = useState<BankUploadResult | null>(null);
  const [uploadMode, setUploadMode] = useState<"append" | "replace">("append");
  const [replacementPreview, setReplacementPreview] = useState<BankTransactionReplacementPreview | null>(null);
  const [replacementPreviewError, setReplacementPreviewError] = useState<string | null>(null);
  const [replacementPreviewLoading, setReplacementPreviewLoading] = useState(false);
  const [replacementReason, setReplacementReason] = useState("");
  const selectedAccount = useMemo(
    () => bankAccounts.find((account) => account.id === selectedAccountId),
    [bankAccounts, selectedAccountId],
  );
  const isPreviewPending = previewText === null && Boolean(tableText.trim());
  useEffect(() => {
    if (!isPreviewPending) return;
    const timer = window.setTimeout(() => setPreviewText(tableText), 250);
    return () => window.clearTimeout(timer);
  }, [isPreviewPending, tableText]);

  const preview = useMemo(() => previewText === null ? null : buildBankTransactionUploadPreview({
    tableText: previewText, bankAccountId: selectedAccountId, accountMappings,
  }, bankAccounts, accountSubjects, uploadMode), [previewText, selectedAccountId, accountMappings, bankAccounts, accountSubjects, uploadMode]);
  const [registration, setRegistration] = useState<{ source: typeof preview; choices?: Map<number, BankRegistrationPreview["choice"]> }>();
  useEffect(() => {
    if (!previewRegistration || !preview?.rows.length || preview.issues.length) return;
    let current = true;
    const source = preview;
    const classify = previewRegistration;
    async function load() {
      const choices = new Map<number, BankRegistrationPreview["choice"]>();
      try {
        for (let i = 0; i < source.rows.length; i += 500) {
          const rows = source.rows.slice(i, i + 500).flatMap(r => r.transactionKind ? [{
            line: r.sourceLine, description: r.description, date: r.transactedAt, direction: r.transactionKind,
            title: r.uploadedAccountTitle, category: r.uploadedMajorCategory, recommendation: r.recommendedAccountSubjectName,
          }] : []);
          const result = await classify(rows);
          if (!current) return;
          for (const row of result) choices.set(row.line, row.choice);
        }
        setRegistration({ source, choices });
      } catch { if (current) setRegistration({ source }); }
    }
    void load();
    return () => { current = false; };
  }, [previewRegistration, preview]);
  const canSave = Boolean(preview?.rows.length && !preview.issues.length && !isReadingFile && !isSaving
    && (uploadMode === "append" || (replacementPreview?.ready && replacementReason.trim().length >= 10 && replacementReason.trim().length <= 500)));
  const context = useMemo(() => {
    if (!preview?.rows.length) return null;
    const dates = preview.rows.map((row) => bankUploadTime(row.transactedAt).slice(0, 10)).sort();
    const first = dates[0];
    const last = dates[dates.length - 1];
    const labels = [...preview.accountTotals].filter(([key]) => key.startsWith("erp:")).map(([, totals]) => totals.label);
    return {
      period: first === last ? first : `${first} ~ ${last}`,
      accounts: labels.length > 1 ? `${labels.length}개 계좌 연결` : labels[0],
    };
  }, [preview]);

  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.kind === "source") {
      const input = tableInput.current;
      if (input) {
        input.focus({ preventScroll: true });
        input.scrollIntoView?.({ block: "center" });
        if (focusTarget.line) selectBankUploadSourceLine(input, focusTarget.line);
      }
    } else if (focusTarget.kind === "account") {
      accountInput.current?.focus();
    } else {
      const section = document.getElementById(focusTarget.kind === "preview" ? "bank-upload-preview" : "bank-upload-result");
      section?.querySelector("h2")?.focus({ preventScroll: true });
      section?.scrollIntoView?.({ block: "start" });
    }
  }, [focusTarget]);

  useEffect(() => {
    if (uploadMode !== "replace" || !selectedAccount || !loadBankTransactionReplacementPreview) {
      return;
    }
    let active = true;
    loadBankTransactionReplacementPreview(selectedAccount.id)
      .then((preview) => {
        if (active) setReplacementPreview(preview);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setReplacementPreview(null);
        setReplacementPreviewError(error instanceof Error ? error.message : "교체 대상 원장을 확인하지 못했어.");
      })
      .finally(() => {
        if (active) setReplacementPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadBankTransactionReplacementPreview, selectedAccount, uploadMode]);

  if (accessError) {
    return (
      <ErpShell activeDetailLabel="은행 거래 업로드" activeLabel="회계·자금" activeWorkspaceLabel="연동·설정" logoutAction={logoutAction} userLabel={userLabel}>
        <section className="mx-auto max-w-[1480px] rounded-2xl border border-[var(--color-butter-soft)] bg-[var(--color-butter-soft)] p-6" role="alert">
          <h1 className="text-2xl font-bold">은행거래 관리 로그인이 필요해</h1>
          <p className="mt-2 text-sm text-[var(--color-stone)]">{accessError}</p>
          <Link className="mt-4 inline-block rounded-full bg-[var(--color-pressed-charcoal)] px-4 py-2 text-sm font-semibold text-white" href="/finance">정산 업무 로그인</Link>
        </section>
      </ErpShell>
    );
  }

  function clearSaveResult() {
    setSaveError(null);
    setSaveMessage(null);
    setReceipt(null);
  }

  function changeTableText(text: string, replaceFile = false) {
    fileVersion.current += 1;
    setIsReadingFile(false);
    setTableText(text);
    if (replaceFile) {
      setFileName("");
      setAccountMappings({});
    }
    setPreviewText(null);
    setFileError(null);
    clearSaveResult();
  }

  function editSource(line?: number) {
    setEditorOpen(true);
    setFocusTarget({ kind: "source", line });
  }

  function editAccount(key: string) {
    const field = uploadMode === "append" ? mappingInputs.current.get(key) : undefined;
    if (field && !field.disabled && accountMappingPanel.current) {
      accountMappingPanel.current.open = true;
      field.focus();
      return;
    }
    setEditorOpen(true);
    setFocusTarget({ kind: "account" });
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    event.target.value = "";
    changeTableText("", true);
    setFileName(file.name);
    const version = fileVersion.current;
    setIsReadingFile(true);
    try {
      const { readBankTransactionUploadFile } = await import("./bank-transaction-file");
      const text = await readBankTransactionUploadFile(file);
      if (version !== fileVersion.current) return;
      if (!text.trim()) {
        setEditorOpen(true);
        setFileError("선택한 파일에서 읽을 수 있는 거래내역을 찾지 못했습니다. 거래내역이 포함된 파일을 다시 선택해 주세요.");
        return;
      }
      setTableText(text);
      setPreviewText(text);
      setEditorOpen(false);
      setFocusTarget({ kind: "preview" });
    } catch (error) {
      if (version === fileVersion.current) {
        setEditorOpen(true);
        setFileError(error instanceof Error ? error.message : "파일을 읽지 못했습니다.");
      }
    } finally {
      if (version === fileVersion.current) setIsReadingFile(false);
    }
  }

  async function handleSave() {
    if (!canSave || !preview || previewText === null) return;

    const input: BankTransactionUploadInput = {
      tableText: previewText,
      bankAccountId: selectedAccountId,
      accountMappings: Object.fromEntries(preview.sourceAccounts.flatMap(({ key, bankAccount }) =>
        key && bankAccount ? [[key, bankAccount.id]] : [])),
    };

    setIsSaving(true);
    setSaveError(null);

    try {
      if (uploadMode === "replace") {
        if (!applyBankTransactionReplacement || !replacementPreview?.ready) {
          throw new Error("교체 대상과 후속 업무 연결을 먼저 확인해줘.");
        }
        const result = await applyBankTransactionReplacement({
          ...input,
          expectedOldCount: replacementPreview.target_count,
          reason: replacementReason,
        });
        setSaveMessage(`기존 오류 원장 ${result.replaced_count}건을 사용 제외하고 새 원장 ${result.replacement_count}건을 등록했어. 교체 배치 ${result.batch_id}`);
        setReplacementPreview(null);
        return;
      }
      if (createBankTransactions) {
        const saved = await createBankTransactions(input);
        setReceipt(saved);
        setEditorOpen(false);
        setFocusTarget({ kind: "receipt" });
        return;
      }

      setSaveMessage(`${preview.rows.length}건을 확인했습니다. 전표 생성은 다음 단계에서 별도로 처리합니다.`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "거래내역 저장 처리에 실패했습니다. 계좌와 Supabase 연결 상태를 확인해 주세요.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <ErpShell activeDetailLabel="은행 거래 업로드" activeLabel="회계·자금" activeWorkspaceLabel="연동·설정" logoutAction={logoutAction} userLabel={userLabel}>
      <div className="mx-auto flex min-w-0 max-w-[1480px] flex-col gap-5">
        <header className="px-1 pb-1">
          <p className="text-xs font-semibold text-[var(--color-stone)]">회계·자금 / 연동·설정</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-[2rem]">은행 거래 업로드</h1>
          <p className="mt-1.5 text-sm leading-6 text-[var(--color-stone)]">파일을 선택하거나 표를 붙여넣으면 미리보기가 자동으로 생성됩니다. 계좌와 입출금 합계를 확인한 후 저장해 주세요.</p>
        </header>

        <section aria-labelledby="bank-upload-input-title" className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
              <h2 id="bank-upload-input-title" className="flex min-w-0 items-center gap-2 font-bold">
                <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-[var(--color-deep-cobalt)]" />
                <span className="break-all">{fileName || (preview ? "붙여넣은 거래내역" : "거래내역 입력")}</span>
              </h2>
              {context?.period ? <span className="tabular-nums text-[var(--color-stone)]">기간 {context.period}</span> : null}
              {context?.accounts ? <span className="text-[var(--color-stone)]">{context.accounts}</span> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {preview ? (
                <Button className="h-9 rounded-full px-3" onClick={() => setFocusTarget({ kind: receipt ? "receipt" : "preview" })} type="button" variant="outline">
                  {receipt ? "저장 결과로 이동" : "미리보기로 이동"}<ArrowDown aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
              {preview ? <Button aria-controls="bank-upload-editor" aria-expanded={editorOpen} className="h-9 rounded-full px-3" disabled={isSaving} onClick={() => editorOpen ? setEditorOpen(false) : editSource()} type="button" variant="ghost">{editorOpen ? "원본 편집 닫기" : "원본 편집"}</Button> : null}
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold hover:bg-[var(--color-morning-tint)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-deep-cobalt)] has-disabled:cursor-default has-disabled:opacity-50">
                <Upload aria-hidden="true" className="size-4" />
                {isReadingFile ? "파일 읽는 중…" : preview ? "파일 변경" : "CSV/TSV/엑셀 파일 선택"}
                <input accept=".csv,.tsv,.txt,.xlsx" className="sr-only" disabled={isSaving} onChange={handleFileChange} type="file" />
              </label>
            </div>
          </div>
          {fileError ? <p className="mx-4 mb-3 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold" role="alert">{fileError}</p> : null}
          {isReadingFile ? <p className="px-4 pb-3 text-sm text-[var(--color-stone)]" role="status">파일을 읽고 있습니다. 완료되면 미리보기가 열립니다.</p> : null}
          <div className="border-t border-[var(--color-soft-border)]" hidden={!editorOpen} id="bank-upload-editor">
            <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-6">
              <div className="min-w-0">
                <label className="grid gap-2 text-sm font-semibold" htmlFor="bank-upload-table">
                  거래내역 표 붙여넣기
                  <textarea
                    aria-describedby="bank-upload-format"
                    className="min-h-32 w-full min-w-0 resize-y scroll-mt-36 overflow-x-auto rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2.5 font-mono text-sm font-normal leading-6 text-[var(--color-midnight-ink)]"
                    disabled={isSaving}
                    id="bank-upload-table"
                    onChange={(event) => changeTableText(event.target.value)}
                    ref={tableInput}
                    value={tableText}
                    wrap="off"
                  />
                </label>
                <p className="mt-2 text-xs leading-5 text-[var(--color-stone)]" id="bank-upload-format">첫 줄에 거래일자 또는 거래일시, 적요, 입금·출금 헤더를 넣어 주세요. 계좌번호나 계좌구분 열이 있으면 계좌별로 연결할 수 있습니다.</p>
              </div>

              <div className="min-w-0 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4">
                <label className="grid min-w-0 gap-2 text-sm font-semibold" htmlFor="bank-upload-account">
                  업로드 대상 계좌
                  <select
                    aria-describedby="bank-upload-account-help"
                    className="h-10 w-full min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
                    disabled={isSaving}
                    id="bank-upload-account"
                    ref={accountInput}
                    onChange={(event) => {
                      setSelectedAccountId(event.target.value);
                      clearSaveResult();
                      if (uploadMode === "replace") {
                        setReplacementPreview(null);
                        setReplacementPreviewError(null);
                        setReplacementPreviewLoading(Boolean(event.target.value));
                      }
                    }}
                    value={selectedAccountId}
                  >
                    <option value="">계좌 선택</option>
                    {bankAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {bankUploadAccountLabel(account)}
                      </option>
                    ))}
                  </select>
                </label>
                {applyBankTransactionReplacement ? <label className="mt-3 grid min-w-0 gap-2 text-sm font-semibold" htmlFor="bank-upload-mode">
                  업로드 방식
                  <select
                    className="h-10 w-full min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
                    disabled={isSaving}
                    id="bank-upload-mode"
                    onChange={(event) => {
                      const nextMode = event.target.value === "replace" ? "replace" : "append";
                      setUploadMode(nextMode);
                      clearSaveResult();
                      setReplacementPreview(null);
                      setReplacementPreviewError(null);
                      setReplacementPreviewLoading(nextMode === "replace" && Boolean(selectedAccount));
                    }}
                    value={uploadMode}
                  >
                    <option value="append">일반 거래 추가</option>
                    <option value="replace">기존 Ledger 오류 원장 교체</option>
                  </select>
                </label> : null}
                <p className="mt-3 text-xs leading-5 text-[var(--color-stone)]" id="bank-upload-account-help">
                  {uploadMode === "replace" ? "교체 대상 ERP 계좌를 선택해 주세요." : "원본에서 계좌가 비어 있는 거래에 적용합니다. 원본에 있는 계좌는 미리보기에서 확인하세요."}
                </p>
                {bankAccountLoadError ? <p className="mt-3 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">{bankAccountLoadError}</p> : null}
                {!bankAccountLoadError && !bankAccounts.length ? (
                  <p className="mt-3 text-sm">등록된 은행통장이 없습니다. <Link className="underline" href="/basic-info?section=bank-accounts">은행통장 관리</Link></p>
                ) : null}
                {uploadMode === "replace" ? (
                  <div className="mt-4 rounded-xl border border-[var(--color-butter-soft)] bg-[var(--color-butter-soft)] p-4 text-sm leading-6">
                    <p className="font-bold">기존 원장을 삭제하지 않고 교체 이력으로 보존해.</p>
                    {replacementPreviewLoading ? <p className="mt-2 text-[var(--color-stone)]">교체 대상 확인 중...</p> : null}
                    {replacementPreview ? (
                      <div className="mt-2 text-[var(--color-stone)]">
                        <p>교체 대상 {replacementPreview.target_count.toLocaleString("ko-KR")}건</p>
                        <p>입금 {formatKrw(replacementPreview.deposit_total)} · 출금 {formatKrw(replacementPreview.withdrawal_total)}</p>
                        <p>후속 업무 연결 {replacementPreview.blocker_count.toLocaleString("ko-KR")}건</p>
                        <p className={`mt-2 font-bold ${replacementPreview.ready ? "text-[var(--color-green-ink)]" : "text-[var(--color-tangerine)]"}`}>
                          {replacementPreview.ready ? "교체 준비 완료" : "교체 전 연결 검토 필요"}
                        </p>
                      </div>
                    ) : null}
                    {replacementPreviewError ? <p className="mt-2 font-semibold text-[var(--color-tangerine)]">{replacementPreviewError}</p> : null}
                  </div>
                ) : null}
                {uploadMode === "replace" ? (
                  <label className="mt-4 grid gap-2 text-sm font-semibold" htmlFor="bank-replacement-reason">
                    원장 교체 사유
                    <textarea
                      className="min-h-24 rounded-xl border border-[var(--color-soft-border)] bg-white p-3 text-sm leading-6"
                      disabled={isSaving}
                      id="bank-replacement-reason"
                      onChange={(event) => setReplacementReason(event.target.value)}
                      placeholder="예: 기존 Ledger 이관 133건의 거래일·금액·적요 오류를 정정하기 위해 검증된 은행 원장으로 교체"
                      value={replacementReason}
                    />
                  </label>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {receipt ? (
          <BankTransactionUploadReceipt result={receipt} />
        ) : isPreviewPending ? (
          <p className="rounded-2xl border bg-[var(--color-paper-white)] px-5 py-8 text-center text-sm text-[var(--color-stone)]" role="status">
            미리보기를 갱신하고 있습니다…
          </p>
        ) : (
          <BankTransactionUploadReview
            accountMapping={uploadMode === "append" && preview?.sourceAccounts.some((account) => account.key) ? (
              <details className="border-t border-[var(--color-soft-border)] px-4 py-3" open={preview.sourceAccounts.some((account) => account.key && account.error) || undefined} ref={accountMappingPanel}>
                <summary className="cursor-pointer text-sm font-semibold">원본 계좌 연결</summary>
                <fieldset className="mt-2 grid min-w-0 gap-3 sm:grid-cols-2" disabled={isSaving}>
                  <legend className="sr-only">파일의 원본 계좌와 ERP 계좌 연결</legend>
                  {preview.sourceAccounts.filter((source) => source.key).map((source) => (
                    <label className="grid min-w-0 gap-1 break-words text-sm" key={source.key}>
                      {source.label}
                      <select
                        className="h-10 w-full min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-3"
                        disabled={source.fixed && source.eligibleAccountIds.length < 2}
                        onChange={(event) => {
                          setAccountMappings((current) => ({ ...current, [source.key]: event.target.value }));
                          clearSaveResult();
                        }}
                        ref={(input) => {
                          if (input) mappingInputs.current.set(source.key, input);
                          else mappingInputs.current.delete(source.key);
                        }}
                        value={source.bankAccount?.id ?? ""}
                      >
                        <option value="">ERP 계좌 선택</option>
                        {bankAccounts.filter((account) => source.eligibleAccountIds.includes(account.id)).map((account) => (
                          <option key={account.id} value={account.id}>{bankUploadAccountLabel(account)}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </fieldset>
              </details>
            ) : undefined}
            canSave={canSave}
            isSaving={isSaving}
            onEditAccount={editAccount}
            onEditSource={editSource}
            onSave={handleSave}
            preview={preview}
            registration={registration?.source === preview ? registration?.choices : undefined}
            checking={Boolean(previewRegistration && !preview?.issues.length && preview?.rows.length && registration?.source !== preview)}
            unavailable={registration?.source === preview && !registration?.choices}
            saveError={saveError}
            saveHint={uploadMode === "replace" && !canSave && !preview?.issues.length && !saveMessage ? "원본 편집에서 교체 대상과 교체 사유를 확인해 주세요." : undefined}
            saveLabel={uploadMode === "replace" ? "오류 원장 교체 확정" : createBankTransactions ? "거래내역 저장" : "저장 데이터 확인"}
            saveMessage={saveMessage}
          />
        )}

        <div className="grid gap-3">
          {historyUnavailable
            ? <p role="alert" className="rounded-xl border bg-amber-50 p-4">최근 업로드 이력을 불러오지 못했습니다. 다시 업로드하기 전에 새로고침해서 저장 여부를 확인해 주세요.</p>
            : <SheetImportHistory history={initialSheetImportHistory} bankAccounts={bankAccounts} />}
          <BankTransactionSheetEnrichmentPanel
            applyEnrichment={applyBankTransactionSheetEnrichment}
            bankAccounts={bankAccounts}
            previewEnrichment={previewBankTransactionSheetEnrichment}
          />
        </div>
      </div>
    </ErpShell>
  );
}

function selectBankUploadSourceLine(input: HTMLTextAreaElement, line: number) {
  const lines = input.value.split("\n");
  const text = lines[line - 1];
  if (text === undefined) return;
  const start = lines.slice(0, line - 1).reduce((offset, previous) => offset + previous.length + 1, 0);
  input.setSelectionRange(start, start + text.length);
  const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight) || 24;
  input.scrollTop = Math.max(0, (line - 1) * lineHeight - input.clientHeight / 3);
}

function SheetImportHistory({
  bankAccounts,
  history,
}: {
  bankAccounts: RegisteredBankAccount[];
  history: BankTransactionSheetImportHistoryEntry[];
}) {
  const accounts = new Map(bankAccounts.map((account) => [account.id, account]));
  return (
    <details className="group overflow-hidden rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-[var(--color-cloud-veil)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-deep-cobalt)] [&::-webkit-details-marker]:hidden">
        <History aria-hidden="true" className="size-4 shrink-0 text-[var(--color-deep-cobalt)]" />
        <span className="min-w-0 flex-1 text-sm font-semibold" id="bank-upload-history-title">최근 업로드·증분 반영 이력</span>
        <span className="shrink-0 text-xs text-[var(--color-stone)]">{history.length.toLocaleString("ko-KR")}건</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-[var(--color-stone)] transition-transform group-open:rotate-180" />
      </summary>
      <section aria-labelledby="bank-upload-history-title" className="border-t border-[var(--color-soft-border)]">
        {!history.length ? (
          <p className="px-5 py-5 text-sm text-[var(--color-stone)]">표시할 시트 증분 반영 이력이 없습니다.</p>
        ) : (
          <div className="divide-y divide-[var(--color-soft-border)]">
            {history.map((entry) => {
              const account = accounts.get(entry.bankAccountId);
              return (
                <article className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)_minmax(0,1fr)] lg:items-start lg:gap-4" key={entry.batchId}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--color-sprout)] px-2.5 py-1 text-xs font-bold text-[var(--color-green-ink)]">시트 증분 반영</span>
                      <span className="text-xs font-semibold text-[var(--color-stone)]">{formatHistoryDate(entry.importedAt)}</span>
                    </div>
                    <p className="mt-2 font-bold text-[var(--color-midnight-ink)]">{historyAccountLabel(account, entry.bankAccountId)}</p>
                    <p className="mt-1 text-xs text-[var(--color-stone)]">담당자 {entry.actorLabel} · 원본 {entry.sourceSheet} {entry.sourceRowCount.toLocaleString("ko-KR")}행</p>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--color-cloud-veil)] p-1.5 sm:grid-cols-4">
                    <HistoryMetric label="전체 ERP 거래" value={`${entry.currentTransactionCount.toLocaleString("ko-KR")}건`} strong />
                    <HistoryMetric label="Ledger 원본 연계" value={`${entry.ledgerSourceCount.toLocaleString("ko-KR")}건`} />
                    <HistoryMetric label="Google 시트 신규" value={`${entry.googleSheetSourceCount.toLocaleString("ko-KR")}건`} />
                    <HistoryMetric label="기타 원본" value={`${entry.otherSourceCount.toLocaleString("ko-KR")}건`} />
                  </div>
                  <div className="flex flex-col gap-2 text-sm">
                    <p className="text-xs leading-5 text-[var(--color-stone)]">
                      이번 반영: 기존 연결 {entry.matchedCount.toLocaleString("ko-KR")}건 · 신규 추가 {entry.insertedCount.toLocaleString("ko-KR")}건
                    </p>
                    <p className="text-xs leading-5 text-[var(--color-stone)]">
                      수동 연결 {entry.manualMatchCount.toLocaleString("ko-KR")}건 · 0원 제외 {entry.skippedCount.toLocaleString("ko-KR")}건 · 표시 보정 {entry.fieldOverrideCount.toLocaleString("ko-KR")}건
                    </p>
                    <p className="text-xs leading-5 text-[var(--color-stone)]">ERP 원본만 {entry.erpOnlyCount.toLocaleString("ko-KR")}건 보존</p>
                    <p className="text-xs leading-5 text-[var(--color-stone)]">
                      입금 {formatKrw(entry.sourceDepositTotal)} · 출금 {formatKrw(entry.sourceWithdrawalTotal)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Link className="rounded-full bg-[var(--color-pressed-charcoal)] px-3 py-2 text-xs font-bold text-white" href={`/finance/bank-transactions?accountId=${encodeURIComponent(entry.bankAccountId)}`}>
                        ERP 거래 보기
                      </Link>
                      <a className="rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-2 text-xs font-bold" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(entry.sourceDocumentId)}/edit`} rel="noreferrer" target="_blank">
                        원본 시트
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </details>
  );
}

function HistoryMetric({ label, strong = false, value }: { label: string; strong?: boolean; value: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-white/75 px-2 py-2 text-center">
      <p className="text-xs font-semibold text-[var(--color-stone)]">{label}</p>
      <p className={`mt-1 tabular-nums ${strong ? "text-lg font-black text-[var(--color-deep-cobalt)]" : "font-bold"}`}>{value}</p>
    </div>
  );
}

function historyAccountLabel(account: RegisteredBankAccount | undefined, fallbackId: string) {
  if (!account) return `계좌 ${fallbackId}`;
  const digits = account.accountNo.replace(/\D/g, "");
  return `${account.accountName} · ${account.bankName}${digits ? ` (${digits.slice(0, 5)})` : ""}`;
}

function formatHistoryDate(value: string) {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Seoul",
    year: "numeric",
  }).formatToParts(new Date(value));
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day} ${byType.hour}:${byType.minute}`;
}
