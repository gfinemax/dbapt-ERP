import Link from "next/link";
import type { ReimbursementMember } from "./reimbursement-domain";
import { reimbursementDb } from "./reimbursement-repository";

export async function UnclassifiedExpenses({ member, page }: { member: ReimbursementMember; page: number }) {
  if (!member.active || !member.permissions.some(p => ["ADMIN", "APPROVE", "PAY", "CLOSE", "SENIOR"].includes(p))) return null;
  const size = 20;
  const start = (page - 1) * size;
  const { data, count, error } = await reimbursementDb().schema("finance").from("workflow_transactions")
    .select("id,source_kind,source_id,title,amount", { count: "exact" })
    .eq("organization_id", member.organization_id).eq("route", "UNKNOWN")
    .order("updated_at", { ascending: false }).order("id").range(start, start + size - 1);
  if (error || count === null) return <p role="alert">미분류 지출을 불러오지 못했습니다.</p>;
  if (!count) return null;
  return (
    <details className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4" open={page > 1}>
      <summary className="cursor-pointer font-bold">처리 경로 미분류 {count}건</summary>
      <p className="my-2 text-sm">거래를 선택해 원본과 처리 경로를 확인하세요.</p>
      <ul className="divide-y divide-amber-200">
        {data?.map(row => (
          <li key={row.id}>
            <Link className="flex justify-between gap-3 py-2 hover:underline"
              href={`/finance/expenses?${new URLSearchParams({ source_kind: row.source_kind, source_id: row.source_id })}`}>
              <span>{row.title || row.source_kind}</span>
              <span>{Number(row.amount).toLocaleString("ko-KR")}원</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex gap-4 text-sm font-semibold">
        {page > 1 && <Link href={`/finance/expense-entry?pendingPage=${page - 1}`}>이전</Link>}
        {start + size < count && <Link href={`/finance/expense-entry?pendingPage=${page + 1}`}>다음</Link>}
      </div>
    </details>
  );
}
