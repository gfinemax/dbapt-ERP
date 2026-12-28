"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { budgetProfilePeriodKey, isBudgetProfilePeriodKey } from "./budget-profile-lookup";
import type { readOperatingPrint } from "@/app/basic-info/operating-2026/actions";

import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import type { BudgetProfile } from "./expense-resolution-types";

type OperatingBudgetPrintRow = {
  annualAmount: number;
  calculationBasis: string;
  itemLabel: string;
  monthlyAmount: number;
  monthlyAmounts: number[];
  previousAnnualAmount: number;
  quarterlyAmounts: number[];
};

export function getOperatingBudgetPrintRows(budgetProfiles: Record<string, BudgetProfile>): OperatingBudgetPrintRow[] {
  return Object.entries(budgetProfiles).filter(([key]) => !isBudgetProfilePeriodKey(key)).map(([key, profile]) => {
    const monthlyAmounts = Array.from({ length: 12 }, (_, index) =>
      budgetProfiles[budgetProfilePeriodKey(key, "2026-" + String(index + 1).padStart(2, "0"))]?.monthlyBudgetAmount ?? profile.monthlyBudgetAmount);

    return {
      annualAmount: profile.currentAnnualBudgetAmount,
      calculationBasis: profile.calculationBasis,
      itemLabel: key.replace("운영비 > ", ""),
      monthlyAmount: Math.round(profile.currentAnnualBudgetAmount / 12),
      monthlyAmounts,
      previousAnnualAmount: profile.previousAnnualBudgetAmount,
      quarterlyAmounts: [0, 1, 2, 3].map((quarterIndex) =>
        monthlyAmounts.slice(quarterIndex * 3, quarterIndex * 3 + 3).reduce((sum, amount) => sum + amount, 0),
      ),
    };
  });
}

