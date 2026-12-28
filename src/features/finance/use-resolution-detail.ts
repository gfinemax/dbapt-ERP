import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { ManagedExpenseResolution } from "./expense-resolution-types";

export function useResolutionDetail(
  initialId: string | null,
  loadResolutionDetail: ((id: string) => Promise<ManagedExpenseResolution>) | undefined,
  setResolutions: Dispatch<SetStateAction<ManagedExpenseResolution[]>>,
  setSaveError: Dispatch<SetStateAction<string>>,
) {
  const [selectedDetailId, setSelectedDetailId] = useState(initialId);
  const retainedResolutionId = useRef<string | null>(null);
  const detailRequest = useRef(0);
  const [pendingDetailId, setPendingDetailId] = useState<string>();

  const openDetailModal = useCallback(async (id: string) => {
    const request = ++detailRequest.current;
    setSaveError("");
    if (!loadResolutionDetail) {
      setSelectedDetailId(id);
      return;
    }
    setPendingDetailId(id);
    try {
      const detail = await loadResolutionDetail(id);
      if (request !== detailRequest.current) return;
      retainedResolutionId.current = id;
      setResolutions((current) => current.some((item) => item.id === id)
        ? current.map((item) => item.id === id ? { ...detail, workflowTransactionId: detail.workflowTransactionId ?? item.workflowTransactionId } : item)
        : [detail, ...current]);
      setSelectedDetailId(id);
    } catch (error) {
      if (request === detailRequest.current) setSaveError(error instanceof Error ? error.message : "지출결의서 상세를 불러오지 못했습니다.");
    } finally {
      if (request === detailRequest.current) setPendingDetailId(undefined);
    }
  }, [loadResolutionDetail, setResolutions, setSaveError]);

  const retainedId = useCallback(() => retainedResolutionId.current, []);
  function retainDetail(id: string | null) { retainedResolutionId.current = id; }
  function currentRequest() { return detailRequest.current; }
  function cancelPendingDetail() {
    setPendingDetailId(undefined);
    return ++detailRequest.current;
  }

  return {
    selectedDetailId, setSelectedDetailId, pendingDetailId, openDetailModal,
    retainedId, retainDetail, currentRequest, cancelPendingDetail,
  };
}
