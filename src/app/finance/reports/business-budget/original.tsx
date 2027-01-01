const items = [
  { name: "건축비", amountEok: 0, basis: "시공사 미선정", note: "" },
  { name: "토지 및 관련 제비용", amountEok: 1200, basis: "토지비 및 제세공과금, 등기비 등", note: "외부 자금" },
  { name: "금융비용", amountEok: 100, basis: "토지 및 사업비 대출이자, 중도금 대출이자 등", note: "" },
  { name: "부대비용", amountEok: 10, basis: "관련 부대시설, 업무대행, 조합운영비, 기타비용, 토지용역실비", note: "" },
];
const total = items.reduce((sum, item) => sum + item.amountEok, 0);
const format = (amount: number) => amount.toLocaleString("ko-KR");

export function OriginalBudget() {
  return (
    <section aria-label="사업비 예산 내역" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
      <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm font-semibold">
        <p><time dateTime="2026-04-18">2026년 4월 18일</time> 정기총회 가결</p>
        <strong>{format(total * 100_000_000)}원</strong>
      </div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">정기총회 안건 「2026년 사업비 예산(안)」</h2>
        <span className="text-sm text-slate-600">단위 억 원</span>
      </div>
      <div className="overflow-x-auto">
        <table aria-label="2026년 사업비 예산표" className="w-full min-w-[620px] text-left text-sm leading-6 [&_td]:p-3 [&_th]:p-3">
          <thead className="border-y border-slate-300 bg-slate-50">
            <tr>
              <th scope="col">구분</th><th scope="col" className="text-right">예상 금액</th>
              <th scope="col">예산 산출</th><th scope="col">비고</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {items.map(item => (
              <tr key={item.name}>
                <th scope="row" className="whitespace-nowrap font-semibold">{item.name}</th>
                <td className="text-right font-semibold tabular-nums">{format(item.amountEok)}</td>
                <td>{item.basis}</td>
                <td className="whitespace-nowrap">{item.note || "—"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-blue-200 bg-blue-50 font-bold text-blue-950">
            <tr><th scope="row">합계</th><td className="text-right tabular-nums">{format(total)}</td><td colSpan={2} /></tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-5 space-y-2 text-sm leading-6 text-slate-700">
        <h3 className="font-bold text-slate-900">총회 자료에 기재된 토지 매입 및 자금 조달 계획</h3>
        <p>2027년 6월 30일 사업계획승인 신청 기한을 앞두고 사업부지 소유권 95% 이상 확보를 목표로 2026년 토지 매입에 집중합니다.</p>
        <p>토지 매입 재원은 외부 자금으로 조달할 예정이며, 외부 자금 유치를 위해 일부 자기자본이 필요합니다.</p>
      </div>
    </section>
  );
}
