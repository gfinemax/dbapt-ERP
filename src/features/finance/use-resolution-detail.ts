import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { ExpenseBudgetLookupStatus } from "./expense-resolution-budget-link";
import type { ExpenseResolutionListItem } from "./expense-resolution-list";

export type ExpenseResolutionDetail = {
  resolution: ManagedExpenseResolution;
  budgetLookupStatus?: ExpenseBudgetLookupStatus;
  budgetError?: string;
};

export function useResolutionDetail(
  initialId: string | null,
  loadResolutionDetail: ((id: string) => Promise<ExpenseResolutionDetail>) | undefined,
  setResolutions: Dispatch<SetStateAction<ExpenseResolutionListItem[]>>,
  setSaveError: Dispatch<SetStateAction<string>>,
) {
  const [selectedDetailId, setSelectedDetailId] = useState(initialId);
  const retainedResolutionId = useRef<string | null>(null);
  const detailRequest = useRef(0);
  const [pendingDetailId, setPendingDetailId] = useState<string>();
  const [detailBudget, setDetailBudget] = useState<(Omit<ExpenseResolutionDetail, "resolution"> & { id: string })>();

  const openDetailModal = useCallback(async (id: string) => {
    const request = ++detailRequest.current;
    setSaveError("");
    if (!loadResolutionDetail) {
      setSelectedDetailId(id);
      return { id };
    }
    setPendingDetailId(id);
    try {
      const { resolution: detail, budgetLookupStatus, budgetError } = await loadResolutionDetail(id);
      if (request !== detailRequest.current) return;
      retainedResolutionId.current = id;
      setDetailBudget({ id, budgetLookupStatus, budgetError });
      setResolutions((current) => current.some((item) => item.id === id)
        ? current.map((item) => item.id === id ? { ...detail, workflowTransactionId: detail.workflowTransactionId ?? item.workflowTransactionId } : item)
        : [detail, ...current]);
      setSelectedDetailId(id);
      return { id, detail };
    } catch (error) {
      if (request === detailRequest.current) setSaveError(error instanceof Error ? error.message : "지출결의서 상세를 불러오지 못했습니다.");
    } finally {
      if (request === detailRequest.current) setPendingDetailId(undefined);
    }
  }, [loadResolutionDetail, setResolutions, setSaveError]);

  const retainedId = useCallback(() => retainedResolutionId.current, []);
  function retainDetail(id: string | null) {
    retainedResolutionId.current = id;
    setDetailBudget(undefined);
  }
  function currentRequest() { return detailRequest.current; }
  function cancelPendingDetail() {
    setPendingDetailId(undefined);
    return ++detailRequest.current;
  }

  return {
    selectedDetailId, setSelectedDetailId, pendingDetailId, openDetailModal, detailBudget,
    retainedId, retainDetail, currentRequest, cancelPendingDetail,
  };
}
