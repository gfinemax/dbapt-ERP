import { isExpenseNameSort, sortExpenseNames } from "./expense-resolution-name-sort";
import { useMemo } from "react";
import type { ReimbursementMember } from "./reimbursement-domain";
import { defaultExpenseResolutionSort, isExpenseResolutionDocument, normalizeFinanceMonth, type ExpenseResolutionListItem, type ExpenseResolutionListPage, type ExpenseResolutionSort } from "./expense-resolution-list";
import { filterExpenseResolutions, isActionableExpenseResolution, type ExpenseResolutionFilters } from "./expense-resolution-insights";
import { canApproveExpense } from "./expense-access-model";

export const tabItems = [
  { key: "all", label: "전체" },
  { key: "actionable", label: "처리할 일" },
  { key: "mine", label: "내 작성문서" },
  { key: "processed", label: "내가 처리한 건" },
  { key: "approvalInbox", label: "결재함" },
  { key: "rejected", label: "반려함" },
  { key: "paymentWaiting", label: "지급대기" },
  { key: "partialPaid", label: "부분지급" },
  { key: "paid", label: "지급완료" },
  { key: "hold", label: "보류" },
  { key: "voucherCreated", label: "전표생성완료" },
] as const;

export type ResolutionTabKey = typeof tabItems[number]["key"];

export function sortExpenseResolutionsByExpenseDate<T extends ExpenseResolutionListItem>(resolutions: T[], sort: ExpenseResolutionSort) {
  if (sort === defaultExpenseResolutionSort) return resolutions;
  if (isExpenseNameSort(sort)) return sortExpenseNames(resolutions, sort);
  if (sort === "project_asc" || sort === "project_desc") {
    const direction = sort === "project_asc" ? 1 : -1;
    const collator = new Intl.Collator("ko-KR", { numeric: true });
    return [...resolutions].sort((left, right) => {
      const a = left.projectName?.trim() || "";
      const b = right.projectName?.trim() || "";
      if (!a !== !b) return a ? -1 : 1;
      return collator.compare(a, b) * direction || collator.compare(left.resolutionNo, right.resolutionNo) || left.id.localeCompare(right.id);
    });
  }
  const direction = sort === "expense_date_asc" ? 1 : -1;
  return [...resolutions].sort((left, right) => {
    const leftDate = left.actualExpenseDate ?? "";
    const rightDate = right.actualExpenseDate ?? "";
    if (!leftDate && rightDate) return 1;
    if (leftDate && !rightDate) return -1;
    const dateDifference = leftDate.localeCompare(rightDate) * direction;
    if (dateDifference) return dateDifference;
    const numberDifference = left.resolutionNo.localeCompare(right.resolutionNo, "ko-KR") * direction;
    return numberDifference || left.id.localeCompare(right.id) * direction;
  });
}

export function useExpenseResolutionList({
  resolutions, activeTab, viewer, initialListPage, initialResolutions, offPageResolutionId,
  monthFilter, project, mineScope, submittedOnly, sortOrder, filters, query, fallbackApprover,
}: {
  resolutions: ExpenseResolutionListItem[];
  activeTab: ResolutionTabKey;
  viewer?: ReimbursementMember;
  initialListPage?: ExpenseResolutionListPage;
  initialResolutions?: ExpenseResolutionListItem[];
  offPageResolutionId?: string;
  monthFilter: string;
  project?: string;
  mineScope: boolean;
  submittedOnly: boolean;
  sortOrder: ExpenseResolutionSort;
  filters: ExpenseResolutionFilters;
  query: string;
  fallbackApprover: string;
}) {
  const scoped = useMemo(() => {
    switch (activeTab) {
      case "all": return resolutions;
      case "actionable": return resolutions.filter(row => isExpenseResolutionDocument(row)
        ? isActionableExpenseResolution(row, viewer)
        : initialListPage?.scope === "actionable");
      case "mine": return viewer ? resolutions.filter(row => row.authorization?.author_user_id === viewer.user_id) : [];
      case "processed": return resolutions.filter(row => initialListPage?.myDecisions?.[row.id]);
      case "approvalInbox": return resolutions.filter(row => row.approvalStatus === "승인대기" &&
        (viewer ? isExpenseResolutionDocument(row) && canApproveExpense(row, viewer) : row.currentApprover === fallbackApprover));
      case "rejected": return resolutions.filter(row => row.approvalStatus === "반려");
      case "paymentWaiting": return resolutions.filter(row => row.approvalStatus === "승인완료" && row.paymentStatus === "지급대기");
      case "partialPaid": return resolutions.filter(row => row.paymentStatus === "부분지급");
      case "paid": return resolutions.filter(row => row.paymentStatus === "지급완료");
      case "hold": return resolutions.filter(row => row.paymentStatus === "보류");
      case "voucherCreated": return resolutions.filter(row => Boolean(row.voucherNo));
    }
  }, [activeTab, resolutions, viewer, initialListPage, fallbackApprover]);

  return useMemo(() => {
    const resolutionsAfterFilters = filterExpenseResolutions(scoped, { ...filters, query });
    const serverSubmissionIds = new Set(initialListPage?.submittedOnly ? initialResolutions?.map(item => item.id) : []);
    return sortExpenseResolutionsByExpenseDate(
      resolutionsAfterFilters.filter((resolution) => {
        if (resolution.id === offPageResolutionId || resolution.id === initialListPage?.detailOutsidePageId) return false;
        if (project !== undefined && (resolution.projectName?.trim() || "") !== project) return false;
        if (monthFilter && normalizeFinanceMonth(resolution.actualExpenseDate?.slice(0, 7)) !== monthFilter) return false;
        if (mineScope && (!viewer || resolution.authorization?.author_user_id !== viewer.user_id)) return false;
        if (!submittedOnly || serverSubmissionIds.has(resolution.id)) return true;
        return isExpenseResolutionDocument(resolution) && resolution.approvalStatus !== "작성중"
          && resolution.history?.some(item => item.actionType === "REQUESTED_APPROVAL");
      }),
      // Keep the database order across page boundaries when sorting stored project names.
      initialListPage && sortOrder.startsWith("project_") ? defaultExpenseResolutionSort : sortOrder,
    );
  }, [scoped, filters, query, initialListPage, initialResolutions, offPageResolutionId, monthFilter, project, mineScope, viewer, submittedOnly, sortOrder]);
}
