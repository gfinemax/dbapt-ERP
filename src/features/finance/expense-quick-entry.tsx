"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { OutingPicker } from "@/features/attendance/outing-picker";
import { Button } from "@/components/ui/button";
import { vendorForEntry } from "./vendor-classification";
import { applyPurpose, classifyExpense, previousClassifications, purposes } from "./expense-entry-assistant";
import { ExpenseProjectSelect } from "./expense-project-select";
import { projectYear, standardProject } from "./expense-project";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { BudgetSnapshot, ResolutionFormState } from "./expense-resolution-types";
import { approvalSkipReasons, transactionEvidenceTypeOptions } from "./expense-resolution-options";
import { withdrawalDetailAccount } from "./expense-withdrawal-draft";

const field = "mt-1 block h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 font-medium";
const chip = "rounded-lg border bg-white px-3 py-2 text-sm font-semibold hover:bg-blue-50 aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800";
const money = (value: number) => value.toLocaleString("ko-KR") + "원";
type Common = {
  form: ResolutionFormState;
  options: ExpenseResolutionFormOptions;
  favoriteKey: string;
  replace: (form: ResolutionFormState) => void;
};

function readFavorites(key: string): string[] {
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(values)) return values;
  } catch { /* Browser preferences are optional. */ }
  return ["직원 식대", "사무용품", "교통비", "통신비"];
}

export function ExpensePurposes({ form, options, favoriteKey, replace }: Common) {
  const [favorites, setFavorites] = useState(() => readFavorites(favoriteKey));
  const [customize, setCustomize] = useState(false);
  const match = vendorForEntry(options, form.vendorName, [form.subject, form.reason, form.memo].join(" "), form.budgetPeriod);
  const previous = previousClassifications(form.vendorName, options);
  return <section className="grid gap-2">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold">지출 목적</h3>
      <button className="text-xs font-bold text-blue-800 underline" type="button" onClick={() => setCustomize(!customize)}>
        {customize ? "편집 완료" : "즐겨찾기 편집"}</button>
    </div>
    {customize ? <div className="flex flex-wrap gap-2">
      {purposes.map(([label]) => <button type="button" key={label} className={chip} aria-pressed={favorites.includes(label)}
        onClick={() => {
          const next = favorites.includes(label) ? favorites.filter(f => f !== label) : [...favorites, label];
          setFavorites(next);
          try { localStorage.setItem(favoriteKey, JSON.stringify(next)); } catch { /* in memory only */ }
        }}><Star className="mr-1 inline size-3" fill={favorites.includes(label) ? "currentColor" : "none"} />{label}</button>)}
    </div> : <div className="flex flex-wrap gap-2">
      {purposes.filter(([label]) => favorites.includes(label)).map(p =>
        <button type="button" key={p[0]} className={chip} onClick={() => replace(applyPurpose(form, p, options.expenseDetails))}>{p[0]}</button>)}
      <select aria-label="전체 지출 목적" className={chip + " min-w-0"} value=""
        onChange={e => {
          const p = purposes.find(p => p[0] === e.target.value);
          if (p) replace(applyPurpose(form, p, options.expenseDetails));
        }}>
        <option value="" disabled>전체 목적</option>
        {purposes.map(([label]) => <option key={label}>{label}</option>)}
      </select>
    </div>}
    <p className="text-xs font-medium text-slate-600">목적을 선택하면 건명과 사유를 새로 채웁니다. 실제 사용 내역에 맞게 수정하세요.</p>
    {match?.detail && match.choice && <button type="button" className={chip + " text-left text-blue-900"}
      onClick={() => replace(classifyExpense(form, match.detail, match.choice?.accountTitle))}>
      {match.reason} · {match.choice.accountTitle} · {match.choice.name} {form.expenseDetailId === match.detail.id ? "적용됨" : "적용"}
    </button>}
    {previous.length > 0 && <div className="grid gap-1 rounded-lg bg-blue-50 p-3">
      <b className="text-xs">같은 거래처의 승인 내역에서 분류 가져오기</b>
      {previous.map(row => {
        const project = standardProject(row.projectName || "", projectYear(form)) || row.projectName;
        return <button key={row.id} className="text-left text-sm text-blue-900 underline" type="button"
          onClick={() => replace({ ...classifyExpense(form, row.detail, row.accountTitle), projectName: project || form.projectName })}>
          {[row.detail.name, row.detail.accountTitle || row.accountTitle, project].filter(Boolean).join(" · ")}
        </button>;
      })}
    </div>}
  </section>;
}

