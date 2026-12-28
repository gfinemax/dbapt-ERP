"use client";

import { ArrowDown, ChevronDown, CircleAlert, FileSpreadsheet, History, Upload } from "lucide-react";
import Link from "next/link";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";
import type { RegisteredBankAccount } from "@/features/basic-info/business-partner-data";
import { formatKrw } from "./finance-data";
import { quickExpenseEntryHref } from "./quick-expense-entry";
import {
  bankUploadAccountLabel,
  buildBankTransactionUploadPreview,
  formatBankUploadIssue,
  type BankTransactionUploadInput,
} from "./bank-transaction-upload-input";
import type { BankTransactionReplacementPreview, BankTransactionReplacementResult } from "./bank-transaction-replacement";
import type { BankSheetEnrichmentPreview, BankSheetEnrichmentResult, BankSheetSourceRow } from "./bank-transaction-sheet-enrichment";
import { BankTransactionSheetEnrichmentPanel } from "./bank-transaction-sheet-enrichment-panel";
import type { ApplyBankSheetEnrichmentInput } from "./bank-transaction-sheet-enrichment-repository";
import type { BankTransactionSheetImportHistoryEntry } from "./bank-transaction-sheet-import-history";

const statusClasses: Record<string, string> = {
  미분류: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  신규후보: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  업로드분류: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  자동추천: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
};

type BankTransactionUploadPageProps = {
  accessError?: string;
  bankAccountLoadError?: string;
  applyBankTransactionSheetEnrichment?: (input: ApplyBankSheetEnrichmentInput) => Promise<BankSheetEnrichmentResult>;
  applyBankTransactionReplacement?: (input: BankTransactionUploadInput & {
    expectedOldCount: number;
    reason: string;
  }) => Promise<BankTransactionReplacementResult>;
  createBankTransactions?: (input: BankTransactionUploadInput) => Promise<{
    duplicateCount: number;
    importedCount: number;
    transactions: Array<{ id: string; isWithdrawal?: boolean }>;
  }>;
  initialAccountSubjects?: RegisteredAccountSubject[];
  initialBankAccounts?: RegisteredBankAccount[];
  initialSheetImportHistory?: BankTransactionSheetImportHistoryEntry[];
  loadBankTransactionReplacementPreview?: (bankAccountId: string) => Promise<BankTransactionReplacementPreview>;
  logoutAction?: () => Promise<void>;
  previewBankTransactionSheetEnrichment?: (input: { bankAccountId: string; sourceRows: BankSheetSourceRow[] }) => Promise<BankSheetEnrichmentPreview>;
  userLabel?: string;
};

