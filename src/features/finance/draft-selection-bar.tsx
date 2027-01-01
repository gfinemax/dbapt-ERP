import { useState, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { selectMatchingBankDrafts, type DraftPreviewRequest } from "@/app/finance/expense-resolutions/draft-preview";
import type { ExpenseResolutionListItem, ExpenseResolutionListPage } from "./expense-resolution-list";
import type { ResolutionSelection } from "./expense-resolution-rows";
import { formatExpenseResolutionAmount as money } from "./expense-resolution-data";

export type DraftSelection = {
  checked: string[];
  otherPages?: { id: string; totalPaymentAmount: number }[];
};

export default function DraftSelectionBar({ page, filters, rows, selection, value, update, onReview }: {
  page: ExpenseResolutionListPage;
  filters: DraftPreviewRequest["filters"];
  rows: ExpenseResolutionListItem[];
  selection: ResolutionSelection;
  value: DraftSelection;
  update: Dispatch<SetStateAction<DraftSelection>>;
  onReview: (request: DraftPreviewRequest) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { query, month, sort, attention, project } = page;
  const search = { query, month, sort, attention, project };
  const { ids, checked } = selection;
  const disabled = selection.disabled || loading;
  const multiple = page.totalPages > 1;
  const others = value.otherPages ?? [];
  const selectedIds = [...checked, ...others.map(row => row.id)];
  const count = selectedIds.length;
  const size = ids.length + others.length;
  const all = count > 0 && count === size;
  const scope = value.otherPages ? "검색 결과 " : multiple ? "현재 페이지 " : "";
  const label = !count ? `상신 대기 ${size}건` : all ? `전체 ${count}건 선택` : `${size}건 중 ${count}건 선택`;
  const counted = new Set(count ? checked : ids);
  const amount = [...rows.filter(row => counted.has(row.id)), ...others].reduce((sum, row) => sum + row.totalPaymentAmount, 0);

  async function selectAll() {
    setLoading(true);
    setError("");
    try {
      const matches = await selectMatchingBankDrafts({ search, filters });
      if (!matches.length) return setError("검색 결과에 선택할 수 있는 본인 초안이 없습니다.");
      const current = new Set(ids);
      const otherPages = matches.filter(row => !current.has(row.id));
      if (matches.length - otherPages.length !== ids.length) throw new Error("stale");
      // A change to the filters or checkboxes while loading invalidates this request.
      update(previous => previous === value ? { checked: ids, otherPages } : previous);
    } catch {
      setError("전체 선택을 완료하지 못했습니다. 목록을 새로고침하고 다시 선택해 주세요.");
    } finally {
      setLoading(false);
    }
  }

  return <>
    <div className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1">
      <label className="flex items-center gap-2 tabular-nums">
        <input type="checkbox" className="size-4 accent-blue-900" aria-label={value.otherPages ? "검색 결과 전체 선택" : "현재 페이지 선택"}
          ref={node => { if (node) node.indeterminate = count > 0 && !all; }}
          checked={all} disabled={disabled || !size}
          onChange={() => update(all ? { checked: [] } : { ...value, checked: ids })} />
        <span aria-live="polite">{scope}{label} · {money(amount)}</span>
      </label>
      {count > 0 && <button type="button" className="underline" disabled={disabled} onClick={() => update({ checked: [] })}>선택 해제</button>}
      {multiple && !value.otherPages && (all || !size) && <button type="button" className="text-blue-800 underline"
        disabled={disabled} onClick={selectAll}>{loading ? "대상 조회 중…" : "검색 결과 전체 선택"}</button>}
    </div>
    <Button size="sm" type="button" aria-haspopup="dialog" disabled={!count || disabled}
      onClick={() => onReview({ search, filters, selectedIds })}>{count ? `${count}건 상신 검토` : "상신 검토"}</Button>
    {error && <p className="w-full text-amber-900" role="alert">{error}</p>}
  </>;
}
