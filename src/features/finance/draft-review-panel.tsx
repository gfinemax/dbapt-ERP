import type { DraftGroup, DraftPreview } from "@/app/finance/expense-resolutions/draft-preview";
import { BudgetShortageForm, type AdjustmentInput } from "./bank-draft-shortage-form";
import { expenseResolutionHref } from "./expense-entry";
import { formatExpenseResolutionAmount as money } from "./expense-resolution-data";

export function DraftReviewPanel({ preview, excluded, toggle, onAdjust }: {
  preview: DraftPreview;
  excluded: string[];
  toggle: (id: string) => void;
  onAdjust: (group: DraftGroup, input: AdjustmentInput) => void;
}) {
  const repairs = preview.groups.flatMap(group => group.repairs);
  const shortages = preview.groups.flatMap(group => group.shortages.map(item => ({ group, item })));
  const reasons = new Map<string, DraftPreview["skipped"]>();
  for (const row of preview.skipped) {
    if (!reasons.has(row.reason)) reasons.set(row.reason, []);
    reasons.get(row.reason)!.push(row);
  }
  return <div className="space-y-2">
    {repairs.length > 0 && <details className="rounded-lg bg-blue-50 p-3 text-blue-950">
      <summary className="cursor-pointer font-semibold">자동 정리 후보 {repairs.length}건</summary>
      <p className="mt-2 text-xs">결재선은 장현제 회계검토와 안동연 최종결재 순으로 정리합니다. 예산은 확정된 통장 계정과 공식 세부항목이 일치하는 경우에만 연결합니다.</p>
      <ul className="mt-2 divide-y divide-blue-100">
        {repairs.map(({ number, subject, amount, plan }) => <li key={plan.id} className="flex gap-2 py-2">
          <input type="checkbox" className="mt-1 size-4 shrink-0" aria-label={`${number} 자동 정리 포함`}
            checked={!excluded.includes(plan.id)} onChange={() => toggle(plan.id)} />
          <div className="min-w-0">
            <a href={expenseResolutionHref({ resolutionId: plan.id })} target="_blank" rel="noopener noreferrer" className="underline">{number} {subject}</a> · {money(amount)}
            <p className="mt-1 text-xs">{[plan.repairRoute && "결재선 정리", plan.choice && `${plan.choice.name} · ${plan.choice.detail}`].filter(Boolean).join(" / ")}</p>
          </div>
        </li>)}
      </ul>
    </details>}
    {shortages.length > 0 && <details className="rounded-lg border border-amber-200 p-3">
      <summary className="cursor-pointer font-semibold text-amber-950">연간 예산 부족 {money(shortages.reduce((sum, { item }) => sum + item.annualShortage, 0))} · 조정안 검토</summary>
      <p className="mt-2 text-xs">귀속 가능한 초안 기준입니다. 자동 정리 후 부족액이 바뀔 수 있습니다. 예산변경 승인 후 다시 검증해 주세요.</p>
      <ul className="mt-2 space-y-2">{shortages.map(({ group, item }) =>
        <BudgetShortageForm key={item.budgetId} shortage={item} busy={false}
          onCreate={preview.canAdjust ? input => onAdjust(group, input) : undefined} />)}
      </ul>
    </details>}
    {Array.from(reasons, ([reason, docs]) => <details key={reason} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
      <summary className="cursor-pointer font-semibold"><span>{reason}</span> · {docs.length}건</summary>
      <ul className="divide-y divide-amber-200">{docs.map(row => <li key={row.id} className="py-2">
        <a href={expenseResolutionHref({ resolutionId: row.id })} className="underline" target="_blank" rel="noopener noreferrer">{row.number} {row.subject}</a>
        {(row.editBudget || row.editDraft) && <a href={expenseResolutionHref({ resolutionId: row.id, mode: "edit" })}
          className="ml-3 font-bold text-blue-800 underline" target="_blank" rel="noopener noreferrer">{row.editBudget ? "예산 수정" : "결의서 수정"}</a>}
      </li>)}</ul>
    </details>)}
    {preview.completed.length > 0 && <details className="rounded-lg bg-slate-100 px-3 py-2 text-slate-600">
      <summary className="cursor-pointer font-semibold">승인 완료 · 재상신 제외 {preview.completed.length}건</summary>
      <ul className="divide-y">{preview.completed.map(row => <li key={row.id} className="py-2">
        <a href={expenseResolutionHref({ resolutionId: row.id })} className="underline" target="_blank" rel="noopener noreferrer">{row.number} {row.subject}</a>
      </li>)}</ul>
    </details>}
  </div>;
}
