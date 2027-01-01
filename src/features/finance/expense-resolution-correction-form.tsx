"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ExpenseCorrectionChanges } from "./expense-correction-changes";
import { getResolutionSubject } from "./expense-resolution-display";
import type { ExpenseCorrectionInput, ExpenseCorrectionOptions } from "./expense-resolution-correction";
import { additionalFields, buildCorrectionPreview, correctionItems, groupCorrectionChoices, purposeField } from "./expense-resolution-correction";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import styles from "./expense-resolution-correction-form.module.css";

const fieldClass = "w-full rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 font-normal";
const classificationColumns = ["계정과목", "예산", "세부항목"];
const classificationLabel = classificationColumns.join(" · ");
const keepClassification = "기존 분류 유지";

export function useCorrectionOptions(id: string, loadOptions?: (id: string) => Promise<ExpenseCorrectionOptions>, immediate = false) {
  const [options, setOptions] = useState<ExpenseCorrectionOptions>();
  const [choice, setChoice] = useState("");
  const picker = useRef<HTMLDialogElement>(null);
  const selected = options?.options[Number(choice) - 1];
  const [attempt, setAttempt] = useState(0);
  const [optionsError, setOptionsError] = useState("");
  const loading = Boolean(loadOptions && (immediate || attempt) && !options && !optionsError);
  function choose(value: string) {
    setChoice(value);
    picker.current?.close();
  }

  useEffect(() => {
    if (!loadOptions || !loading) return;
    let stale = false;
    loadOptions(id).then(
      result => { if (!stale) setOptions(result); },
      cause => { if (!stale) setOptionsError(cause instanceof Error ? cause.message : "계정과목을 불러오지 못했습니다."); },
    );
    return () => { stale = true; };
  }, [loadOptions, loading, id, attempt]);

  function retry() { setOptionsError(""); setAttempt(n => n + 1); }
  return { options, choice, selected, picker, loading, optionsError, choose, retry };
}

