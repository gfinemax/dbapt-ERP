import { ErpShell } from "@/components/erp-shell";
import { Suspense } from "react";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { findAccountingVoucherIdByResolutionId, loadAccountingVoucherPreview, loadAccountingWorkspace } from "@/features/finance/accounting-workspace-repository";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import { AccountingWorkspacePage } from "@/features/finance/accounting-workspace-page";
import {
  FinanceWorkspaceLanding,
  financeWorkspaceLandings,
  parseFinanceWorkspaceKey,
} from "@/features/finance/finance-workspace-landing";
import { reimbursementLogout } from "./reimbursements/actions";
import { normalizeFinanceMonth } from "@/features/finance/expense-resolution-list";

export const dynamic = "force-dynamic";
type FinanceQuery = { month?: string; q?: string; resolutionId?: string; status?: string; voucherId?: string; workspace?: string };

function AccountingLoading() {
  return <section className="rounded-2xl border bg-white p-5" aria-busy="true">
    <h1 className="text-2xl font-bold">수입·지출 전표관리</h1>
    <p className="mt-3 text-sm text-slate-600" role="status">전표를 불러오는 중…</p>
  </section>;
}

async function AccountingVoucherPreview({ member, month }: { member: ReimbursementMember; month: string }) {
  const rows = await loadAccountingVoucherPreview(member, month).catch(() => []);
  if (!rows.length) return <AccountingLoading />;
  return <section className="rounded-2xl border bg-white p-5" aria-busy="true">
    <h1 className="text-2xl font-bold">수입·지출 전표관리</h1>
    <p className="mt-3 text-sm text-slate-600" role="status">최근 전표를 먼저 표시합니다. 전체 목록과 상세정보를 불러오는 중입니다.</p>
    <ul aria-label="최근 전표" className="mt-3 divide-y text-sm">
      {rows.map(row => <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2" key={row.id}>
        <span className="font-semibold">{row.voucher_no}</span><time dateTime={row.voucher_date}>{row.voucher_date}</time>
        <span>{row.approval_status}</span>{row.memo ? <span className="text-slate-600">{row.memo}</span> : null}
      </li>)}
    </ul>
  </section>;
}

async function AccountingContent({ member, query, month }: { member: ReimbursementMember; query: FinanceQuery; month: string }) {
  let workspace;
  let selectedVoucherId;
  try {
    [workspace, selectedVoucherId] = await Promise.all([
      loadAccountingWorkspace(member),
      query.resolutionId ? findAccountingVoucherIdByResolutionId(query.resolutionId, member) : Promise.resolve(query.voucherId),
    ]);
  } catch (error) {
    return <section className="rounded-2xl border bg-white p-5"><h1 className="text-2xl font-bold">수입·지출 전표관리</h1>
      <p role="alert" className="mt-3">{error instanceof Error ? error.message : "전표 자료를 불러오지 못했습니다."}</p>
    </section>;
  }
  return <AccountingWorkspacePage key={selectedVoucherId ?? ""} workspace={workspace} initialVoucherId={selectedVoucherId ?? undefined}
    initialMonth={month} initialSearch={query.q?.slice(0, 100) ?? ""} initialFilter={query.status ?? "ALL"} />;
}

export default async function FinanceRoute({ searchParams }: { searchParams: Promise<FinanceQuery> }) {
  const query = await searchParams;
  const workspaceKey = parseFinanceWorkspaceKey(query.workspace);
  let member; let message;
  try { member = await reimbursementIdentity(); }
  catch (error) { message = error instanceof Error ? error.message : "전표 자료를 불러오지 못했습니다."; }
  const month = normalizeFinanceMonth(query.month);
  const mayShowPreview = !query.q && !query.voucherId && !query.resolutionId && (!query.status || query.status === "ALL");
  const content = workspaceKey ? <FinanceWorkspaceLanding workspaceKey={workspaceKey} />
    : member ? <Suspense fallback={mayShowPreview
      ? <Suspense fallback={<AccountingLoading />}><AccountingVoucherPreview member={member} month={month} /></Suspense>
      : <AccountingLoading />}>
      <AccountingContent member={member} query={query} month={month} />
    </Suspense>
      : <ReimbursementLogin error={message} title="수입·지출 전표관리" description="조합의 전표와 회계 담당 권한을 확인하기 위해 본인 계정으로 로그인해줘." />;
  const activeWorkspace = workspaceKey ? financeWorkspaceLandings[workspaceKey] : undefined;
  return <ErpShell userLabel={member?.display_name ?? "로그인 필요"} logoutAction={reimbursementLogout} activeLabel="회계·자금" activeWorkspaceLabel={activeWorkspace?.label ?? "전표·증빙"} activeDetailLabel={activeWorkspace?.items[0]?.label ?? "수입·지출 전표관리"}><div className="mx-auto max-w-7xl">{content}</div></ErpShell>;
}
