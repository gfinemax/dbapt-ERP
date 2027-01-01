import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { DraftGroup } from "@/app/finance/expense-resolutions/draft-preview";
import { formatExpenseResolutionAmount as money } from "./expense-resolution-data";
import { matchesVendorAccount, vendorKey, type VendorChoice, type VendorDraft, type VendorSelection } from "./vendor-classification";
import { expenseResolutionHref } from "./expense-entry";

const choiceKey = (choice?: VendorChoice) => choice ? JSON.stringify([choice.accountTitle, choice.detailId]) : "";

export function DraftVendorForm({ classification, year, onSave, blocked }: {
  blocked?: { id: string }[];
  year: string;
  classification: NonNullable<DraftGroup["classification"]>;
  onSave: (expected: VendorSelection[]) => void;
}) {
  const { drafts, choices, available } = classification;
  const conflicts = new Set(blocked?.map(row => row.id));
  const [picks, setPicks] = useState(new Map<string, string>());
  const [checks, setChecks] = useState(new Map<string, boolean>());
  const [remember, setRemember] = useState<string[]>([]);
  const groups = new Map<string, VendorDraft[]>();
  for (const row of drafts) {
    const key = vendorKey(row.vendor);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  const plans = Array.from(groups, ([key, rows]) => {
    const suggested = new Set(rows.map(row => choiceKey(row.suggestion)).filter(Boolean));
    const pick = picks.get(key) ?? (suggested.size === 1 ? [...suggested][0] : "");
    const choice = choices.find(c => choiceKey(c) === pick);
    const items = rows.map(row => {
      const eligible = !!choice && matchesVendorAccount(row.account, choice);
      const checked = eligible && !conflicts.has(row.id) && (checks.get(row.id) ?? (!row.requiresReview && (picks.has(key) || choiceKey(row.suggestion) === pick)));
      return { row, eligible, checked };
    });
    return { key, rows, pick, choice, items };
  });
  const selected: VendorSelection[] = [];
  const amounts: number[] = [];
  const totals = new Map<string, { name: string; amount: number }>();
  for (const { key, choice, items } of plans) {
    if (!choice) continue;
    for (const { row, checked } of items) {
      if (!checked) continue;
      const { id, vendor, version, updatedAt, referenceDate } = row;
      selected.push({ id, vendor, version, updatedAt, referenceDate, accountTitle: choice.accountTitle,
        detailId: choice.detailId, budgetId: choice.budgetId, remember: remember.includes(key) });
      amounts.push(row.amount);
      totals.set(choice.budgetId, { name: choice.budgetItem, amount: (totals.get(choice.budgetId)?.amount ?? 0) + row.amount });
    }
  }
  const sections = plans.map(({ key, rows, pick, choice, items }) => {
    return <section key={key} className="mt-2 rounded-lg bg-white p-3">
      <p className="font-bold">{rows[0].vendor} · {rows.length}건 · {money(rows.reduce((sum, row) => sum + row.amount, 0))}</p>
      <select className="my-2 w-full rounded-md border p-2" aria-label={rows[0].vendor + " 일괄 분류"} value={pick}
        onChange={e => {
          setPicks(new Map(picks).set(key, e.target.value));
          const next = new Map(checks);
          for (const row of rows) if (row.requiresReview) next.delete(row.id);
          setChecks(next);
          setRemember(remember.filter(v => v !== key));
        }}>
        <option value="">공식 계정·예산 선택</option>
        {choices.filter(c => rows.some(row => matchesVendorAccount(row.account, c))).map(c =>
          <option key={choiceKey(c)} value={choiceKey(c)}>{c.accountTitle} · {c.budgetItem} · {c.name}</option>)}
      </select>
      <ul className="max-h-48 divide-y overflow-y-auto">
        {items.map(({ row, eligible, checked }) => {
          return <li key={row.id} className="flex items-start gap-2 py-2">
            <input type="checkbox" aria-label={row.number + " 분류 포함"} disabled={!eligible || conflicts.has(row.id)} checked={checked}
              onChange={e => setChecks(new Map(checks).set(row.id, e.target.checked))} />
            <div className="min-w-0 flex-1">
              <a className="underline" target="_blank" rel="noopener noreferrer" href={expenseResolutionHref({ resolutionId: row.id })}>{row.number} {row.subject}</a>
              <p className="text-xs text-slate-600">{row.account && row.account + " · "}{conflicts.has(row.id) ? "분류 보류 · 원본 확인 후 다시 검증" : !eligible && choice ? "기존 계정 유지" : row.reason}</p>
            </div>
            <span className="tabular-nums">{money(row.amount)}</span>
          </li>;
        })}
      </ul>
      <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={remember.includes(key)} disabled={!choice}
        onChange={e => setRemember(e.target.checked ? [...remember, key] : remember.filter(v => v !== key))} />
        이 거래처의 분류를 {year}년 조합 공통 규칙으로 저장·갱신</label>
    </section>;
  });
  return <details open className="mb-3 rounded-lg bg-blue-50 p-3 text-blue-950">
    <summary className="cursor-pointer font-bold">{year}년 거래처별 자동 분류 · {drafts.length}건</summary>
    <p className="mt-2 text-xs">용도가 같은 건만 선택하세요. 분류 후 예산 잔액을 다시 계산하고 한도 내에서만 연결합니다.</p>
    {sections}
    {totals.size > 0 && <div className="mt-3 rounded-lg border border-blue-100 bg-white p-3 text-sm" aria-label="선택 분류 예산 예상액">
      <p className="font-semibold">이번 분류 선택분만 반영한 연간 예상 잔액</p>
      {Array.from(totals, ([id, { name, amount }]) => {
        const balance = available?.[id];
        const after = balance === undefined ? undefined : balance - amount;
        return <div key={id} className="mt-1 flex flex-wrap justify-between gap-2 tabular-nums">
          <span>{name} · {money(amount)}</span>
          {after === undefined ? <span>저장 시 잔액 재검증</span>
            : after < 0 ? <strong className="text-red-800">{money(-after)} 부족</strong>
            : <strong className="text-emerald-800">{money(after)} 남음</strong>}
        </div>;
      })}
      <p className="mt-2 text-xs text-slate-600">다른 초안은 제외한 예상액입니다. 저장 시 전체 대상과 잔액을 다시 확인합니다.</p>
    </div>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span>분류 선택 {selected.length}건 · {money(amounts.reduce((sum, value) => sum + value, 0))}</span>
      <Button type="button" disabled={!selected.length || selected.length > 500} onClick={() => onSave(selected)}>분류 적용 및 예산 검증</Button>
    </div>
    {selected.length > 500 && <p>한 번에 최대 500건까지 선택하세요.</p>}
  </details>;
}