export function ClassificationPicker({ state, children }: { state: ReturnType<typeof useCorrectionOptions>; children?: React.ReactNode }) {
  const { options, choice, selected, picker, choose } = state;
  if (!options?.options.length) return null;
  return <>
    <input type="hidden" name="classification" value={choice} />
    <button type="button" className={styles.trigger} aria-label={classificationLabel} aria-haspopup="dialog" onClick={() => picker.current?.showModal()}>
      {children ?? (selected ? [selected.accountName, selected.budgetName, selected.detailName].join(" · ") : keepClassification)}
    </button>
    <dialog ref={picker} className={styles.picker} aria-label={classificationLabel}>
      <header>
        {classificationColumns.map(column => <strong key={column}>{column}</strong>)}
        <button type="button" onClick={() => picker.current?.close()}>닫기</button>
      </header>
      <div>
        <button type="button" aria-pressed={!choice} onClick={() => choose("")}>{keepClassification}</button>
        {Array.from(groupCorrectionChoices(options.options), ([accountId, account]) => (
          <section key={accountId} aria-label={account.name}>
            <strong>{account.name}</strong>
            <div>
              {Array.from(account.budgets, ([budgetId, budget]) => (
                <div key={budgetId} className={styles.budget}>
                  <span>{budget.name}</span>
                  <div>
                    {Array.from(budget.details, ([detailId, index]) => {
                      const option = options.options[index];
                      return <button key={detailId} type="button"
                        aria-label={[account.name, budget.name, option.detailName].join(" ")}
                        aria-pressed={selected === option} onClick={() => choose(String(index + 1))}>
                        {option.detailName}
                      </button>;
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </dialog>
  </>;
}

export function ExpenseResolutionCorrectionForm({ resolution, loadOptions, onSave, onClose }: {
  resolution: ManagedExpenseResolution;
  loadOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  onSave: (input: ExpenseCorrectionInput) => Promise<void | ManagedExpenseResolution>;
  onClose: () => void;
}) {
  const state = useCorrectionOptions(resolution.id, loadOptions);
  const { options, loading, optionsError } = state;
  const [preview, setPreview] = useState<{ input: ExpenseCorrectionInput; changes: { label: string; before: string; after: string }[] }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const batch = resolution.resolutionType === "BATCH";
  const items = correctionItems(resolution);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = buildCorrectionPreview(resolution, false, options, form);
    if ("error" in result) { setError(result.error ?? ""); return; }
    setError("");
    setPreview(result);
  }

  async function save() {
    if (!preview || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave(preview.input);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "정정 내용을 저장하지 못했어.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="expense-correction-title" className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--color-cloud-veil)] p-5">
      <h3 className="text-lg font-black" id="expense-correction-title">승인완료 문서 정정</h3>
      {!preview && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-700">
        <span>금액·거래처·지급대상·예산항목 변경은 별도 재결재가 필요합니다.</span>
        <Link className="font-bold text-blue-800 underline" href={"/approval/new?correctExpense=" + encodeURIComponent(resolution.id)}>정정결의 작성</Link>
        {resolution.expenseKind === "BANK_POST_APPROVAL" && <Link className="font-bold text-blue-800 underline" href={"/finance/vat-review?q=" + encodeURIComponent(resolution.resolutionNo)}>증빙 추가·재검증</Link>}
      </div>}
      <form className={preview ? "hidden" : "mt-4 grid gap-4"} onSubmit={review}>
        {loadOptions ? (
          <div className="grid gap-2 rounded-lg border bg-white p-3 text-sm">
            {options?.options.length ? <><strong>{classificationLabel}</strong><ClassificationPicker state={state} /></> : options ? <p role="status">{options.blockedReason ?? "이 귀속연도에 선택할 수 있는 확정 계정·예산 연결이 없어."}</p>
              : <Button className="justify-self-start" disabled={loading} onClick={state.retry} type="button" variant="outline">{loading ? "계정 불러오는 중…" : optionsError ? "다시 조회" : "계정과목 정정"}</Button>}
            {optionsError ? <p className="text-red-700" role="alert">{optionsError}</p> : null}
          </div>
        ) : null}
        {items.length && batch ? (
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-bold">항목별 업무목적</summary>
            <div className="mt-3 grid gap-3">
              {items.map(item => <div className="grid gap-2 text-sm font-bold" key={item.id}>
                <label>{item.number}행 · {item.name}<textarea className={fieldClass} defaultValue={item.purpose} maxLength={4000} name={`item:${item.id}`} rows={2} /></label>
              </div>)}
            </div>
          </details>
        ) : null}
        <div className="grid gap-1 text-sm">
          <label className="font-bold" htmlFor="expense-correction-purpose">{purposeField.label}</label>
          <textarea aria-describedby="expense-correction-purpose-help" className={fieldClass} defaultValue={resolution.reason ?? ""} id="expense-correction-purpose" maxLength={purposeField.maxLength} name={purposeField.name} rows={4} />
          <p className="text-xs text-[var(--color-stone)]" id="expense-correction-purpose-help">무엇을 위해 지출했는지 적어주세요.</p>
        </div>
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-bold">건명·내부메모 정정</summary>
          <div className="mt-3 grid gap-3">
            {additionalFields.map(({ name, label, maxLength }) => (
              <label className="grid gap-1 text-sm font-bold" key={name}>
                {label}
                {name === "subject"
                  ? <input className={fieldClass} defaultValue={resolution.subject?.trim() ? getResolutionSubject(resolution) : ""} maxLength={maxLength} name={name} />
                  : <textarea className={fieldClass} defaultValue={resolution[name] ?? ""} maxLength={maxLength} name={name} rows={3} />}
              </label>
            ))}
          </div>
        </details>
        <label className="grid gap-1 text-sm font-bold">
          정정 사유
          <textarea className={fieldClass} maxLength={500} minLength={2} name="correctionReason" required rows={2} />
        </label>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} type="button" variant="outline">취소</Button>
          <Button type="submit">변경 내용 확인</Button>
        </div>
      </form>
      {preview ? (
        <div className="mt-4 grid gap-3">
          <ExpenseCorrectionChanges changes={preview.changes} />
          <p className="whitespace-pre-wrap text-sm"><strong>정정 사유</strong> {preview.input.reason}</p>
          <div className="flex justify-end gap-2">
            <Button disabled={saving} onClick={() => { setPreview(undefined); setError(""); }} type="button" variant="outline">다시 수정</Button>
            <Button disabled={saving} onClick={() => { void save(); }} type="button">{saving ? "저장 중" : "정정 저장"}</Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-3 text-sm font-semibold text-red-700" role="alert">{error}</p> : null}
    </section>
  );
}