export function ExpenseQuickEntry({ form, options, favoriteKey, replace, onChange, source, onAmount, onAttach,
  onRemove, onOpen, uploadError, amount, budget, official, error, approvalLine, openGeneral, busy, locked, automatic }: Common & {
  onChange: <K extends keyof ResolutionFormState>(key: K, value: ResolutionFormState[K]) => void;
  source: (value: string) => void; onAmount: (amount: string) => void;
  onAttach: (files: File[]) => void; onRemove: (id: string) => void; onOpen: (path: string) => void;
  uploadError: string; amount: number; budget: BudgetSnapshot; official: boolean; error: string;
  approvalLine: string; openGeneral: () => void; busy: boolean; locked: boolean; automatic: boolean;
}) {
  const bank = form.expenseKind === "BANK_POST_APPROVAL";
  const card = Boolean(form.cardTransactionId);
  const manual = !bank && !card;
  const details = options.expenseDetails.filter(d => d.status === "CONFIRMED");
  const remaining = budget.annualRemainingAmount ?? budget.remainingBudgetAmount;
  const allocation = form.accountAllocations[0];
  const pending = [
    !form.vendorName.trim() && "거래처", !form.plannedPaymentDate && "거래일", amount <= 0 && "금액",
    !form.subject.trim() && "건명", !form.reason.trim() && "지출사유",
    manual && (!form.paymentAccountNo.trim() || !form.accountHolder.trim() || !form.paymentBank.trim()) && "지급계좌",
    !form.evidenceFiles.length && !form.missingEvidenceReason.trim() && "증빙",
    !official && "공식 예산", official && remaining < 0 && "예산 부족", !form.projectName && "프로젝트", !form.approvalSkipReason && "기안 근거",
    bank && !form.postApprovalReason.trim() && "사후결의 사유",
  ].filter(Boolean);
  return <fieldset className="grid min-w-0 gap-4 p-4 text-sm font-semibold sm:p-5" disabled={busy}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-bold">간편 지출결의</h3>
      <Button size="sm" type="button" variant="outline" onClick={openGeneral}>일반 작성으로 전환</Button>
    </div>
    {!locked && <label className="min-w-0">거래 불러오기
      <select className={field} value={bank ? "bank:" + form.bankTransactionId : card ? "card:" + form.cardTransactionId : ""}
        onChange={e => source(e.target.value)}>
        <option value="">지급 예정 · 직접 입력 또는 영수증 인식</option>
        <optgroup label="미연결 통장 출금">
          {options.bankTransactions.filter(t => !t.linkedResolutionId && t.withdrawalAmount > 0).map(t =>
            <option key={t.id} value={"bank:" + t.id}>{t.sourceTransactionDate || t.transactedAt.slice(0, 10)} · {t.counterparty || t.description} · {money(t.withdrawalAmount)}</option>)}
        </optgroup>
        <optgroup label="미결의 법인카드">
          {options.cardTransactions.map(t => <option key={t.id} value={"card:" + t.id}>{t.approvedAt.slice(0, 10)} · {t.merchantName} · {money(t.amount)}</option>)}
        </optgroup>
      </select>
    </label>}
    {manual ? <div className="grid min-w-0 gap-3 @sm:grid-cols-2">
      <label>거래처명<input className={field} value={form.vendorName} onChange={e => onChange("vendorName", e.target.value)} /></label>
      <label>지급예정일<input className={field} type="date" value={form.plannedPaymentDate}
        onChange={e => { onChange("plannedPaymentDate", e.target.value); onChange("accountingDate", e.target.value); onChange("budgetPeriod", e.target.value.slice(0, 7)); }} /></label>
      <label>총지급액 (원)<input className={field} type="number" min={0} value={amount || ""} disabled={form.singleItems.length !== 1} onChange={e => onAmount(e.target.value)} /></label>
      <details className="@sm:col-span-2 rounded-lg border p-3"><summary className="cursor-pointer">지급계좌 · {form.paymentBank && form.paymentAccountNo && form.accountHolder ? form.paymentBank + " " + form.accountHolder : "입력 필요"}</summary>
      <div className="mt-3 grid gap-2 @sm:grid-cols-2">
      <label>은행<input className={field} value={form.paymentBank} onChange={e => onChange("paymentBank", e.target.value)} /></label>
      <label>지급계좌<input className={field} value={form.paymentAccountNo} onChange={e => onChange("paymentAccountNo", e.target.value)} /></label>
      <label>예금주<input className={field} value={form.accountHolder} onChange={e => onChange("accountHolder", e.target.value)} /></label>
      </div></details>
    </div> : <div className="rounded-xl bg-slate-100 p-3">
      <div className="flex flex-wrap justify-between gap-2 text-lg font-bold"><span>{form.vendorName}</span><span>{money(amount)}</span></div>
      <p className="mt-1 text-xs text-slate-600">{form.actualExpenseDate} · {bank ? "통장 출금" : "법인카드"} 연결 완료 · 추가 지급 없음</p>
      {bank && <label className="mt-2 block">결제수단
        <select className={field} value={form.bankPaymentLabel ?? ""} onChange={e => onChange("bankPaymentLabel", e.target.value || undefined)}>
          <option value="">통장 출금</option>
          {["체크카드(즉시출금)", "캐시카드(즉시출금)", "계좌이체"].map(m => <option key={m}>{m}</option>)}
        </select></label>}
    </div>}
    {form.accountAllocations.length === 1 && <ExpensePurposes {...{ form, options, favoriteKey, replace }} />}
    <label>건명<input className={field} maxLength={60} value={form.subject} onChange={e => onChange("subject", e.target.value)} /></label>
    <label>지출사유<textarea className={field + " h-auto py-2"} rows={2} value={form.reason} onChange={e => onChange("reason", e.target.value)} /></label>
    <OutingPicker key={form.actualExpenseDate || form.plannedPaymentDate} day={form.actualExpenseDate || form.plannedPaymentDate} value={form.reason} apply={value=>onChange("reason",value)}/>
    {bank && <label>사후결의 사유<input className={field} value={form.postApprovalReason} onChange={e => onChange("postApprovalReason", e.target.value)} /></label>}
    <section className="grid gap-2 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><b>증빙자료</b>
        <select aria-label="증빙 종류" className={chip} value={form.evidenceType} onChange={e => onChange("evidenceType", e.target.value as ResolutionFormState["evidenceType"])}>
          {transactionEvidenceTypeOptions.map(t => <option key={t}>{t}</option>)}
        </select>
      </div>
      <input type="file" aria-label="증빙 첨부" className="w-full text-xs file:mr-2 file:rounded-lg file:border file:p-2" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv"
        onChange={e => { if (e.target.files?.length) onAttach(Array.from(e.target.files)); e.target.value = ""; }} />
      {manual && !form.evidenceFiles.length && <label className="text-xs">
        <input type="checkbox" checked={form.inputMethod === "EVIDENCE_OCR"} onChange={e => onChange("inputMethod", e.target.checked ? "EVIDENCE_OCR" : "MANUAL")} /> 영수증에서 거래처·날짜·금액 자동입력</label>}
      {form.evidenceFiles.map(f => <div key={f.id} className="flex justify-between gap-2">
        <button type="button" className="break-all text-left underline" onClick={() => onOpen(f.storagePath)}>{f.fileName}</button>
        <button type="button" onClick={() => onRemove(f.id)}>삭제</button></div>)}
      {uploadError && <p role="alert" className="text-red-800">{uploadError}</p>}
      {!form.evidenceFiles.length && form.missingEvidenceReason && <p>{form.missingEvidenceReason}</p>}
      {bank && !form.evidenceFiles.length && <label><input type="checkbox" checked={form.evidenceStatus === "ALTERNATIVE"}
        onChange={e => {
          onChange("evidenceStatus", e.target.checked ? "ALTERNATIVE" : "GENERAL");
          onChange("missingEvidenceReason", e.target.checked ? "연결된 통장 출금내역으로 지급 사실 확인" : "");
        }} /> 연결된 통장 출금내역을 대체증빙으로 사용</label>}
    </section>
    <details className="rounded-xl border p-3" open={!official || !form.projectName || !form.approvalSkipReason}>
      <summary className="cursor-pointer leading-6">{automatic ? "운영비 자동 설정" : "분류 및 결재 설정"} · 수정
        <span className="block text-xs font-medium text-slate-700">{[form.budgetItem || "예산 선택 필요", allocation?.accountTitle, form.projectName, form.approvalSkipReason].filter(Boolean).join(" · ")}</span>
        <span className="block text-xs text-slate-600">{form.author} → {approvalLine}</span>
      </summary>
      <div className="mt-3 grid gap-3">
        <label>계정과목 · 예산항목<select className={field} value={form.expenseDetailId}
          disabled={form.accountAllocations.length !== 1}
          onChange={e => replace(classifyExpense(form, details.find(d => d.id === e.target.value)))}>
          <option value="">등록된 운영비 항목 선택</option>
          {details.map(d => <option key={d.id} value={d.id}>{d.name} · {withdrawalDetailAccount(d)} · {d.budgetItem}</option>)}
        </select></label>
        <ExpenseProjectSelect year={projectYear(form)} value={form.projectName} className={field} placeholder="프로젝트 선택" onChange={v => onChange("projectName", v)} />
        <label>기안 생략 사유<select className={field} value={form.approvalSkipReason} onChange={e => onChange("approvalSkipReason", e.target.value)}>
          <option value="">근거 선택</option>{approvalSkipReasons.map(r => <option key={r}>{r}</option>)}
        </select></label>
        <label>회계 귀속일<input className={field} type="date" value={form.accountingDate} onChange={e => onChange("accountingDate", e.target.value)} /></label>
      </div>
    </details>
    {official && <div className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 p-3">
      <span>{budget.annualRemainingAmount === undefined ? "월 예산 " + money(budget.monthlyBudgetAmount) : "연 예산 " + money(budget.currentAnnualBudgetAmount)}</span>
      <strong className={remaining < 0 ? "text-red-800" : "text-emerald-800"}>{remaining < 0 ? "예산 부족 " + money(-remaining) : "집행 후 잔액 " + money(remaining)}</strong>
      {remaining < 0 && <p className="w-full text-xs text-red-800">예산변경 승인 후 잔액을 다시 확인하세요. {bank && "초안을 저장하면 처리할 일에서 예산 조정안을 검토할 수 있습니다."}</p>}
    </div>}
    <div role="status" className={pending.length || error ? "text-amber-900" : "text-emerald-800"}>
      {pending.length > 0 && <p>확인할 항목 {pending.length}개 · {pending.join(" / ")}</p>}
      {error ? <p className="mt-1 text-xs font-medium">{error}</p> : !pending.length && "작성 완료 · 결재 상신이 가능합니다."}
    </div>
  </fieldset>;
}
