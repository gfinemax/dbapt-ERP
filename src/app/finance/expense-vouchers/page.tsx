import { ErpShell } from "@/components/erp-shell";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { ExpenseVoucherQueue } from "@/features/finance/expense-voucher-queue";
import { reimbursementLogout } from "../reimbursements/actions";
import { readExpenseVoucherQueue } from "../expense-resolutions/voucher-preview";

export const dynamic = "force-dynamic";

export default async function ExpenseVouchersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  let actor, rows;
  try {
    actor = await requireExpenseActor("MANAGE");
    rows = await readExpenseVoucherQueue();
  } catch (error) {
    return <FinanceAccessPanel title="지출결의 전표 검증" workspace="전표·증빙" error={error} />;
  }
  return <ErpShell userLabel={actor.display_name} logoutAction={reimbursementLogout} activeLabel="회계·자금"
    activeWorkspaceLabel="전표·증빙" activeDetailLabel="수입·지출 전표관리">
    <ExpenseVoucherQueue key={query} rows={rows} actor={actor.display_name} initialQuery={query}
      preferenceKey={`voucher-review-limit:${actor.organization_id}:${actor.user_id}`} />
  </ErpShell>;
}
