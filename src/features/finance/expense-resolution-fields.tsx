import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { AccountAllocation, BatchExpenseItem, BudgetProfile, BudgetSnapshot, ResolutionFormState, SingleExpenseItem } from "./expense-resolution-types";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import type { ExpenseBudgetRecommendation } from "./expense-budget-recommendation";
import { getExpenseSubjectPresentation, getExpensePurposeDraft } from "./expense-resolution-display";
import { isBudgetProfilePeriodKey } from "./budget-profile-lookup";
import { getExpenseBudgetLinkChoices } from "./expense-resolution-budget-link";
import { formatFinanceMonth } from "./expense-resolution-list";
import { projectAnnualExpenseBudget } from "./expense-resolution-budget-refresh";
import { expenseResolutionTypeOptions, formatExpenseResolutionAmount } from "./expense-resolution-data";

export { toNumber } from "./expense-resolution-calculations";
import { toNumber } from "./expense-resolution-calculations";

export const BudgetProfilesContext = createContext<Record<string, BudgetProfile>>({});

export const accountTitleOptions = [
  "운영비",
  "인건비",
  "사업추진비",
  "업무추진비",
  "임차료",
  "비품비",
  "소모품비",
  "통신비",
  "법무비",
  "세무자문료",
  "감정평가비",
  "업무대행비",
  "토지계약금",
  "토지중도금",
  "총회대관료",
  "인쇄비",
  "도서인쇄비",
  "현수막제작비",
  "음향장비임차료",
  "홈페이지관리비",
  "ERP개발비",
  "환불금",
  "기타",
];

