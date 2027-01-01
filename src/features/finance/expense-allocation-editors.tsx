import { useContext } from "react";
import { Button } from "@/components/ui/button";
import type { AccountAllocation, SingleExpenseItem } from "./expense-resolution-types";
import type { ExpenseBudgetRecommendation } from "./expense-budget-recommendation";
import { isBudgetProfilePeriodKey } from "./budget-profile-lookup";
import { projectAnnualExpenseBudget } from "./expense-resolution-budget-refresh";
import { expenseResolutionTypeOptions, formatExpenseResolutionAmount } from "./expense-resolution-data";
import { accountTitleOptions, BudgetProfilesContext } from "./expense-resolution-fields";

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

export function AccountAllocationEditor({ loading, chartAccounts = [], allocations, allocationTotal, budgetRecommendation, onAdd, onChange, onDelete, totalAmount }: { loading?: boolean; chartAccounts?: string[]; allocations: AccountAllocation[]; allocationTotal: number; budgetRecommendation: ExpenseBudgetRecommendation | null; onAdd: () => void; onChange: (id: string, key: keyof AccountAllocation, value: string) => void; onDelete: (id: string) => void; totalAmount: number }) {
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
      <p className="mt-2 text-xs text-slate-600">계정과목을 선택하면 연결된 예산이 자동으로 채워집니다.</p>
      {budgetRecommendation ? <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm">
        <div><p className="font-black text-[var(--color-deep-cobalt)]">추천 예산항목: {budgetRecommendation.budgetItem} · 신뢰도 {budgetRecommendation.confidence}</p><p className="mt-1 font-semibold text-[var(--color-stone)]">{budgetRecommendation.reason}</p>{recommendationProfile ? <p className="mt-1 text-xs font-semibold text-[var(--color-stone)]">{annualRecommendation ? "연간 예산" : "월 예산"} {formatExpenseResolutionAmount(annualRecommendation ? recommendationProfile.currentAnnualBudgetAmount : recommendationProfile.monthlyBudgetAmount)} · 이번 결의 {formatExpenseResolutionAmount(totalAmount)} · 결의 후 잔액 {formatExpenseResolutionAmount(recommendationRemaining)}</p> : null}</div>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[var(--color-green-ink)]">자동 적용됨</span>
      </div> : null}
      <div className="mt-3 grid gap-3">
        {allocations.map((allocation, index) => <div className="grid min-w-0 gap-2 rounded-lg bg-[var(--color-cloud-veil)] p-3 @lg:grid-cols-2 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px_minmax(0,1fr)_auto]" key={allocation.id}>
          <label className="grid min-w-0 gap-1 text-xs font-bold">계정과목<select disabled={loading} aria-label={`분할 계정과목 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "accountTitle", event.target.value)} value={allocation.accountTitle}><option value="">선택</option>{accountOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">세부 예산항목<select disabled={allocation.accountTitle === "급여"} aria-label={`분할 예산항목 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "budgetItem", event.target.value)} value={allocation.budgetItem}><option value="">선택</option>{budgetItemOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">분할금액<input aria-label={`분할금액 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2 text-right" min="0" onChange={(event) => onChange(allocation.id, "amount", event.target.value)} type="number" value={allocation.amount} /></label>
          <label className="grid min-w-0 gap-1 text-xs font-bold">적요<input aria-label={`분할 적요 ${index + 1}`} className="h-9 min-w-0 w-full bg-white px-2" onChange={(event) => onChange(allocation.id, "description", event.target.value)} value={allocation.description} /></label>
          <Button className="self-end" disabled={allocations.length === 1} onClick={() => onDelete(allocation.id)} type="button" variant="outline">삭제</Button>
        </div>)}
      </div>
      {!matches ? <p className="mt-3 rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-bold text-[var(--color-tangerine)]">계정과목 분할금액 합계를 총지급액과 일치시켜주세요.</p> : null}
    </section>
  );
}
