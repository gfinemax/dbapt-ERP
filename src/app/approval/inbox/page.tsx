import { measureServerRead } from "@/lib/measure-server-read";
import type { InboxQuery } from "@/features/finance/expense-inbox-list";
import Link from "next/link";
import { ErpShell } from "@/components/erp-shell";
import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { koreaDate } from "@/features/finance/reimbursement-domain";
import { listInboxDocuments } from "@/features/approval/approval-repository";
import { listExpenseApprovalInboxCandidatesFromSupabase, loadExpenseInboxPage } from "@/features/finance/expense-resolution-repository";
import { loadSmallExpenseWorkspace } from "@/features/approval/small-expense-repository";
import { SmallExpensePage } from "@/features/approval/small-expense-page";
import { ExpenseApprovalInboxPage } from "@/features/finance/expense-approval-inbox-page";
import { amendExpenseAccountingReviewAction, createExpenseEvidenceDownloadUrlAction, loadExpenseAccountingReviewOptionsAction, transitionExpenseApprovalResultAction, transitionExpenseApprovalBatchResultAction, transitionExpenseDisbursementResultAction } from "@/app/finance/expense-resolutions/actions";
import { documentInboxTasks } from "@/features/approval/unified-inbox-model";
import { loadSmallExpenseInbox } from "@/features/approval/small-expense-inbox";
import { loadExpenseResolutionBudgetView } from "@/features/finance/expense-resolution-budget-view";

export const dynamic = "force-dynamic";
const tabs = [["all", "전체 확인대기"], ["general", "기안"], ["expense", "지출결의"], ["small", "소액지출 확인"]];
const box = "rounded-2xl border border-slate-200 bg-white p-5";

