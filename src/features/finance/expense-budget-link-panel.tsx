import { useMemo } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { BudgetProfile, BudgetSnapshot, ResolutionFormState } from "./expense-resolution-types";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import { getExpenseBudgetLinkChoices } from "./expense-resolution-budget-link";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { TextareaInput } from "./expense-resolution-fields";

export type BudgetLinkProps = {
  budgetSnapshot: BudgetSnapshot;
  proposed?: ResolutionFormState;
  hasOfficialBudget?: boolean;
  form: ResolutionFormState;
  details: OperatingExpenseDetail[];
  profiles: Record<string, BudgetProfile>;
  onLink: (detail: OperatingExpenseDetail) => void;
  onReasonChange: (reason: string) => void;
};

export default function BudgetLinkFields({ budgetSnapshot, proposed, hasOfficialBudget, form, details, profiles, onLink, onReasonChange }: BudgetLinkProps) {
  const { budgetPeriod, resolutionType, accountAllocations, expenseDetailId } = proposed ?? form;
  const choices = useMemo(() => getExpenseBudgetLinkChoices(
    { budgetPeriod, resolutionType, accountAllocations, expenseDetailId }, details, profiles,
  ), [budgetPeriod, resolutionType, accountAllocations, expenseDetailId, details, profiles]);
  const selected = choices.find(({ detail }) => detail.id === form.expenseDetailId && detail.budgetItem === form.budgetItem);
  const first = choices[0];
  const recommended = choices.length === 1 && first.detail.status === "CONFIRMED" && first.profile.mappingStatus === "CONFIRMED" ? first : undefined;
  const remaining = budgetSnapshot.annualRemainingAmount ?? budgetSnapshot.remainingBudgetAmount;
  const overBudget = Boolean((proposed || selected || hasOfficialBudget) && remaining < 0);

  return (
    <>
      {proposed && !overBudget && <p className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
        {proposed.expenseType} › {proposed.accountAllocations[0].accountTitle} › {proposed.operationExpenseDetail}
        <span className="mt-1 block text-xs">저장·상신 시 자동 연결 · 이번 건 반영 후 잔액 {formatExpenseResolutionAmount(remaining)}</span>
      </p>}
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
          }} value={selected?.detail.id ?? proposed?.expenseDetailId ?? ""}>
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
      {(!selected && !proposed && !hasOfficialBudget) || (overBudget && budgetSnapshot.annualRemainingAmount === undefined) || form.budgetOverReason ? (
        <TextareaInput description={overBudget ? "이 결의의 예산 초과 사유를 적어줘." : "공식 예산을 연결할 수 없는 지출의 실제 사유를 적어줘."} id="expense-budget-link-reason" label={overBudget ? "예산초과 사유" : "예산 외 집행 사유"} onChange={onReasonChange} value={form.budgetOverReason} />
      ) : null}
    </>
  );
}
