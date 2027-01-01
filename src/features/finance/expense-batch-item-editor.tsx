import { useContext, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { isBudgetProfilePeriodKey } from "./budget-profile-lookup";
import { expenseResolutionTypeOptions, formatExpenseResolutionAmount } from "./expense-resolution-data";
import { BudgetProfilesContext, SummaryTile } from "./expense-resolution-fields";
import { Badge } from "./expense-resolution-rows";
import { batchEvidenceTypeOptions } from "./expense-resolution-options";
import { getBudgetOverLabel, type summarizeBatchItems } from "./expense-resolution-calculations";
import type { BatchExpenseItem } from "./expense-resolution-types";

const expenseHintClass = "text-xs font-bold text-[var(--color-stone)]";

export default function BatchExpenseItemsSection({
  loading, onReady,
  accounts,
  batchSummary,
  items,
  onAddBatchItem,
  onAttachBatchEvidence,
  onBatchItemChange,
  onCopyBatchItem,
  onDeleteBatchItem,
  onReviewBatchBudget,
  showBusinessPurpose,
}: {
  loading?: boolean;
  onReady?: () => void;
  batchSummary: ReturnType<typeof summarizeBatchItems>;
  accounts: string[];
  items: BatchExpenseItem[];
  onAddBatchItem: () => void;
  onAttachBatchEvidence: (itemNo: number, file: File) => void | Promise<void>;
  onBatchItemChange: (itemNo: number, key: keyof BatchExpenseItem, value: string) => void;
  onCopyBatchItem: (itemNo: number) => void;
  onDeleteBatchItem: (itemNo: number) => void;
  onReviewBatchBudget: (itemNo: number) => void;
  showBusinessPurpose: boolean;
}) {
  useEffect(() => { onReady?.(); }, [onReady]);
  const budgetProfiles = useContext(BudgetProfilesContext);
  const batchBudgetItemOptions = Object.keys(budgetProfiles).filter((key) => !isBudgetProfilePeriodKey(key));

  function batchField<K extends keyof BatchExpenseItem>(item: BatchExpenseItem, key: K, label: string) {
    return {
      label,
      ariaLabel: `${item.itemNo}행 ${label}`,
      id: `expense-batch-${item.id}-${key}`,
      value: item[key],
      onChange: (value: string) => onBatchItemChange(item.itemNo, key, value),
    };
  }

  return (
    <section className="rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold">세부 지출내역</h3>
          <p className="mt-1 text-sm text-[var(--color-stone)]">계정항목을 고르면 해당 행의 예산항목과 잔액이 자동으로 갱신됩니다.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {batchSummary.overBudgetItemCount > 0 ? <span className="rounded-full bg-[var(--color-sunset-soft)] px-3 py-1.5 text-xs font-bold text-[var(--color-tangerine)]">예산초과 항목 포함</span> : null}
          <Button className="rounded-full" onClick={onAddBatchItem} size="sm" type="button" variant="outline">
            행 추가
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 rounded-xl border border-[var(--color-soft-border)] bg-white p-4 @3xl:grid-cols-5">
        <SummaryTile label="전체 항목 수" value={`${batchSummary.itemCount}건`} />
        <SummaryTile label="정상 항목 수" value={`${batchSummary.itemCount - batchSummary.overBudgetItemCount}건`} />
        <SummaryTile label="예산초과 항목 수" value={getBudgetOverLabel(batchSummary.overBudgetItemCount)} />
        <SummaryTile label="총 결의금액" value={formatExpenseResolutionAmount(batchSummary.totalAmount)} />
        <SummaryTile label="총 예산초과금액" value={formatExpenseResolutionAmount(batchSummary.totalOverBudgetAmount)} />
      </div>

      <div className="mt-4 grid gap-3">
        {items.map((item) => (
          <section
            aria-label={`${item.itemNo}행 세부 지출항목`}
            className={`rounded-xl border border-[var(--color-soft-border)] bg-white p-4 ${item.budgetStatus === "OVER_BUDGET" ? "shadow-[inset_4px_0_0_var(--color-tangerine)]" : ""}`}
            key={item.id}
            role="group"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-base font-bold">{item.itemNo}번 항목</p>
                  <Badge value={item.budgetStatus === "OVER_BUDGET" ? "예산초과" : "정상"} />
                </div>
                <p className="mt-1 text-sm font-semibold text-[var(--color-stone)]">
                  {item.vendorName || "거래처 미입력"} · {item.accountTitle || "계정항목 미입력"} · 합계 {formatExpenseResolutionAmount(item.totalAmount)}
                </p>
              </div>
              <div className="text-right text-sm font-semibold text-[var(--color-stone)]">
                <p>잔여 {formatExpenseResolutionAmount(item.remainingBudget)}</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 @lg:grid-cols-2 @5xl:grid-cols-4">
              <BatchInput {...batchField(item, "expenseDate", "지출예정일")} type="date" />
              <BatchInput {...batchField(item, "vendorName", "거래처")} />
              <BatchInput {...batchField(item, "actualSpender", "실제 지출자")} />
              <BatchSelect {...batchField(item, "accountTitle", "계정항목")} disabled={loading} options={accounts} />
              <BatchSelect {...batchField(item, "paymentStatus", "지급상태")} options={["지급전", "지급대기", "지급완료", "보류"]} />
              <BatchSelect {...batchField(item, "expenseType", "지출구분")} options={expenseResolutionTypeOptions} />
              <BatchSelect {...batchField(item, "budgetItem", "예산항목")} options={batchBudgetItemOptions} />
              <BatchInput {...batchField(item, "itemTitle", "지출항목명")} />
              <BatchSelect {...batchField(item, "paymentMethod", "지급방법")} options={["계좌이체", "카드결제", "현금", "기타"]} />
              <BatchInput {...batchField(item, "description", "내역 및 산출근거")} className="@5xl:col-span-2" />
              {showBusinessPurpose ? <BatchInput {...batchField(item, "businessPurpose", "업무목적")} className="@5xl:col-span-2" /> : null}
              <BatchInput {...batchField(item, "supplyAmount", "공급가액")} type="number" />
              <BatchInput {...batchField(item, "vatAmount", "부가세")} type="number" />
              <BatchSelect {...batchField(item, "evidenceType", "증빙유형")} options={batchEvidenceTypeOptions} />
              <BatchSelect {...batchField(item, "evidenceStatus", "증빙상태")} options={["QUALIFIED", "GENERAL", "ALTERNATIVE", "DEFICIENT", "NONE"]} />
              <BatchInput {...batchField(item, "evidenceFileName", "증빙파일명")} className="@5xl:col-span-2" />
              <div className="rounded-lg border border-[var(--color-soft-border)] bg-[var(--color-cloud-veil)] px-4 py-3">
                <p className={expenseHintClass}>합계</p>
                <p className="mt-2 text-lg font-bold">{formatExpenseResolutionAmount(item.totalAmount)}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--color-soft-border)] pt-3">
              <button className="rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-stone)]" onClick={() => onCopyBatchItem(item.itemNo)} type="button">
                {item.itemNo}행 행 복사
              </button>
              <button className="rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-tangerine)]" onClick={() => onDeleteBatchItem(item.itemNo)} type="button">
                {item.itemNo}행 행 삭제
              </button>
              <label className="cursor-pointer rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-deep-cobalt)]">
                {item.itemNo}행 실제 증빙첨부
                <input accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void onAttachBatchEvidence(item.itemNo, file); event.target.value = ""; }} type="file" />
              </label>
              <button className="rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-green-ink)]" onClick={() => onReviewBatchBudget(item.itemNo)} type="button">
                {item.itemNo}행 예산검토
              </button>
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function BatchInput({
  ariaLabel,
  className = "",
  id,
  label,
  onChange,
  type = "text",
  value,
}: {
  ariaLabel: string;
  className?: string;
  id: string;
  label: string;
  onChange: (value: string) => void;
  type?: "date" | "number" | "text";
  value: string;
}) {
  return (
    <label className={`grid min-w-0 gap-1 text-sm font-semibold ${className}`}>
      <span className={expenseHintClass}>{label}</span>
      <input
        aria-label={ariaLabel}
        id={id}
        className="h-10 w-full min-w-0 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold text-[var(--color-midnight-ink)]"
        onChange={(event) => onChange(event.target.value)}
        type={type}
        value={value}
      />
    </label>
  );
}

function BatchSelect({ disabled, ariaLabel, id, label, onChange, options, value }: { disabled?: boolean; ariaLabel: string; id: string; label: string; onChange: (value: string) => void; options: readonly string[]; value: string }) {
  return (
    <label className="grid min-w-0 gap-1 text-sm font-semibold">
      <span className={expenseHintClass}>{label}</span>
      <select disabled={disabled} aria-label={ariaLabel} id={id} className="h-10 w-full min-w-0 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm font-semibold text-[var(--color-midnight-ink)]" onChange={(event) => onChange(event.target.value)} value={value}>
        {!options.includes(value) && <option value={value}>{value || "선택"}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
