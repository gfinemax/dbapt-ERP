import { memo } from "react";
import Link from "next/link";
import type { ExpenseResolutionFilters } from "./expense-resolution-insights";

export const ResolutionFilters = memo(function ResolutionFilters({ filters, onChange, legacySmallExpenseCount }: {
  filters: ExpenseResolutionFilters;
  onChange: (filters: ExpenseResolutionFilters) => void;
  legacySmallExpenseCount: number;
}) {
  return (
    <>
      <div className="mt-3 grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
        <select aria-label="지출 유형 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, expenseKind: event.target.value })} value={filters.expenseKind ?? ""}><option value="">지출 유형 전체</option><option value="GENERAL">일반 지출</option><option value="PERSONAL_REIMBURSEMENT">개인 선지출 정산</option><option value="BANK_POST_APPROVAL">통장 선출금 사후결의</option><option value="RECURRING_BATCH">정기비용 일괄결의</option></select>
        <select aria-label="증빙 상태 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, evidenceStatus: event.target.value })} value={filters.evidenceStatus ?? ""}><option value="">증빙 상태 전체</option><option value="QUALIFIED">적격증빙</option><option value="GENERAL">일반증빙</option><option value="ALTERNATIVE">대체증빙</option><option value="DEFICIENT">증빙불비</option><option value="NONE">증빙 없음</option></select>
        <select aria-label="사후결의 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, postApproval: event.target.value })} value={filters.postApproval ?? ""}><option value="">사후결의 전체</option><option value="YES">사후결의</option><option value="NO">사전결의</option></select>
        <select aria-label="통장거래 연결 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, bankLinked: event.target.value })} value={filters.bankLinked ?? ""}><option value="">통장연결 전체</option><option value="YES">연결됨</option><option value="NO">미연결</option></select>
        <input aria-label="개인 선지출자 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, spender: event.target.value })} placeholder="개인 선지출자" value={filters.spender ?? ""} />
        <input aria-label="계정과목 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, accountTitle: event.target.value })} placeholder="계정과목" value={filters.accountTitle ?? ""} />
        <input aria-label="거래처 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, vendor: event.target.value })} placeholder="거래처" value={filters.vendor ?? ""} />
        <select aria-label="결재상태 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, approvalStatus: event.target.value })} value={filters.approvalStatus ?? ""}>
          <option value="">결재상태 전체</option><option>작성중</option><option value="승인대기">결재진행</option><option value="승인완료">결재완료</option><option>반려</option>
        </select>
        <select aria-label="지급상태 필터" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, paymentStatus: event.target.value })} value={filters.paymentStatus ?? ""}>
          <option value="">지급상태 전체</option><option>지급전</option><option>지급대기</option><option>부분지급</option><option>지급완료</option><option>보류</option>
        </select>
        <input aria-label="작성일 시작" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, dateFrom: event.target.value })} type="date" value={filters.dateFrom ?? ""} />
        <input aria-label="작성일 종료" className="rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm" onChange={(event) => onChange({ ...filters, dateTo: event.target.value })} type="date" value={filters.dateTo ?? ""} />
        <label className="flex items-center gap-2 rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm font-semibold"><input checked={filters.overdueOnly ?? false} onChange={(event) => onChange({ ...filters, overdueOnly: event.target.checked })} type="checkbox" />정산기한 경과만</label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Link className="font-semibold text-[var(--color-deep-cobalt)] hover:underline" href="/finance/expenses/small">소액지출 등록은 지출관리에서 →</Link>
        {legacySmallExpenseCount > 0 ? (
          <button
            aria-pressed={filters.pettyCashBatch === "YES"}
            className={`rounded-full border px-3 py-1.5 font-semibold ${filters.pettyCashBatch === "YES" ? "border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]" : "border-[var(--color-soft-border)] bg-white text-[var(--color-stone)]"}`}
            onClick={() => onChange({ ...filters, pettyCashBatch: filters.pettyCashBatch === "YES" ? "" : "YES" })}
            type="button"
          >
            기존 소액 일괄결의 {legacySmallExpenseCount}건
          </button>
        ) : null}
      </div>
    </>
  );
});
