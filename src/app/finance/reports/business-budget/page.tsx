import { businessBudgetOrganization, loadIncidentalFunding } from "@/features/finance/incidental-funding";
import Link from "next/link";
import { FundingConfirmation } from "./confirmation";
import { ErpShell } from "@/components/erp-shell";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { requireFinancialReportActor } from "@/features/reports/financial-report-repository";

export const dynamic = "force-dynamic";

const items = [
  { name: "건축비", amountEok: 0, basis: "시공사 미선정", note: "" },
  { name: "토지 및 관련 제비용", amountEok: 1200, basis: "토지비 및 제세공과금, 등기비 등", note: "외부 자금" },
  { name: "금융비용", amountEok: 100, basis: "토지 및 사업비 대출이자, 중도금 대출이자 등", note: "" },
  { name: "부대비용", amountEok: 10, basis: "관련 부대시설, 업무대행, 조합운영비, 기타비용, 토지용역실비", note: "" },
];
const total = items.reduce((sum, item) => sum + item.amountEok, 0);
const format = (amount: number) => amount.toLocaleString("ko-KR");

export default async function BusinessBudgetPage() {
  let member;
  try {
    member = await requireFinancialReportActor();
    if (member.organization_id !== businessBudgetOrganization) {
      throw new FinanceAccessError("FORBIDDEN", "이 조합의 사업비 예산을 조회할 권한이 없습니다.");
    }
  } catch (error) {
    return <FinanceAccessPanel error={error} title="사업비 예산" workspace="보고서·공시" />;
  }

  const funding = await loadIncidentalFunding(member.organization_id);
  return (
    <ErpShell activeDetailLabel="사업비 예산" activeLabel="회계·자금" activeWorkspaceLabel="보고서·공시" userLabel={member.display_name}>
      <article className="mx-auto max-w-6xl space-y-5 text-slate-900">
        <header className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <div>
            <p className="text-sm font-semibold text-slate-600">대방동 지역주택조합 · 보고서·공시</p>
            <h1 className="mt-2 text-3xl font-bold">2026년 사업비 예산</h1>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
              <time dateTime="2026-04-18">2026년 4월 18일</time> 정기총회
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">가결</span>
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-sm font-semibold text-slate-600">가결 총액</p>
            <p className="mt-1 text-3xl font-bold text-blue-950">{format(total)}억 원</p>
            <p className="mt-1 text-sm tabular-nums text-slate-600">{format(total * 100_000_000)}원</p>
          </div>
        </header>

        <section aria-label="사업비 예산 내역" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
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
        <section aria-label="부대비용 배정 현황" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <h2 className="text-lg font-bold">부대비용 · 프로젝트 및 운영비 보충 현황</h2>
          {funding ? <dl className="mt-3 grid gap-3 text-sm tabular-nums sm:grid-cols-2 lg:grid-cols-4">
            <div><dt>ERP 외 배정·사용 확인액</dt><dd>{funding.external === null ? "미확인" : `${format(funding.external)}원`}</dd></div>
            <div><dt>ERP 승인액</dt><dd>{format(funding.approved)}원</dd></div>
            <div><dt>작성·승인 대기 예약액</dt><dd>{format(funding.pending)}원</dd></div>
            <div><dt>확인액 기준 예상 잔액</dt><dd className="font-bold text-blue-950">{funding.external === null ? "산정 전" :
              `${format(funding.ceiling - funding.external - funding.approved - funding.pending)}원`}</dd></div>
          </dl> : <p className="mt-2 text-sm">현재 배정 현황을 확인할 수 없습니다.</p>}
          <p className="mt-3 text-sm text-slate-600">ERP 승인액과 예약액에는 프로젝트 직접 사용분과 운영비 보충 신청분이 각각 한 번씩 포함됩니다.</p>
          {funding && funding.revision !== undefined && <>
            <p className="mt-3 font-bold">프로젝트 직접 사용 {funding.projectCount}건 · 승인 {format(funding.projectApproved ?? 0)}원 · 대기 {format(funding.projectPending ?? 0)}원</p>
            <p className="mt-1 text-sm">토지·금융·건축 등 별도 항목 확인 {funding.reviewCount}건은 부대비용에서 제외합니다.</p>
            {funding.external == null
              ? <p className="mt-2 text-sm font-semibold text-amber-800">ERP 외 배정·사용액 확인 전에는 부대비용 지출의 최종결재가 보류됩니다.</p>
              : <p className="mt-2 text-sm">최근 확인 {new Date(funding.confirmedAt!).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {funding.revision}차</p>}
            {member.permissions.includes("ADMIN") && <FundingConfirmation revision={funding.revision} floor={funding.externalFloor ?? 0} />}
          </>}
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-3 px-1 text-sm text-slate-600">
          <p>일반운영 외 프로젝트는 사업비로 집계합니다. 운영비 부족분 보충은 별도 승인이 필요합니다.</p>
          <Link className="font-semibold text-blue-800 underline" href="/finance/reports?section=budget">운영비 예산 보기</Link>
        </footer>
      </article>
    </ErpShell>
  );
}