export function DetailItem({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3 ${wide ? "md:col-span-2" : ""}`}>
      <p className="text-xs font-bold text-[var(--color-fog)]">{label}</p>
      <div className="mt-2 text-sm font-semibold leading-6 text-[var(--color-midnight-ink)]">{value}</div>
    </div>
  );
}

export function SingleExpenseItemsEditor({ items, onAdd, onChange, onDelete }: { items: SingleExpenseItem[]; onAdd: () => void; onChange: (id: string, key: keyof SingleExpenseItem, value: string) => void; onDelete: (id: string) => void }) {
  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--color-soft-border)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-sm font-black">품목/용역 내역</h3><p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">포함·직접 입력은 결제 단가, 별도는 공급 단가입니다. 과세와 면세가 섞인 경우 품목을 나눠 입력하세요.</p></div>
        <Button className="rounded-full" onClick={onAdd} type="button" variant="outline">품목 추가</Button>
      </div>
      <div className="mt-3 max-w-full overflow-x-auto">
        <table className="min-w-[1040px] w-full border-collapse text-sm">
          <thead className="bg-[var(--color-cloud-veil)] text-center"><tr>{["품목명", "수량", "단가", "금액 기준", "공급가액", "공제 구분", "부가세", "합계", "비고", "관리"].map((label) => <th className="border border-[var(--color-soft-border)] px-2 py-2 text-center" key={label}>{label}</th>)}</tr></thead>
          <tbody>{items.map((item, index) => <tr key={item.id}>
            <td className="border border-[var(--color-soft-border)] p-1"><input aria-label={`품목명 ${index + 1}`} className="h-9 w-full px-2" onChange={(event) => onChange(item.id, "itemName", event.target.value)} value={item.itemName} /></td>
            <td className="border border-[var(--color-soft-border)] p-1"><input aria-label={`수량 ${index + 1}`} className="h-9 w-20 px-2 text-right" min="0" onChange={(event) => onChange(item.id, "quantity", event.target.value)} type="number" value={item.quantity} /></td>
            <td className="border border-[var(--color-soft-border)] p-1"><input aria-label={`단가 ${index + 1}`} className="h-9 w-28 px-2 text-right" id={`expense-single-${item.id}-unit-price`} min="0" onChange={(event) => onChange(item.id, "unitPrice", event.target.value)} type="number" value={item.unitPrice} /></td>
            <td className="border p-1"><select aria-label={`금액 기준 ${index + 1}`} className="h-9 bg-white px-2" id={`expense-single-${item.id}-vat-mode`} value={item.vatMode ?? (item.taxCategory === "NO_VAT" ? "EXEMPT" : "EXCLUSIVE")} onChange={e => onChange(item.id, "vatMode", e.target.value)}>
              <option value="UNKNOWN">확인 필요</option><option value="INCLUDED">부가세 포함</option><option value="EXCLUSIVE">부가세 별도</option><option value="MANUAL">직접 입력</option><option value="EXEMPT">면세·부가세 없음</option>
            </select></td>
            <td className="border border-[var(--color-soft-border)] px-2 py-1 text-right">{formatExpenseResolutionAmount(item.supplyAmount)}</td>
            <td className="border border-[var(--color-soft-border)] p-1"><select aria-label={`세금구분 ${index + 1}`} className="h-9 w-full min-w-28 bg-white px-2" onChange={(event) => onChange(item.id, "taxCategory", event.target.value)} disabled={item.vatMode === "UNKNOWN" || item.vatMode === "EXEMPT"} value={item.taxCategory}><option value="PENDING">확인 필요</option><option value="TAXABLE">부가세 공제</option><option value="NON_DEDUCTIBLE">부가세 불공제</option><option value="NO_VAT">부가세 없음</option></select></td>
            <td className="border border-[var(--color-soft-border)] p-1"><input aria-label={`부가세 ${index + 1}`} className="h-9 w-24 px-2 text-right disabled:bg-[var(--color-cloud-veil)] disabled:text-[var(--color-stone)]" disabled={item.taxCategory === "NO_VAT" || (!!item.vatMode && item.vatMode !== "MANUAL")} id={`expense-single-${item.id}-vat`} max={item.vatMode === "MANUAL" ? item.totalAmount - 1 : undefined} min="0" onChange={(event) => onChange(item.id, "vatAmount", event.target.value)} type="number" value={item.vatAmount} /></td>
            <td className="border border-[var(--color-soft-border)] px-2 py-1 text-right font-bold">{formatExpenseResolutionAmount(item.totalAmount)}</td>
            <td className="border border-[var(--color-soft-border)] p-1"><input aria-label={`품목 비고 ${index + 1}`} className="h-9 w-full px-2" onChange={(event) => onChange(item.id, "memo", event.target.value)} value={item.memo} /></td>
            <td className="border border-[var(--color-soft-border)] p-1"><Button disabled={items.length === 1} onClick={() => onDelete(item.id)} type="button" variant="outline">삭제</Button></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

export function AccountAllocationEditor({ chartAccounts = [], allocations, allocationTotal, budgetRecommendation, onAdd, onChange, onDelete, totalAmount }: { chartAccounts?: string[]; allocations: AccountAllocation[]; allocationTotal: number; budgetRecommendation: ExpenseBudgetRecommendation | null; onAdd: () => void; onChange: (id: string, key: keyof AccountAllocation, value: string) => void; onDelete: (id: string) => void; totalAmount: number }) {
  const budgetProfiles = useContext(BudgetProfilesContext);
  const accountOptions = Array.from(new Set([
    ...chartAccounts,
    ...expenseResolutionTypeOptions,
    ...accountTitleOptions,
    ...allocations.map((allocation) => allocation.accountTitle),
  ].filter(Boolean)));
  const budgetItemOptions = Array.from(new Set([
    ...Object.keys(budgetProfiles).filter((key) => !isBudgetProfilePeriodKey(key)),
    budgetRecommendation?.budgetItem ?? "",
    ...allocations.map((allocation) => allocation.budgetItem),
  ].filter(Boolean)));
  const matches = Math.abs(allocationTotal - totalAmount) <= 0.5;
  const recommendationProfile = budgetRecommendation ? budgetProfiles[budgetRecommendation.budgetItem] : undefined;
  const annualRecommendation = recommendationProfile && projectAnnualExpenseBudget(recommendationProfile, totalAmount);
  const recommendationRemaining = recommendationProfile
    ? annualRecommendation?.remaining ?? (recommendationProfile.monthlyBudgetAmount - recommendationProfile.usedAmount
      - (recommendationProfile.reservedAmount ?? (recommendationProfile.pendingApprovalAmount + recommendationProfile.paymentWaitingAmount)) - totalAmount)
    : 0;
  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--color-soft-border)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-sm font-black">계정과목 분할</h3><p className={`mt-1 text-xs font-semibold ${matches ? "text-[var(--color-green-ink)]" : "text-[var(--color-tangerine)]"}`}>분할 합계 {formatExpenseResolutionAmount(allocationTotal)} / 총지급액 {formatExpenseResolutionAmount(totalAmount)}</p></div>
        <Button className="rounded-full" onClick={onAdd} type="button" variant="outline">계정과목 추가</Button>
      </div>
      {budgetRecommendation ? <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm">
        <div><p className="font-black text-[var(--color-deep-cobalt)]">추천 예산항목: {budgetRecommendation.budgetItem} · 신뢰도 {budgetRecommendation.confidence}</p><p className="mt-1 font-semibold text-[var(--color-stone)]">{budgetRecommendation.reason}</p>{recommendationProfile ? <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">{annualRecommendation ? "연간 예산" : "월 예산"} {formatExpenseResolutionAmount(annualRecommendation ? recommendationProfile.currentAnnualBudgetAmount : recommendationProfile.monthlyBudgetAmount)} · 이번 결의 {formatExpenseResolutionAmount(totalAmount)} · 결의 후 잔액 {formatExpenseResolutionAmount(recommendationRemaining)}</p> : null}</div>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[var(--color-green-ink)]">자동 적용됨</span>
      </div> : null}
      <div className="mt-3 grid gap-3">
        {allocations.map((allocation, index) => <div className="grid min-w-0 gap-2 rounded-lg bg-[var(--color-cloud-veil)] p-3 @lg:grid-cols-2 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px_minmax(0,1fr)_auto]" key={allocation.id}>
          <label className="grid min-w-0 gap-1 text-xs font-bold">계정과목<select aria-label={`분할 계정과목 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "accountTitle", event.target.value)} value={allocation.accountTitle}><option value="">선택</option>{accountOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">세부 예산항목<select aria-label={`분할 예산항목 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "budgetItem", event.target.value)} value={allocation.budgetItem}><option value="">선택</option>{budgetItemOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">분할금액<input aria-label={`분할금액 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2 text-right" min="0" onChange={(event) => onChange(allocation.id, "amount", event.target.value)} type="number" value={allocation.amount} /></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">적요<input aria-label={`분할 적요 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "description", event.target.value)} value={allocation.description} /></label>
          <Button className="self-end" disabled={allocations.length === 1} onClick={() => onDelete(allocation.id)} type="button" variant="outline">삭제</Button>
        </div>)}
      </div>
      {!matches ? <p className="mt-3 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-bold text-[var(--color-tangerine)]">계정과목 분할금액 합계를 총지급액과 일치시켜주세요.</p> : null}
    </section>
  );
}

