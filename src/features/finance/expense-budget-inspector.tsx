"use client";

import { useId } from "react";
import type { ApprovalDocumentCandidate } from "@/features/approval/approval-domain";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import type { BudgetSnapshot, ExpenseResolutionHistoryItem } from "./expense-resolution-types";

export function getBudgetSourcePresentation(input: { budgetDataError?: string; budgetLinked: boolean; hasApproval: boolean; isOutOfBudget: boolean; reservedAmount: number }) {
  if (input.budgetDataError) return ["예산 조회 실패", "공식 예산 확인 필요", input.budgetDataError] as const;
  if (input.budgetLinked) {
    if (input.hasApproval && input.reservedAmount > 0) return ["기안예약 연계", "승인기안 예산예약", "예약액과 연결 결의를 한 체인으로 실시간 계산합니다."] as const;
    if (input.hasApproval) return ["기안연결", input.isOutOfBudget ? "예산 외 기안 → 예산 연결" : "승인기안 연계 예산", input.isOutOfBudget ? "예산 외 기안이 공식 예산에 연결되어 계산됩니다." : "승인기안과 공식 예산을 함께 계산합니다."] as const;
    return ["기존예산", "기존 편성예산", "공식 예산과 귀속월을 실시간 합산합니다."] as const;
  }
  if (input.isOutOfBudget) return ["예산 외 집행", "예산 외 집행", "공식 예산에서 차감하지 않고 기안·의결 상태로 관리합니다."] as const;
  return ["예산 미편성", input.hasApproval ? "기안 연결 · 예산 미편성" : "예산 미편성", input.hasApproval ? "기안은 연결됐지만 공식 예산이 없습니다. 예산 조정 후 연결해주세요." : "공식 예산이 없습니다. 예산 편성·조정 후 항목과 귀속월을 연결해주세요."] as const;
}

