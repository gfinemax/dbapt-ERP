/** Keep the original verification result for accounting, and group it for quick review. */
export function voucherReviewCategory(reason?: string | null) {
  if (reason === "확인완료") return "확정 가능";
  if (reason === "증빙 미첨부") return "증빙 미첨부";
  if (reason?.includes("증빙")) return "증빙 확인 필요";
  if (/부가세|공급가액|신고/.test(reason ?? "")) return "부가세 검토 필요";
  if (/계정|차변|대변/.test(reason ?? "")) return "계정 확인 필요";
  if (/출금|원본|지급|금액/.test(reason ?? "")) return "거래 확인 필요";
  return "기타 확인 필요";
}