export function QuestionChoiceGroup({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  options: Array<{ description?: string; label: string; value: string }>;
  value: string;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-black text-[var(--color-midnight-ink)]">{label}</legend>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              aria-label={option.label}
              aria-pressed={selected}
              className={`rounded-xl border px-4 py-3 text-left transition ${selected ? "border-[var(--color-deep-cobalt)] bg-white shadow-sm" : "border-[var(--color-soft-border)] bg-white/70 hover:bg-white"}`}
              key={option.value}
              onClick={() => onChange(option.value)}
              type="button"
            >
              <span className="block text-sm font-bold text-[var(--color-midnight-ink)]">{option.label}</span>
              {option.description ? <span className="mt-1 block text-xs font-semibold leading-5 text-[var(--color-stone)]">{option.description}</span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function FormSection({ children, layout = "default", title }: { children: ReactNode; layout?: "compact" | "default"; title: string }) {
  const gridClassName =
    layout === "compact"
      ? "grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 [&_label>span]:text-xs [&_label>span]:font-bold [&_label>span]:text-[var(--color-stone)] [&_select]:h-12 [&_select]:rounded-lg [&_select]:px-4 [&_select]:text-base [&_select]:font-bold [&_select]:text-[var(--color-midnight-ink)]"
      : "grid gap-3 @lg:grid-cols-2 [&_label>span]:text-xs [&_label>span]:font-bold [&_label>span]:text-[var(--color-stone)] [&_select]:h-12 [&_select]:rounded-lg [&_select]:px-4 [&_select]:text-base [&_select]:font-bold [&_select]:text-[var(--color-midnight-ink)]";

  return (
    <section className="rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4">
      <h3 className="mb-3 text-base font-bold">{title}</h3>
      <div className={gridClassName}>{children}</div>
    </section>
  );
}

export function CollapsibleFormSection({ children, defaultOpen = false, summary, title }: { children: ReactNode; defaultOpen?: boolean; summary: string; title: string }) {
  return (
    <details className="rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4" open={defaultOpen || undefined}>
      <summary className="cursor-pointer list-none">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-base font-bold">{title}</h3>
          <span className="text-right text-sm font-semibold text-[var(--color-stone)]">{summary}</span>
        </div>
      </summary>
      <div className="mt-3 grid gap-3 border-t border-[var(--color-soft-border)] pt-3 @lg:grid-cols-2 [&_label>span]:text-xs [&_label>span]:font-bold [&_label>span]:text-[var(--color-stone)] [&_select]:h-12 [&_select]:rounded-lg [&_select]:px-4 [&_select]:text-base [&_select]:font-bold [&_select]:text-[var(--color-midnight-ink)]">
        {children}
      </div>
    </details>
  );
}

const fieldLabelClassName = "text-xs font-bold text-[var(--color-stone)]";
const fieldWrapperClassName = "grid gap-1.5 text-sm font-semibold";
const fieldControlClassName =
  "h-12 rounded-lg border border-[var(--color-soft-border)] px-4 text-base font-bold text-[var(--color-midnight-ink)] placeholder:text-[var(--color-fog)] focus:border-[var(--color-sky-blue)] focus:outline-none focus:ring-2 focus:ring-[var(--color-morning-tint)]";

export function ExpenseBudgetLinkPanel({ budgetSnapshot, focusOnOpen, form, details, profiles, onLink, onReasonChange }: {
  budgetSnapshot: BudgetSnapshot;
  focusOnOpen?: boolean;
  form: ResolutionFormState;
  details: OperatingExpenseDetail[];
  profiles: Record<string, BudgetProfile>;
  onLink: (detail: OperatingExpenseDetail) => void;
  onReasonChange: (reason: string) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusOnOpen) return;
    const frame = requestAnimationFrame(() => panel.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusOnOpen]);
  const { budgetPeriod, resolutionType, accountAllocations, expenseDetailId } = form;
  const choices = useMemo(() => getExpenseBudgetLinkChoices(
    { budgetPeriod, resolutionType, accountAllocations, expenseDetailId }, details, profiles,
  ), [budgetPeriod, resolutionType, accountAllocations, expenseDetailId, details, profiles]);
  const selected = choices.find(({ detail }) => detail.id === form.expenseDetailId && detail.budgetItem === form.budgetItem);
  const first = choices[0];
  const recommended = choices.length === 1 && first.detail.status === "CONFIRMED" && first.profile.mappingStatus === "CONFIRMED" ? first : undefined;
  const overBudget = Boolean(selected && (budgetSnapshot.annualRemainingAmount ?? budgetSnapshot.remainingBudgetAmount) < 0);

  return (
    <section aria-labelledby="expense-budget-link-heading" className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-[var(--color-soft-border)] bg-white p-4 [&>label]:col-span-full" id="expense-budget-link" ref={panel} tabIndex={-1}>
      <div>
        <h3 className="text-sm font-black" id="expense-budget-link-heading">공식 예산 연결</h3>
        <p className="mt-1 text-sm">귀속월 {form.budgetPeriod ? formatFinanceMonth(form.budgetPeriod) : "확인 필요"} · 계정과목 {form.accountAllocations[0]?.accountTitle || "미지정"}</p>
      </div>
      {recommended ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
          <p className="min-w-0 break-words"><strong>{recommended.detail.name}</strong> · {recommended.detail.budgetItem.split(">").map((part) => part.trim()).join(" > ")} · 연간 승인예산 {formatExpenseResolutionAmount(recommended.profile.currentAnnualBudgetAmount)}</p>
          {selected ? <span role="status">선택됨 · 저장하면 반영돼.</span> : <Button onClick={() => onLink(recommended.detail)} size="sm" type="button" variant="outline">추천 예산 적용</Button>}
        </div>
      ) : choices.length > 0 ? (
        <label className="grid gap-1 text-sm font-bold">
          공식 예산 세부항목
          <select className="min-w-0 rounded-lg border px-3 py-2 font-normal" onChange={(event) => {
            const choice = choices.find(({ detail }) => detail.id === event.target.value);
            if (choice) onLink(choice.detail);
          }} value={selected?.detail.id ?? ""}>
            <option disabled value="">예산 세부항목 선택</option>
            {choices.map(({ detail, profile }) => <option key={detail.id} value={detail.id}>{detail.name} · {detail.budgetItem}{detail.status === "POLICY_REVIEW" || profile.mappingStatus === "POLICY_REVIEW" ? " · 정책 확인 필요" : ""}</option>)}
          </select>
        </label>
      ) : <p className="text-sm text-[var(--color-stone)]">금액·계정·예산에서 계정과 예산 항목을 확인해줘.</p>}
      {overBudget && budgetSnapshot.annualRemainingAmount !== undefined ? (
        <p className="text-sm font-semibold text-[var(--color-tangerine)]">
          연간 승인예산이 {formatExpenseResolutionAmount(-budgetSnapshot.annualRemainingAmount)} 부족해.{" "}
          <Link className="underline" href="/basic-info/approval">예산 조정</Link>이 반영되면 다시 확인해줘.
        </p>
      ) : null}
      {!selected || (overBudget && budgetSnapshot.annualRemainingAmount === undefined) || form.budgetOverReason ? (
        <TextareaInput description={overBudget ? "이 결의의 예산 초과 사유를 적어줘." : "공식 예산을 연결할 수 없는 지출의 실제 사유를 적어줘."} id="expense-budget-link-reason" label={overBudget ? "예산초과 사유" : "예산 외 집행 사유"} onChange={onReasonChange} value={form.budgetOverReason} />
      ) : null}
    </section>
  );
}

export function ExpenseResolutionBasicEditFields({ form, onReasonChange, onSubjectChange, onSingleItemChange, onAllocationChange, onBatchItemChange }: {
  form: ResolutionFormState;
  onReasonChange: (value: string) => void;
  onSubjectChange: (value: string) => void;
  onSingleItemChange: (id: string, key: keyof SingleExpenseItem, value: string) => void;
  onAllocationChange: (id: string, key: keyof AccountAllocation, value: string) => void;
  onBatchItemChange: (itemNo: number, key: keyof BatchExpenseItem, value: string) => void;
}) {
  const { title, suggestion, needsDetail } = getExpenseSubjectPresentation(form);
  const purposeDraft = getExpensePurposeDraft(form);
  return (
    <section aria-label="기본 수정" className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-[var(--color-soft-border)] bg-white p-4 sm:p-5 [&>label]:col-span-full">
      <h3 className="text-sm font-black">기본 수정</h3>
      {form.resolutionType === "BATCH" ? (
        form.batchItems.length > 0 && (
          <CollapsibleFormSection defaultOpen={form.batchItems.length === 1} summary={`${form.batchItems.length}개 항목`} title="항목별 기본 수정">
            {form.batchItems.map((item) => (
              <fieldset className="grid min-w-0 grid-cols-1 gap-2 [&>label]:col-span-full" key={item.id}>
                <legend className="text-xs font-bold">{item.itemNo}번 · {item.vendorName || "거래처 미입력"}</legend>
                <TextInput label={`${item.itemNo}번 품목명`} onChange={(value) => onBatchItemChange(item.itemNo, "itemTitle", value)} value={item.itemTitle} />
                <TextInput label={`${item.itemNo}번 내역 및 산출근거`} onChange={(value) => onBatchItemChange(item.itemNo, "description", value)} value={item.description} />
                <TextareaInput label={`${item.itemNo}번 업무목적`} onChange={(value) => onBatchItemChange(item.itemNo, "businessPurpose", value)} value={item.businessPurpose} />
              </fieldset>
            ))}
          </CollapsibleFormSection>
        )
      ) : (
        <>
          {form.singleItems.map((item, index) => (
            <TextInput key={item.id} label={form.singleItems.length === 1 ? "품목명" : `${index + 1}번 품목명`} onChange={(value) => onSingleItemChange(item.id, "itemName", value)} value={item.itemName} />
          ))}
          {form.accountAllocations.map((allocation, index) => (
            <TextInput key={allocation.id} label={form.accountAllocations.length === 1 ? "적요" : `${index + 1}번 적요 · ${allocation.accountTitle || "미지정"} · ${formatExpenseResolutionAmount(toNumber(allocation.amount))}`} onChange={(value) => onAllocationChange(allocation.id, "description", value)} value={allocation.description} />
          ))}
        </>
      )}
      <div className="min-w-0 space-y-1">
        <div className="flex justify-end">
          <Button disabled={!purposeDraft || purposeDraft === form.reason.trim()} onClick={() => onReasonChange(purposeDraft)} size="sm" type="button" variant="outline">업무목적 자동 작성</Button>
        </div>
        <TextareaInput description="무엇을 위해 지출했는지 적어주세요." id="expense-reason" label="업무목적" onChange={onReasonChange} value={form.reason} />
      </div>
      <TextInput id="expense-subject" label="건명 (필수)" maxLength={60} onChange={onSubjectChange} value={needsDetail ? title : form.subject} />
      {needsDetail && <p className="text-sm text-amber-800">자동 생성된 건명입니다. 실제 지출 내용을 확인해 건명에 적어 주세요.</p>}
      {suggestion && suggestion.length <= 60 && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <p className="min-w-0 break-words"><span className="font-bold">추천 건명</span> · {suggestion}</p>
        <Button onClick={() => onSubjectChange(suggestion)} size="sm" type="button" variant="outline">건명으로 적용</Button>
      </div>}
    </section>
  );
}

export function TextInput({
  id,
  label,
  maxLength,
  onChange,
  readOnly,
  type = "text",
  value,
}: {
  id?: string;
  label: string;
  maxLength?: number;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  type?: "date" | "number" | "text";
  value: string;
}) {
  return (
    <label className={fieldWrapperClassName}>
      <span className={fieldLabelClassName}>{label}</span>
      <input
        className={`${fieldControlClassName} ${readOnly ? "bg-[var(--color-cloud-veil)] text-[var(--color-deep-cobalt)]" : "bg-white"}`}
        id={id}
        maxLength={maxLength}
        onChange={(event) => onChange?.(event.target.value)}
        readOnly={readOnly}
        type={type}
        value={value}
      />
    </label>
  );
}

export function TextareaInput({ description, id, label, onChange, value }: { description?: string; id?: string; label: string; onChange: (value: string) => void; value: string }) {
  const descriptionId = description && id ? `${id}-description` : undefined;
  const labelId = descriptionId ? `${id}-label` : undefined;
  return (
    <label className={`${fieldWrapperClassName} min-w-0 md:col-span-2`}>
      <span className={fieldLabelClassName} id={labelId}>{label}</span>
      <textarea
        aria-describedby={descriptionId}
        aria-labelledby={labelId}
        id={id}
        className="min-h-28 w-full min-w-0 resize-y rounded-lg border border-[var(--color-soft-border)] bg-white px-4 py-3 text-base font-semibold leading-6 text-[var(--color-midnight-ink)] placeholder:text-[var(--color-fog)] focus:border-[var(--color-sky-blue)] focus:outline-none focus:ring-2 focus:ring-[var(--color-morning-tint)]"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      />
      {description ? <span className="text-xs font-normal text-[var(--color-stone)]" id={descriptionId}>{description}</span> : null}
    </label>
  );
}

export function BudgetRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-[var(--color-cloud-veil)] px-3 py-2">
      <span className="font-semibold text-[var(--color-stone)]">{label}</span>
      <span className="text-right font-bold text-[var(--color-midnight-ink)]">{value}</span>
    </div>
  );
}

export function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
      <p className="text-sm font-semibold text-[var(--color-stone)]">{label}</p>
      <p className="mt-3 text-2xl font-bold">{value}</p>
    </div>
  );
}

export function OcrValue({ confirmed = false, label, value }: { confirmed?: boolean; label: string; value: string }) {
  const missing = value === "-";
  const status = missing ? "인식 안 됨" : confirmed ? "사용자 확인" : "자동입력 · 확인 필요";
  return (
    <div>
      <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-[var(--color-stone)]">{label}</p><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${missing ? "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]" : confirmed ? "bg-[var(--color-sprout)] text-[var(--color-green-ink)]" : "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]"}`}>{status}</span></div>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}
