import { useEffect, useState } from "react";
import { loadProjectFundingStatus } from "@/app/finance/expense-resolutions/budget-ledger";

export default function ProjectFundingStatus({ label }: { label: string }) {
  const review = label === "사업비 항목 확인 필요";
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadProjectFundingStatus>>>();
  useEffect(() => {
    if (review) return;
    let active = true;
    void loadProjectFundingStatus().then(
      data => { if (active) setResult(data); },
      () => { if (active) setResult({ available: null, issue: "사업비 집계 상태를 불러오지 못했습니다." }); },
    );
    return () => { active = false; };
  }, [review]);
  return <section aria-label="예산 집행 현황" className="my-3 rounded-lg border bg-white p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-2">
      <strong>{label}</strong>
      <a className="font-semibold text-blue-900 underline" href="/finance/reports/business-budget" target="_blank" rel="noreferrer">사업비 예산 보기</a>
    </div>
    <p role="status" className={review || result?.issue ? "mt-2 text-amber-800" : "mt-2 text-slate-700"}>
      {review ? "토지·금융·건축 등 별도 항목은 부대비용에서 제외하며, 항목 확인 전에는 최종결재할 수 없습니다."
        : !result ? "사업비 확인 중…" : result.issue ?? "부대비용 배정·사용액 확인 완료"}
    </p>
    {!review && result?.available != null && <p>현재 잔액 {result.available.toLocaleString("ko-KR")}원</p>}
  </section>;
}