function Status({ value }: { value: string }) {
  const warning = value === "예산 미편성" || value === "예산 조회 실패" || value === "주의";
  const danger = value === "예산 외 집행" || value === "예산초과";
  const normal = value === "정상";
  return <span data-tone={danger ? "danger" : warning ? "warning" : normal ? "success" : "neutral"}
    className={`rounded-md px-2 py-1 text-xs font-semibold ${danger ? "bg-red-50 text-red-800" : warning ? "bg-amber-50 text-amber-900" : normal ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{value}</span>;
}

function Row({ emphasized = false, label, value }: { emphasized?: boolean; label: string; value: string }) {
  return <div className="flex items-start justify-between gap-4"><dt className="text-[var(--color-stone)]">{label}</dt><dd className={`text-right ${emphasized ? "text-base font-black" : "font-bold"}`}>{value}</dd></div>;
}

export function ExpenseBudgetInspector({ compact, heading = "예산 판단", approvalDocumentId, approvalDocumentNo, budget, budgetDataError, budgetItem, budgetOverReason, linkedApproval, submittedBudget }: { compact?: boolean; heading?: string; approvalDocumentId?: string; approvalDocumentNo?: string; budget: BudgetSnapshot; budgetDataError?: string; budgetItem: string; budgetOverReason?: string; linkedApproval?: ApprovalDocumentCandidate; submittedBudget?: ExpenseResolutionHistoryItem["budgetDecision"] }) {
  const titleId = useId();
  const budgetLinked = budget.monthlyBudgetAmount > 0 || budget.currentAnnualBudgetAmount > 0;
  const annual = budget.annualRemainingAmount !== undefined;
  const usageRate = Number.isFinite(budget.budgetUsageRate) ? Math.max(0, budget.budgetUsageRate) : 0;
  const [badge, label, description] = getBudgetSourcePresentation({ budgetDataError, budgetLinked, hasApproval: Boolean(approvalDocumentId), isOutOfBudget: Boolean(linkedApproval?.isOutOfBudget || budgetOverReason?.trim()), reservedAmount: linkedApproval?.reservedAmount ?? 0 });
  const remaining = formatExpenseResolutionAmount(budget.annualRemainingAmount ?? budget.remainingBudgetAmount);
  const rateLabel = annual ? "연간 반영률" : "집행률";
  const showAmounts = budgetLinked && !budgetDataError;
  return <details open={!compact || !showAmounts} className="mt-4 border-t border-[var(--color-soft-border)] pt-4" aria-labelledby={titleId}>
    <summary className="cursor-pointer">
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="mr-auto text-base font-bold" id={titleId}>{heading}</h3>
        <Status value={badge} />
        {showAmounts && <Status value={budget.budgetCheckStatus} />}
      </div>
      {showAmounts && <div className="mt-3 grid gap-2 text-sm tabular-nums">
        <div className="flex justify-between gap-2"><span>{annual ? "연간 예상 잔액" : "월 예상 잔액"}</span><strong className="text-base">{remaining}</strong></div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span>{rateLabel}</span>
          <div aria-label={`예산 집행률 ${usageRate}%`} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div data-tone={usageRate >= 100 ? "danger" : usageRate >= 80 ? "warning" : "usage"} className={`h-full rounded-full ${usageRate >= 100 ? "bg-red-600" : usageRate >= 80 ? "bg-amber-600" : "bg-slate-500"}`} style={{ width: `${Math.min(100, usageRate)}%` }} />
          </div>
          <span>{usageRate}%</span>
        </div>
      </div>}
    </summary>
    {showAmounts ? <>
      <dl className="mt-3 grid gap-2 text-sm tabular-nums">
        <Row label="처리구분" value={label} />
        {approvalDocumentNo && <Row label="승인기안" value={approvalDocumentNo} />}
        {(linkedApproval?.reservedAmount ?? 0) > 0 && <Row label="기안 예약잔액" value={formatExpenseResolutionAmount(linkedApproval?.reservedAmount ?? 0)} />}
        <Row label="예산기간" value={budget.budgetPeriod} />
        <Row label="예산항목" value={budgetItem || "-"} />
        {annual ? <>
          <Row label="연간 승인예산" value={formatExpenseResolutionAmount(budget.currentAnnualBudgetAmount)} />
          <Row label="연간 집행액" value={formatExpenseResolutionAmount(budget.annualUsedAmount ?? 0)} />
          {!!budget.annualPaidPending && <Row label="기지출 미결재" value={formatExpenseResolutionAmount(budget.annualPaidPending)} />}
          <Row label="연간 예약·결재 중" value={formatExpenseResolutionAmount((budget.annualReservedAmount ?? 0) + (budget.annualPendingAmount ?? 0) - (budget.annualPaidPending ?? 0))} />
          <Row label="이번 달 집행액" value={formatExpenseResolutionAmount(budget.usedAmount)} />
        </> : <>
          <Row label="월 예산" value={formatExpenseResolutionAmount(budget.monthlyBudgetAmount)} />
          {heading === "예산 현황" && ([
            ["기집행액", budget.usedAmount], ["집행 예약액", budget.reservedAmount ?? 0],
            ["승인대기액", budget.pendingApprovalAmount], ["지급대기액", budget.paymentWaitingAmount],
          ] as const).map(([name, amount]) => <Row key={name} label={name} value={formatExpenseResolutionAmount(amount)} />)}
        </>}
        <Row emphasized label="이번 결의" value={formatExpenseResolutionAmount(budget.currentRequestAmount)} />
        {!annual && <Row emphasized label="월 예상 누계" value={formatExpenseResolutionAmount(budget.expectedUsedAmount)} />}
      </dl>
      <p className="mt-3 text-xs leading-5 text-slate-600">{description}</p>
    </> : <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
      {label !== badge && <p className="font-black">{label}</p>}
      <p className="leading-6">{description}</p>
      {heading === "예산 현황" && <p>{budget.budgetPeriod}</p>}
      {approvalDocumentNo && <p className="mt-2 text-xs font-bold">연결 기안: {approvalDocumentNo}</p>}
    </div>}
    {submittedBudget && <dl className="mt-3 border-t pt-3 text-sm">
      <Row label="상신 당시 예산" value={`${submittedBudget.budgetPeriod} · ${submittedBudget.budgetItem || "미연결"} · ${submittedBudget.lookupStatus === "LINKED"
        ? formatExpenseResolutionAmount(submittedBudget.annualRemainingAmount ?? submittedBudget.remainingBudgetAmount) + " 잔액"
        : submittedBudget.budgetCheckStatus}`} />
    </dl>}
  </details>;
}