export function OperatingBudgetPrintModal({
  budgetProfiles,
  loadOperatingPrint,
  onClose,
}: {
  budgetProfiles: Record<string, BudgetProfile>;
  loadOperatingPrint?: typeof readOperatingPrint;
  onClose: () => void;
}) {
  const [report, setReport] = useState<OperatingBudgetPrintRow[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!loadOperatingPrint) return;
    let cancelled = false;
    loadOperatingPrint().then(data => {
      if (cancelled) return;
      setReport(data.map(({ label, basis, annual, months }) => ({
        itemLabel: label, calculationBasis: basis, annualAmount: Number(annual),
        monthlyAmounts: months.map(Number), monthlyAmount: Math.round(annual / 12),
        previousAnnualAmount: 0, quarterlyAmounts: [0, 3, 6, 9].map(i =>
          months.slice(i, i + 3).reduce((sum, n) => sum + Number(n), 0)),
      })));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [loadOperatingPrint]);
  const rows = loadOperatingPrint ? report ?? [] : getOperatingBudgetPrintRows(budgetProfiles);
  const monthlyTotals = Array.from({ length: 12 }, (_, monthIndex) => rows.reduce((sum, row) => sum + row.monthlyAmounts[monthIndex], 0));
  const quarterlyTotals = [0, 1, 2, 3].map((quarterIndex) => rows.reduce((sum, row) => sum + row.quarterlyAmounts[quarterIndex], 0));
  const previousAnnualTotal = rows.reduce((sum, row) => sum + row.previousAnnualAmount, 0);
  const annualTotal = rows.reduce((sum, row) => sum + row.annualAmount, 0);

  function renderRow(row: OperatingBudgetPrintRow) {
    return <tr key={row.itemLabel} className="text-right">
      <th className="text-left">{row.itemLabel}</th>
      <td className="font-semibold">{formatExpenseResolutionAmount(row.monthlyAmount)}</td>
      {row.monthlyAmounts.map((n, i) => <td key={i}>{formatExpenseResolutionAmount(n)}</td>)}
      {row.quarterlyAmounts.map((n, i) => <td className="bg-[var(--color-cloud-veil)] font-semibold" key={i}>{formatExpenseResolutionAmount(n)}</td>)}
      <td>{loadOperatingPrint ? "—" : formatExpenseResolutionAmount(row.previousAnnualAmount)}</td>
      <td className="font-bold">{formatExpenseResolutionAmount(row.annualAmount)}</td>
      <td className="text-left text-[var(--color-stone)]">{row.calculationBasis}</td>
    </tr>;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[var(--color-sky-wash)]/88 px-4 py-8" onClick={onClose}>
      <section
        aria-labelledby="operating-budget-print-title"
        aria-modal="true"
        className="w-full max-w-[1320px] overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] shadow-[0_24px_80px_rgba(16,20,24,0.22)]"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-soft-border)] px-6 py-5">
          <div>
            <h2 className="text-2xl font-bold" id="operating-budget-print-title">
              운영비 예산표 출력
            </h2>
            <p className="mt-2 text-sm text-[var(--color-stone)]">2026년 조합 운영비 예산을 월별·분기별 내역으로 출력합니다.</p>
          </div>
          <button aria-label="운영비 예산표 출력 닫기" className="rounded-full border border-[var(--color-soft-border)] bg-white p-2 text-[var(--color-stone)]" onClick={onClose} type="button">
            <X className="size-4" />
          </button>
        </div>

        {loadOperatingPrint && !report ? <p className="p-6" role="status">
          {failed ? "월별 승인 예산을 불러오지 못했습니다. 예산표를 다시 열어 주세요." : "월별 승인 예산을 불러오는 중입니다."}
        </p> : <div className="p-6">
          <div className="erp-print-page rounded-xl border border-[var(--color-soft-border)] bg-white p-6">
            <header className="border-b-2 border-[var(--color-midnight-ink)] pb-5 text-center">
              <h3 className="text-3xl font-bold tracking-normal">2026년 운영비 예산표</h3>
              <p className="mt-2 font-semibold">당기: 2026/01/01 ~ 2026/12/31</p>
              <p className="mt-1 text-sm text-[var(--color-stone)]">전기: 2025/01/01 ~ 2025/12/31</p>
              <p className="mt-3 text-right text-sm text-[var(--color-stone)]">(단위: 원, VAT포함)</p>
            </header>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-lg font-bold">운영비 월별·분기별 내역</h4>
              <div className="flex gap-2 text-sm font-semibold text-[var(--color-stone)]">
                <span className="rounded-full bg-[var(--color-cloud-veil)] px-3 py-1">월평균 {formatExpenseResolutionAmount(Math.round(annualTotal / 12))}</span>
                <span className="rounded-full bg-[var(--color-cloud-veil)] px-3 py-1">연간 {formatExpenseResolutionAmount(annualTotal)}</span>
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table aria-label="운영비 월별 분기별 예산표" className="w-full min-w-[1680px] border-collapse text-sm [&_td]:px-2 [&_th]:px-3 [&_tr>*]:border [&_tr>*]:border-[var(--color-soft-border)] [&_tr>*]:py-2">
                <thead className="bg-[var(--color-cloud-veil)] text-xs font-bold text-[var(--color-stone)]">
                  <tr>
                    <th rowSpan={2}>항목</th>
                    <th rowSpan={2}>월평균</th>
                    <th colSpan={12}>월별 내역</th>
                    <th colSpan={4}>분기별 합계</th>
                    <th rowSpan={2}>2025년(전기)</th>
                    <th rowSpan={2}>2026년(당기)</th>
                    <th rowSpan={2}>내역 및 산출근거</th>
                  </tr>
                  <tr>
                    {Array.from({ length: 16 }, (_, i) => <th key={i}>{i < 12 ? (i + 1) + "월" : (i - 11) + "분기"}</th>)}
                  </tr>
                </thead>
                <tbody>{rows.map(renderRow)}</tbody>
                <tfoot className="bg-[var(--color-cloud-veil)] font-bold">
                  {renderRow({
                    itemLabel: "소계", calculationBasis: "운영비 소계", monthlyAmount: Math.round(annualTotal / 12),
                    monthlyAmounts: monthlyTotals, quarterlyAmounts: quarterlyTotals,
                    previousAnnualAmount: previousAnnualTotal, annualAmount: annualTotal,
                  })}
                </tfoot>
              </table>
            </div>
          </div>
        </div>}

        <div className="flex justify-end gap-2 border-t border-[var(--color-soft-border)] px-6 py-4">
          <Button className="rounded-full" onClick={onClose} variant="outline">닫기</Button>
          <Button disabled={!rows.length} className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" onClick={() => window.print()}>브라우저 프린트</Button>
        </div>
      </section>
    </div>
  );
}