export function BankTransactionUploadPage({
  accessError,
  bankAccountLoadError,
  applyBankTransactionSheetEnrichment,
  applyBankTransactionReplacement,
  createBankTransactions,
  initialAccountSubjects = [],
  initialBankAccounts = [],
  initialSheetImportHistory = [],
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
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedTransactionIds, setSavedTransactionIds] = useState<string[]>([]);
  const [uploadMode, setUploadMode] = useState<"append" | "replace">("append");
  const [replacementPreview, setReplacementPreview] = useState<BankTransactionReplacementPreview | null>(null);
  const [replacementPreviewError, setReplacementPreviewError] = useState<string | null>(null);
  const [replacementPreviewLoading, setReplacementPreviewLoading] = useState(false);
  const [replacementReason, setReplacementReason] = useState("");
  const selectedAccount = useMemo(
    () => bankAccounts.find((account) => account.id === selectedAccountId),
    [bankAccounts, selectedAccountId],
  );
  const preview = useMemo(() => previewText === null ? null : buildBankTransactionUploadPreview({
    tableText: previewText, bankAccountId: selectedAccountId, accountMappings,
  }, bankAccounts, accountSubjects, uploadMode), [previewText, selectedAccountId, accountMappings, bankAccounts, accountSubjects, uploadMode]);
  const canSave = Boolean(preview?.rows.length && !preview.issues.length && !isReadingFile && !isSaving
    && (uploadMode === "append" || (replacementPreview?.ready && replacementReason.trim().length >= 10 && replacementReason.trim().length <= 500)));
  const summary = useMemo(
    () => ({
      autoRecommended: preview?.rows.filter((row) => row.matchStatus === "자동추천").length ?? 0,
      newCandidates: preview?.rows.filter((row) => row.matchStatus === "신규후보").length ?? 0,
      rowCount: preview?.rows.length ?? 0,
      uploadedMatches: preview?.rows.filter((row) => row.matchStatus === "업로드분류").length ?? 0,
    }),
    [preview],
  );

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
    setSavedTransactionIds([]);
  }

  function changeTableText(text: string) {
    fileVersion.current += 1;
    setIsReadingFile(false);
    setTableText(text);
    setFileName("");
    setPreviewText(null);
    setAccountMappings({});
    setFileError(null);
    clearSaveResult();
  }

  function createPreview(nextText = tableText) {
    setPreviewText(nextText);
    setFileError(null);
    clearSaveResult();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    event.target.value = "";
    changeTableText("");
    setFileName(file.name);
    const version = fileVersion.current;
    setIsReadingFile(true);
    try {
      const { readBankTransactionUploadFile } = await import("./bank-transaction-file");
      const text = await readBankTransactionUploadFile(file);
      if (version !== fileVersion.current) return;
      setTableText(text);
      createPreview(text);
    } catch (error) {
      if (version === fileVersion.current) setFileError(error instanceof Error ? error.message : "파일을 읽지 못했습니다.");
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
        setSavedTransactionIds([]);
        setSaveMessage(`기존 오류 원장 ${result.replaced_count}건을 사용 제외하고 새 원장 ${result.replacement_count}건을 등록했어. 교체 배치 ${result.batch_id}`);
        setReplacementPreview(null);
        return;
      }
      if (createBankTransactions) {
        const saved = await createBankTransactions(input);
        setSavedTransactionIds(saved.transactions.filter((transaction) => transaction.isWithdrawal === true).map((transaction) => transaction.id));
        setSaveMessage(`신규 ${saved.importedCount}건을 저장했고 중복 제외 ${saved.duplicateCount}건을 기록했습니다. 지출결의 최종 승인 후 거래별 전표를 자동 생성하며 확인 필요 계정만 검토합니다.`);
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
          <p className="mt-1.5 text-sm leading-6 text-[var(--color-stone)]">거래내역을 불러온 뒤 대상 계좌와 입출금 합계를 확인하고 저장합니다.</p>
        </header>

        <section aria-labelledby="bank-upload-input-title" className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
          <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="bank-upload-input-title" className="text-lg font-bold">거래내역 입력</h2>
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-[var(--color-soft-border)] bg-white px-4 text-sm font-semibold transition-colors hover:bg-[var(--color-morning-tint)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-deep-cobalt)] has-disabled:cursor-default has-disabled:opacity-50">
                  <Upload aria-hidden="true" className="size-4" />
                  CSV/TSV/엑셀 파일 선택
                  <input accept=".csv,.tsv,.txt,.xlsx" className="sr-only" disabled={isSaving} onChange={handleFileChange} type="file" />
                </label>
              </div>
              {fileName ? <p className="mt-2 flex min-w-0 items-center gap-2 text-sm text-[var(--color-stone)]"><FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-[var(--color-deep-cobalt)]" /><span className="break-all">{fileName}</span></p> : null}
              <label className="mt-4 grid gap-2 text-sm font-semibold" htmlFor="bank-upload-table">
                거래내역 표 붙여넣기
                <textarea
                  aria-describedby="bank-upload-format"
                  className="min-h-32 w-full min-w-0 resize-y scroll-mt-36 overflow-x-auto rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2.5 font-mono text-sm font-normal leading-6 text-[var(--color-midnight-ink)]"
                  disabled={isSaving}
                  id="bank-upload-table"
                  onChange={(event) => changeTableText(event.target.value)}
                  value={tableText}
                  wrap="off"
                />
              </label>
              <p className="mt-2 text-xs leading-5 text-[var(--color-stone)]" id="bank-upload-format">첫 줄에 거래일자 또는 거래일시, 적요, 입금·출금 헤더를 넣어 주세요. 계좌번호나 계좌구분 열이 있으면 계좌별로 연결할 수 있습니다.</p>
              {fileError ? <p className="mt-3 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold" role="alert">{fileError}</p> : null}
            </div>

            <div className="min-w-0 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4">
              <label className="grid min-w-0 gap-2 text-sm font-semibold" htmlFor="bank-upload-account">
                업로드 대상 계좌
                <select
                  aria-describedby="bank-upload-account-help"
                  className="h-10 w-full min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
                  disabled={isSaving}
                  id="bank-upload-account"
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
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--color-soft-border)] px-4 py-3 sm:px-5">
            {preview ? <a className="inline-flex min-h-10 items-center gap-1.5 px-2 text-sm font-semibold text-[var(--color-deep-cobalt)] underline-offset-4 hover:underline" href="#bank-upload-preview">
              미리보기로 이동 <ArrowDown aria-hidden="true" className="size-4" />
            </a> : null}
            <Button className="h-10 rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" disabled={isSaving || isReadingFile || !tableText.trim()} onClick={() => createPreview()} size="lg" type="button">
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              {isReadingFile ? "파일 읽는 중…" : "미리보기 생성"}
            </Button>
          </div>
        </section>

        <section aria-labelledby="bank-upload-preview-title" className="scroll-mt-36 overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]" id="bank-upload-preview" tabIndex={-1}>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
            <div>
              <h2 className="text-lg font-bold" id="bank-upload-preview-title">업로드 미리보기</h2>
              <p className="mt-1 text-sm text-[var(--color-stone)]">{preview ? `원본 ${preview.sourceCount.toLocaleString("ko-KR")}행${preview.comparedSourceTotal ? " · 원본 합계 일치" : ""}` : "저장 전에 대상 계좌와 입출금 합계를 확인합니다."}</p>
            </div>
            <Button
              className="h-10 rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]"
              disabled={!canSave}
              onClick={handleSave}
              size="lg"
              type="button"
            >
              {isSaving ? "저장 중..." : uploadMode === "replace" ? "오류 원장 교체 확정" : createBankTransactions ? "거래내역 저장" : "저장 데이터 확인"}
            </Button>
          </div>
          <div aria-live="polite" className="flex flex-wrap gap-x-5 gap-y-2 border-y border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] px-4 py-2.5 sm:px-5">
            <PreviewMetric label="미리보기 거래" value={`${summary.rowCount.toLocaleString("ko-KR")}건`} />
            {preview?.issues.length ? <PreviewMetric label="확인 필요" value={`${preview.issues.length.toLocaleString("ko-KR")}개`} /> : null}
            {summary.rowCount ? <>
              <PreviewMetric label="업로드 분류 반영" value={`${summary.uploadedMatches.toLocaleString("ko-KR")}건`} />
              <PreviewMetric label="자동 추천" value={`${summary.autoRecommended.toLocaleString("ko-KR")}건`} />
              <PreviewMetric label="신규 후보" value={`${summary.newCandidates.toLocaleString("ko-KR")}건`} />
            </> : null}
          </div>
          {preview?.issues.length ? (
            <div className="mx-4 mt-4 rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-sunset-soft)] px-3.5 py-3 sm:mx-5" role="alert">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-start gap-2 text-sm font-semibold"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--color-tangerine)]" />확인할 항목 {preview.issues.length}개를 해결한 뒤 저장할 수 있습니다.</p>
                <a className="text-sm font-semibold underline underline-offset-4" href="#bank-upload-table">원본 입력으로 이동</a>
              </div>
              <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-auto break-words pl-6 text-sm leading-5 text-[var(--color-stone)]" aria-label="업로드 확인 항목" tabIndex={0}>
                {preview.issues.map((issue, index) => <li key={index}>{formatBankUploadIssue(issue)}</li>)}
              </ul>
            </div>
          ) : null}
          {uploadMode === "append" && preview?.sourceAccounts.some((account) => account.key) ? (
            <fieldset className="mx-4 mt-4 grid min-w-0 gap-3 rounded-xl border border-[var(--color-soft-border)] px-3 pb-3 pt-2 sm:mx-5 sm:grid-cols-2" disabled={isSaving}>
              <legend className="px-1.5 text-sm font-semibold">원본 계좌 연결</legend>
              {preview.sourceAccounts.filter((account) => account.key).map((source) => (
                <label className="grid min-w-0 gap-1 break-words text-sm" key={source.key}>
                  {source.label}
                  <select
                    className="h-10 w-full min-w-0 rounded-lg border border-[var(--color-soft-border)] bg-white px-3"
                    disabled={source.fixed && source.eligibleAccountIds.length < 2}
                    onChange={(event) => {
                      setAccountMappings((current) => ({ ...current, [source.key]: event.target.value }));
                      clearSaveResult();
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
          ) : null}
          {preview?.accountTotals.size ? (
            <div className="mx-4 mt-4 sm:mx-5">
              <h3 className="mb-2 text-sm font-semibold">계좌별 입출금 합계</h3>
              <dl aria-label="계좌별 입출금 합계" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-2">
                {[...preview.accountTotals].map(([key, totals]) => (
                  <div className="min-w-0 rounded-xl border border-[var(--color-soft-border)] bg-white px-3.5 py-3" key={key}>
                    <dt className="break-words text-sm font-semibold">{totals.label}</dt>
                    <dd className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-[var(--color-stone)] tabular-nums">
                      <span>입금 {totals.depositCount}건 <strong className="text-[var(--color-green-ink)]">{formatKrw(totals.depositTotal)}</strong></span>
                      <span>출금 {totals.withdrawalCount}건 <strong className="text-[var(--color-midnight-ink)]">{formatKrw(totals.withdrawalTotal)}</strong></span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          {saveMessage ? <p className="mx-4 mt-4 rounded-lg bg-[var(--color-sprout)] px-3 py-2 text-sm font-semibold text-[var(--color-green-ink)]">{saveMessage}</p> : null}
          {savedTransactionIds.length ? <div className="mx-4 mt-3 flex flex-wrap gap-2">{savedTransactionIds.map((id, index) => <div className="flex flex-wrap gap-2 rounded-lg border p-2" key={id}><a className="rounded-full border border-[var(--color-deep-cobalt)] bg-white px-3 py-1.5 text-xs font-bold text-[var(--color-deep-cobalt)]" href={`/finance/exp?bankTransactionId=${encodeURIComponent(id)}`}>{index + 1}번 출금거래 사후결의 초안 작성</a><a className="rounded-full border bg-white px-3 py-1.5 text-xs font-bold" href={quickExpenseEntryHref("BANK_TRANSFER", id)}>{index + 1}번 출금거래 간편 등록</a></div>)}</div> : null}
          {saveError ? <p className="mx-4 mt-4 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold text-[var(--color-tangerine)]">{saveError}</p> : null}
          {preview?.rows.length ? (
            <div aria-label="미리보기 거래 내역" className="mt-4 max-h-[34rem] overflow-auto border-t border-[var(--color-soft-border)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-deep-cobalt)]" role="region" tabIndex={0}>
              <table className="w-full min-w-[1120px] border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 z-10 bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)] shadow-[0_1px_0_var(--color-soft-border)]">
                  <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:whitespace-nowrap">
                    <th scope="col" className="text-center">원본 행</th>
                    <th scope="col">거래일시</th>
                    <th scope="col">계좌</th>
                    <th scope="col">입출금</th>
                    <th scope="col">적요</th>
                    <th scope="col" className="text-right">입금</th>
                    <th scope="col" className="text-right">출금</th>
                    <th scope="col" className="text-right">잔액</th>
                    <th scope="col">항</th>
                    <th scope="col">목/추천 계정</th>
                    <th scope="col">상태</th>
                    <th scope="col">거래점</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr className="bg-white/70 hover:bg-[var(--color-sky-wash)] [&>td]:border-b [&>td]:border-[var(--color-soft-border)] [&>td]:px-3 [&>td]:py-2.5" key={row.sourceLine}>
                      <td className="text-center tabular-nums text-[var(--color-stone)]">{row.sourceLine}</td>
                      <td className="whitespace-nowrap tabular-nums text-[var(--color-stone)]">{formatDisplayDate(row.transactedAt)}</td>
                      <td className="min-w-40 max-w-60 break-words font-semibold">{row.bankAccountName}</td>
                      <td className="whitespace-nowrap">{row.transactionKind ?? "미확정"}</td>
                      <td className="min-w-32 max-w-72 break-words whitespace-pre-line text-[var(--color-stone)]">{row.description}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{row.depositAmount ? formatKrw(row.depositAmount) : "-"}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{row.withdrawalAmount ? formatKrw(row.withdrawalAmount) : "-"}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">{row.balanceAmount === null ? "-" : formatKrw(row.balanceAmount)}</td>
                      <td className="max-w-40 break-words">{row.uploadedMajorCategory || "-"}</td>
                      <td className="max-w-40 break-words font-semibold">{row.recommendedAccountSubjectName || row.uploadedAccountTitle || "-"}</td>
                      <td className="whitespace-nowrap"><Badge value={row.matchStatus} /></td>
                      <td className="max-w-36 break-words text-[var(--color-stone)]">{row.branchName || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="flex items-center justify-center gap-2 px-4 py-5 text-center text-sm text-[var(--color-stone)]">
              <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0" />
              {preview ? "표시할 거래가 없습니다." : "파일을 선택하거나 표를 붙여넣은 뒤 미리보기를 생성해 주세요."}
            </p>
          )}
        </section>

        <div className="grid gap-3">
          <SheetImportHistory history={initialSheetImportHistory} bankAccounts={bankAccounts} />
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

function formatDisplayDate(value: string) {
  return value.slice(0, 19).replace("T", " ");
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

function Badge({ value }: { value: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses[value] ?? "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]"}`}>
      {value}
    </span>
  );
}

function PreviewMetric({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline gap-1.5 text-xs text-[var(--color-stone)]"><span>{label}</span> <strong className="text-sm font-bold tabular-nums text-[var(--color-midnight-ink)]">{value}</strong></p>
  );
}
