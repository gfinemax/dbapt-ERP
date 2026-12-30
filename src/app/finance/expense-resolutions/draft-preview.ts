"use server";

import { isIsoDay, seoulToday } from "@/features/approval/approval-effective-policy";
import { bankDraftStates, canPrepareBankDraftSubmissions, isOwnBankDraft, type BankDraftPreparationRow } from "@/features/finance/bank-draft-submission";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { getResolutionSubject } from "@/features/finance/expense-resolution-display";
import { filterExpenseResolutions, type ExpenseResolutionFilters } from "@/features/finance/expense-resolution-insights";
import { parseExpenseResolutionListRequest, type ExpenseResolutionListItem, type ExpenseResolutionListRequest } from "@/features/finance/expense-resolution-list";
import { listExpenseResolutionPageFromSupabase } from "@/features/finance/expense-resolution-repository";
import { prepareBankDraftSubmissionsAction } from "../expense-authorizations/submission-preparation-actions";

export type DraftPreviewRequest = {
  search: Pick<ExpenseResolutionListRequest, "month" | "query" | "sort" | "attention">;
  filters: ExpenseResolutionFilters;
  selectedIds?: string[];
};

type DraftGroup = {
  range: { from: string; through: string };
  date: string;
  rows: (BankDraftPreparationRow & { amount: number })[];
};
export type DraftPreview = {
  groups: DraftGroup[];
  skipped: { id: string; number: string; subject: string; reason: string }[];
};

export async function previewActionableDrafts({ search, filters, selectedIds }: DraftPreviewRequest): Promise<DraftPreview> {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("통장 선출금 초안 상신 권한이 없습니다.");
  const request = parseExpenseResolutionListRequest({
    scope: "actionable", q: search.query, month: search.month, sort: search.sort, attention: search.attention,
  });
  const list = await listExpenseResolutionPageFromSupabase({ ...request, allActionable: true }, actor);
  if (!list || list.items.length !== list.pagination.total) throw new Error("처리할 일 목록이 변경되었습니다. 다시 조회해 주세요.");
  const selected = selectedIds ? new Set(selectedIds) : undefined;
  const rows = filterExpenseResolutions(list.items, filters).filter(row => !selected || selected.has(row.id));
  if (selected && rows.length !== selected.size) throw new Error("선택한 문서가 변경되었습니다. 다시 조회해 주세요.");

  const today = seoulToday();
  const years = new Map<string, ExpenseResolutionListItem[]>();
  const groups: DraftGroup[] = [];
  const skipped: DraftPreview["skipped"] = [];
  function skip(row: ExpenseResolutionListItem, reason: string) {
    skipped.push({ id: row.id, number: row.resolutionNo, subject: getResolutionSubject(row), reason });
  }
  for (const row of rows) {
    const date = row.actualExpenseDate;
    if (row.approvalStatus !== "작성중") skip(row, row.workLabel ?? row.approvalStatus);
    else if (row.expenseKind !== "BANK_POST_APPROVAL") skip(row, "통장 선출금 외 문서 · 개별 상신");
    else if (!isOwnBankDraft(row, actor.user_id)) skip(row, "다른 작성자의 문서");
    else if (!date || !isIsoDay(date) || date > today) skip(row, "실제 지출일 확인 필요");
    else {
      const year = date.slice(0, 4);
      if (!years.has(year)) years.set(year, []);
      years.get(year)!.push(row);
    }
  }
  // The preparation workflow accepts at most one year. Its results also include
  // drafts outside the search, so intersect with the filtered list before returning.
  for (const drafts of years.values()) {
    const dates = drafts.map(row => row.actualExpenseDate!).sort();
    const range = { from: dates[0], through: dates[dates.length - 1] };
    const preview = await prepareBankDraftSubmissionsAction(range);
    const byId = new Map(preview.rows.map(row => [row.id, row]));
    const group: DraftGroup = { range, date: preview.date, rows: [] };
    for (const draft of drafts) {
      const row = byId.get(draft.id);
      if (!row || row.version !== draft.authorization?.version || row.updatedAt !== draft.workUpdatedAt || row.date !== draft.actualExpenseDate) {
        skip(draft, "문서 변경 또는 연결 상태 확인 필요");
      } else if (row.state === "PREPARE" || row.state === "READY") {
        group.rows.push({ ...row, amount: draft.totalPaymentAmount });
      } else skip(draft, bankDraftStates[row.state] ?? "상신 조건 확인 필요");
    }
    if (group.rows.length) groups.push(group);
  }
  return { groups, skipped };
}