export default async function Page({ searchParams }: { searchParams: Promise<InboxQuery & { type?: string; month?: string }> }) {
  const query = await searchParams;
  const type = tabs.some(([key]) => key === query.type) ? query.type! : "all";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month ?? "") ? query.month! : koreaDate().slice(0, 7);
  let viewer;
  try { viewer = await requireReimbursementIdentity(); }
  catch (error) { return <ReimbursementLogin title="통합 결재함" description="본인 계정으로 로그인해줘." error={error instanceof Error ? error.message : "로그인이 필요해."} />; }
  const canReadDocuments = viewer.permissions.some(p => ["ADMIN", "APPROVE", "PAY"].includes(p));
  const results = await Promise.allSettled([
    canReadDocuments && ["all", "general"].includes(type) ? listInboxDocuments() : Promise.resolve([]),
    canReadDocuments && type === "all" ? listExpenseApprovalInboxCandidatesFromSupabase(viewer).then((rows) => {
      if (!rows) throw new Error("지출결의 저장소 연결이 필요해.");
      return { budgetDataError: undefined as string | undefined, budgetProfiles: {}, lookupStatuses: {}, resolutions: rows };
    }) : canReadDocuments && type === "expense" ? measureServerRead("expense-inbox", () => loadExpenseInboxPage(viewer, query)).then(async ({ rows, pagination }) => {
      try {
        const budgetView = await loadExpenseResolutionBudgetView(rows, viewer.organization_id);
        return { ...budgetView, pagination, budgetDataError: undefined as string | undefined };
      } catch (error) {
        console.warn(`[approval-inbox] Budget data unavailable: ${error instanceof Error ? error.message : String(error)}`);
        return {
          pagination,
          budgetDataError: "공식 예산을 불러오지 못했습니다. 예산 미편성으로 판단하지 말고 잠시 후 새로고침해주세요.",
          budgetProfiles: {},
          lookupStatuses: {},
          resolutions: rows,
        };
      }
    }) : Promise.resolve({ budgetDataError: undefined as string | undefined, budgetProfiles: {}, lookupStatuses: {}, resolutions: [] }),
    type === "all" ? loadSmallExpenseInbox(viewer) : Promise.resolve([]),
    type === "small" ? loadSmallExpenseWorkspace(viewer, month) : Promise.resolve(null),
  ]);
  const labels = ["기안", "지출결의", "소액지출 확인대기", "소액지출"];
  const errors = results.flatMap((r, i) => r.status === "rejected" ? [`${labels[i]}: ${r.reason instanceof Error ? r.reason.message : "조회하지 못했어."}`] : []);
  const documents = results[0].status === "fulfilled" ? results[0].value : [];
  const expenseView = results[1].status === "fulfilled" ? results[1].value : { budgetDataError: undefined, lookupStatuses: {}, resolutions: [] };
  const resolutions = expenseView.resolutions;
  const pagination = "pagination" in expenseView ? expenseView.pagination : undefined;
  const smallTasks = results[2].status === "fulfilled" ? results[2].value : [];
  const smallWorkspace = results[3].status === "fulfilled" ? results[3].value : null;
  const tasks = [...documentInboxTasks(viewer, documents, resolutions), ...smallTasks];
  const relatedLinks = (
    <nav aria-label="관련 업무" className="flex flex-col gap-x-4 gap-y-3 lg:flex-row lg:flex-wrap text-xs font-semibold text-slate-600 sm:text-sm [&_a:hover]:text-blue-700 [&_a:hover]:underline">
      <Link href="/approval">기안 목록·이력</Link>
      <Link href="/finance/expenses">지출관리</Link>
      {(canReadDocuments || viewer.permissions.includes("EXPENSE_EDIT")) && <Link href="/finance/expense-resolutions?scope=mine">내 작성문서</Link>}
      <Link href="/finance/expenses/small">소액지출 등록·보완</Link>
    </nav>
  );
  return <ErpShell userLabel={viewer.display_name} activeLabel="기안·결재" activeDetailLabel="통합 결재함"><div className="mx-auto max-w-[1480px] space-y-3">
    <header className="rounded-xl border border-slate-200 bg-white px-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2 sm:pt-4 sm:pb-3">
        <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">통합 결재함</h1>
        <div className="hidden lg:block">{relatedLinks}</div>
        <details className="relative lg:hidden">
          <summary className="cursor-pointer text-sm font-semibold text-slate-600">관련 업무</summary>
          <div className="absolute right-0 z-20 mt-2 w-44 rounded-lg border border-slate-200 bg-white p-4 shadow-lg">{relatedLinks}</div>
        </details>
      </div>
      <nav aria-label="결재 유형" className="flex flex-wrap items-center gap-x-2 border-t border-slate-100 sm:gap-x-6">
        {tabs.map(([key, label]) => (
          <Link key={key} aria-current={type === key ? "page" : undefined}
            className={`border-b-2 py-2.5 text-xs font-semibold sm:text-sm ${type === key ? "border-blue-700 text-blue-700" : "border-transparent text-slate-600 hover:text-blue-700"}`}
            href={`/approval/inbox?${new URLSearchParams({ type: key, ...(key === "small" ? { month } : {}) })}`}>{label}</Link>
        ))}
      </nav>
    </header>
    {errors.map(error => <p key={error} role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900">{error}</p>)}
    {!canReadDocuments && ["general", "expense"].includes(type) ? <p className={box}>기안·지출결의 조회 권한이 필요해. 소액지출은 지정된 담당자 권한으로 확인할 수 있어.</p> : null}
    {["all", "general"].includes(type) && <section className={box}><h2 className="text-lg font-bold">내 확인대기 {errors.length ? "· 조회된 내역" : `· ${tasks.length}건`}</h2>{tasks.length ? <ul className="mt-3 divide-y divide-slate-100">{tasks.map(task => <li key={task.key}><Link className="flex flex-wrap items-center justify-between gap-3 rounded-lg py-4 hover:bg-slate-50" href={task.href}><div><p className="text-xs text-slate-500">{task.label}</p><p className="mt-1 font-semibold">{task.title}</p></div><span className="text-sm tabular-nums">{task.amount.toLocaleString("ko-KR")}원 →</span></Link></li>)}</ul> : <p className="mt-4 text-sm text-slate-600">{errors.length ? "일부 내역을 조회하지 못했어. 위 안내를 확인해줘." : "현재 내 계정에 배정된 확인대기가 없어."}</p>}</section>}
    {type === "expense" && canReadDocuments && results[1].status === "fulfilled" && <ExpenseApprovalInboxPage pagination={pagination} key={JSON.stringify([viewer.user_id, query.id, query.filter, query.sort, query.page])} amendAccountingReview={amendExpenseAccountingReviewAction} budgetDataError={expenseView.budgetDataError} createEvidenceDownloadUrl={createExpenseEvidenceDownloadUrlAction} embedded viewer={viewer} initialResolutions={resolutions} initialDetailId={query.id} loadAccountingReviewOptions={loadExpenseAccountingReviewOptionsAction} transitionApproval={transitionExpenseApprovalResultAction} transitionBatchApproval={transitionExpenseApprovalBatchResultAction} transitionDisbursement={transitionExpenseDisbursementResultAction} />}
    {type === "small" && smallWorkspace && <SmallExpensePage key={`${month}:${smallWorkspace.rows.map(r => `${r.id}:${r.revision}`).join(",")}`} workspace={smallWorkspace} mode="review" />}
  </div></ErpShell>;
}
