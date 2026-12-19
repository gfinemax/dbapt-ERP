"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { ExpenseCorrectionInput, ExpenseCorrectionOptions } from "./expense-resolution-correction";
import { additionalFields, buildCorrectionPreview, correctionItems, purposeField } from "./expense-resolution-correction";
import type { ManagedExpenseResolution } from "./expense-resolution-page";

const fieldClass = "w-full rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 font-normal";

export function ExpenseResolutionCorrectionForm({ resolution, loadOptions, onSave, onClose, accountingReview = false }: {
  resolution: ManagedExpenseResolution;
  accountingReview?: boolean;
  loadOptions?: (id: string) => Promise<ExpenseCorrectionOptions>;
  onSave: (input: ExpenseCorrectionInput) => Promise<void>;
  onClose: () => void;
}) {
  const [options, setOptions] = useState<ExpenseCorrectionOptions>();
  const [choice, setChoice] = useState("");
  const [edited, setEdited] = useState<Record<string, string>>({});
  const selected = options?.options[Number(choice) - 1];
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [preview, setPreview] = useState<{ input: ExpenseCorrectionInput; changes: { label: string; before: string; after: string }[] }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const operation = accountingReview ? "보완" : "정정";
  const batch = resolution.resolutionType === "BATCH";
  const items = correctionItems(resolution);

  async function loadAccounts() {
    if (!loadOptions || optionsLoading) return;
    setOptionsLoading(true);
    setOptionsError("");
    try {
      setOptions(await loadOptions(resolution.id));
    } catch (cause) {
      setOptionsError(cause instanceof Error ? cause.message : "계정과목을 불러오지 못했어.");
    } finally {
      setOptionsLoading(false);
    }
  }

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
        {items.length && (accountingReview || batch) ? (
          <details className="rounded-lg border p-3" open={accountingReview && items.length === 1 ? true : undefined}>
            <summary className="cursor-pointer text-sm font-bold">{accountingReview ? "지출 항목 보완" : "항목별 업무목적"}</summary>
            <div className="mt-3 grid gap-3">
              {items.map(item => <div className="grid gap-2 text-sm font-bold" key={item.id}>
                {accountingReview ? <label>{item.number}행 품목명<input className={fieldClass}
                  value={edited[item.id] ?? selected?.itemNames?.[item.id] ?? item.name}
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
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-bold">건명·내부메모 {operation}</summary>
          <div className="mt-3 grid gap-3">
            {additionalFields.map(({ name, label, maxLength }) => (
              <label className="grid gap-1 text-sm font-bold" key={name}>
                {label}
                {name === "subject"
                  ? <input className={fieldClass} defaultValue={resolution[name] ?? ""} maxLength={maxLength} name={name} />
                  : <textarea className={fieldClass} defaultValue={resolution[name] ?? ""} maxLength={maxLength} name={name} rows={3} />}
              </label>
            ))}
          </div>
        </details>
        {loadOptions ? (
          <div className="grid gap-2 text-sm">
            {options?.options.length ? (
              <label className="grid gap-1 font-bold">
                계정과목 · 예산 · 세부항목
                <select className={fieldClass} value={choice} onChange={event => setChoice(event.target.value)} name="classification">
                  <option value="">기존 분류 유지</option>
                  {options.options.map((option, index) => (
                    <option key={`${option.accountId}:${option.detailId}`} value={index + 1}>
                      {option.accountName} · {option.budgetName} · {option.detailName}
                    </option>
                  ))}
                </select>
              </label>
            ) : options ? <p role="status">{options.blockedReason ?? "이 귀속연도에 선택할 수 있는 확정 계정·예산 연결이 없어."}</p>
              : <Button className="justify-self-start" disabled={optionsLoading} onClick={() => { void loadAccounts(); }} type="button" variant="outline">{optionsLoading ? "불러오는 중" : accountingReview ? "계정과목·예산 보완" : "계정과목 정정"}</Button>}
            {selected && options?.bank && <p className="rounded-lg bg-blue-50 p-3 text-slate-800">
              연결된 출금 1건만 반영 · {options.bank.amount.toLocaleString("ko-KR")}원<br />
              통장 계정 {options.bank.name} → {selected.accountName} · 최종 승인 시 전표 차변에 반영
            </p>}
            {optionsError ? <p className="text-red-700" role="alert">{optionsError}</p> : null}
          </div>
        ) : null}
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
