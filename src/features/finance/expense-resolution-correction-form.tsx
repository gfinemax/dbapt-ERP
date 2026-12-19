"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { ExpenseCorrectionInput, ExpenseCorrectionOptions } from "./expense-resolution-correction";
import { additionalFields, buildCorrectionPreview, correctionItems, groupCorrectionChoices, purposeField, reviewItemName } from "./expense-resolution-correction";
import { getExpenseSubjectPresentation } from "./expense-resolution-display";
import type { ManagedExpenseResolution } from "./expense-resolution-page";
import styles from "./expense-resolution-correction-form.module.css";

const fieldClass = "w-full rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 font-normal";
const classificationColumns = ["계정과목", "예산", "세부항목"];
const classificationLabel = classificationColumns.join(" · ");
const keepClassification = "기존 분류 유지";

export function ExpenseResolutionCorrectionForm({ resolution, loadOptions, onSave, onClose, accountingReview = false }: {
  resolution: ManagedExpenseResolution;
  accountingReview?: boolean;
  loadOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  onSave: (input: ExpenseCorrectionInput) => Promise<void>;
  onClose: () => void;
}) {
  const [options, setOptions] = useState<ExpenseCorrectionOptions>();
  const [choice, setChoice] = useState("");
  const picker = useRef<HTMLDialogElement>(null);
  const [edited, setEdited] = useState<Record<string, string>>({});
  const selected = options?.options[Number(choice) - 1];
  const [attempt, setAttempt] = useState(0);
  const [optionsError, setOptionsError] = useState("");
  const loading = Boolean(loadOptions && (accountingReview || attempt) && !options && !optionsError);
  const [preview, setPreview] = useState<{ input: ExpenseCorrectionInput; changes: { label: string; before: string; after: string }[] }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const operation = accountingReview ? "보완" : "정정";
  const batch = resolution.resolutionType === "BATCH";
  const items = correctionItems(resolution);
  const { title, needsDetail } = getExpenseSubjectPresentation(resolution);

  function choose(value: string) {
    setChoice(value);
    picker.current?.close();
  }

  useEffect(() => {
    if (!loadOptions || !loading) return;
    let stale = false;
    loadOptions(resolution.id).then(
      result => { if (!stale) setOptions(result); },
      cause => { if (!stale) setOptionsError(cause instanceof Error ? cause.message : "계정과목을 불러오지 못했습니다."); },
    );
    return () => { stale = true; };
  }, [loadOptions, loading, resolution.id, attempt]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = buildCorrectionPreview(resolution, accountingReview, options, form);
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
      setError(cause instanceof Error ? cause.message : `${operation} 내용을 저장하지 못했어.`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="expense-correction-title" className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--color-cloud-veil)] p-5">
      <h3 className="text-lg font-black" id="expense-correction-title">{accountingReview ? "회계검토 중 보완" : "승인완료 문서 정정"}</h3>
      <form className={preview ? "hidden" : "mt-4 grid gap-4"} onSubmit={review}>
        {loadOptions ? (
          <div className="grid gap-2 rounded-lg border bg-white p-3 text-sm">
            {accountingReview && <p className="font-semibold">현재 계정 · {resolution.accountAllocations?.[0]?.accountTitle || resolution.representativeAccountTitle}　/　예산 · {resolution.budgetItem}</p>}
            {options?.options.length ? (
              <>
                <input type="hidden" name="classification" value={choice} />
                <label className="grid gap-1 font-bold">
                  {classificationLabel}
                  <button type="button" className={styles.trigger} aria-haspopup="dialog" onClick={() => picker.current?.showModal()}>
                    {selected ? [selected.accountName, selected.budgetName, selected.detailName].join(" · ") : keepClassification}
                  </button>
                </label>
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
              </>
            ) : options ? <p role="status">{options.blockedReason ?? "이 귀속연도에 선택할 수 있는 확정 계정·예산 연결이 없어."}</p>
              : <Button className="justify-self-start" disabled={loading} onClick={() => { setOptionsError(""); setAttempt(n => n + 1); }} type="button" variant="outline">{loading ? "계정 불러오는 중…" : optionsError ? "다시 조회" : "계정과목 정정"}</Button>}
            {accountingReview && !!options?.options.length && !selected && <p className="text-slate-600">품목명만 수정하면 계정과 예산은 그대로 유지됩니다.</p>}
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
            {optionsError ? <p className="text-red-700" role="alert">{optionsError}</p> : null}
          </div>
        ) : null}
        {items.length && (accountingReview || batch) ? (
          <details className="rounded-lg border p-3" open={accountingReview && items.length === 1 ? true : undefined}>
            <summary className="cursor-pointer text-sm font-bold">{accountingReview ? "지출 항목 보완" : "항목별 업무목적"}</summary>
            <div className="mt-3 grid gap-3">
              {items.map(item => <div className="grid gap-2 text-sm font-bold" key={item.id}>
                {accountingReview ? <label>{item.number}행 품목명<input className={fieldClass}
                  value={edited[item.id] ?? reviewItemName(resolution, item, options, selected)}
                  onChange={event => setEdited({ ...edited, [item.id]: event.target.value })}
                  maxLength={4000} name={`name:${item.id}`} /></label> : null}
                {batch ? <label>{item.number}행 · {item.name}<textarea className={fieldClass} defaultValue={item.purpose} maxLength={4000} name={`item:${item.id}`} rows={2} /></label> : null}
              </div>)}
            </div>
          </details>
        ) : null}
        <div className="grid gap-1 text-sm">
          <label className="font-bold" htmlFor="expense-correction-purpose">{purposeField.label}</label>
          <textarea aria-describedby="expense-correction-purpose-help" className={fieldClass} defaultValue={resolution.reason ?? ""} id="expense-correction-purpose" maxLength={purposeField.maxLength} name={purposeField.name} rows={4} />
          <p className="text-xs text-[var(--color-stone)]" id="expense-correction-purpose-help">무엇을 위해 지출했는지 적어주세요.</p>
        </div>
        <details className="rounded-lg border p-3" open={needsDetail || undefined}>
          <summary className="cursor-pointer text-sm font-bold">건명·내부메모 {operation}</summary>
          <div className="mt-3 grid gap-3">
            {needsDetail && <p className="text-sm text-amber-800">저장된 건명은 자동 생성되었습니다. 실제 지출 내용을 확인해 건명을 수정해 주세요.</p>}
            {additionalFields.map(({ name, label, maxLength }) => (
              <label className="grid gap-1 text-sm font-bold" key={name}>
                {label}
                {name === "subject"
                  ? <input className={fieldClass} defaultValue={needsDetail ? title : resolution[name] ?? ""} maxLength={maxLength} name={name} />
                  : <textarea className={fieldClass} defaultValue={resolution[name] ?? ""} maxLength={maxLength} name={name} rows={3} />}
              </label>
            ))}
          </div>
        </details>
        <label className="grid gap-1 text-sm font-bold">
          {operation} 사유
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
          {accountingReview && preview.input.patch.itemNames && !preview.input.patch.classification &&
            <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">품목명을 바꿔도 계정·예산은 유지됩니다. 계정 변경은 ‘다시 수정’에서 선택하세요.</p>}
          <p className="whitespace-pre-wrap text-sm"><strong>{operation} 사유</strong> {preview.input.reason}</p>
          <div className="flex justify-end gap-2">
            <Button disabled={saving} onClick={() => { setPreview(undefined); setError(""); }} type="button" variant="outline">다시 수정</Button>
            <Button disabled={saving} onClick={() => { void save(); }} type="button">{saving ? "저장 중" : `${operation} 저장`}</Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-3 text-sm font-semibold text-red-700" role="alert">{error}</p> : null}
    </section>
  );
}

export function ExpenseCorrectionChanges({ changes }: { changes: NonNullable<ManagedExpenseResolution["history"][number]["changes"]> }) {
  return (
    <dl className="grid gap-2 text-sm">
      {changes.map(({ label, before, after }, index) => (
        <div className="rounded-lg border bg-white p-3" key={`${label}:${index}`}>
          <dt className="font-bold">{label}</dt>
          <dd className="mt-1 grid gap-2 sm:grid-cols-2">
            <p className="whitespace-pre-wrap break-words"><strong>변경 전</strong> {before || "미입력"}</p>
            <p className="whitespace-pre-wrap break-words"><strong>변경 후</strong> {after || "미입력"}</p>
          </dd>
        </div>
      ))}
    </dl>
  );
}
