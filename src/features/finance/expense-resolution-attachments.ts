import type { ExpenseEvidenceAttachment, ExpenseEvidenceUploadResult } from "./expense-evidence";

export function formatFileSize(size: number) {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
}

export function unwrapEvidenceUploadResult(result: ExpenseEvidenceAttachment | ExpenseEvidenceUploadResult) {
  if ("ok" in result) {
    if (!result.ok) throw new Error(result.message);
    return result.attachment;
  }
  return result;
}

export function getEvidenceUploadErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "업로드 실패");
  if (/Server Components render|Server Action.*not found|Failed to find Server Action|digest property/i.test(message)) {
    return "화면이 새 버전으로 업데이트되었습니다. 새로고침한 후 증빙파일을 다시 선택해 주세요.";
  }
  return message;
}

export async function uploadExpenseEvidenceViaRoute(formData: FormData): Promise<ExpenseEvidenceUploadResult> {
  const response = await fetch("/api/finance/expense-evidence", { body: formData, method: "POST" });
  const result = await response.json().catch(() => null) as ExpenseEvidenceUploadResult | null;
  if (result && typeof result === "object" && "ok" in result) return result;
  throw new Error(response.ok
    ? "증빙자료 처리 결과를 확인하지 못했습니다. 다시 시도해 주세요."
    : "증빙자료를 전송하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
