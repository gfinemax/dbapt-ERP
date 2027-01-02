import { expenseReviewChecks } from "@/features/finance/expense-payment-review.server";
import { measureServerRead } from "@/lib/measure-server-read";
import type { InboxQuery } from "@/features/finance/expense-inbox-list";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { inboxReminder } from "@/features/attendance/reminder";
import { InboxCount, InboxTabs } from "@/features/approval/inbox-tabs";
import { TaskList } from "@/features/approval/task-list";
import { ErpShell } from "@/components/erp-shell";
import { DashboardApprovalCount } from "@/components/dashboard-approval-count";
import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { koreaDate } from "@/features/finance/reimbursement-domain";
import { listInboxDocuments } from "@/features/approval/approval-repository";
import { listExpenseApprovalInboxCandidatesFromSupabase, loadExpenseInboxPage } from "@/features/finance/expense-resolution-repository";
import { loadSmallExpenseWorkspace } from "@/features/approval/small-expense-repository";
import { SmallExpensePage } from "@/features/approval/small-expense-page";
import { ExpenseApprovalInboxPage } from "@/features/finance/expense-approval-inbox-page";
import { amendExpenseAccountingReviewAction, createExpenseEvidenceDownloadUrlAction, loadExpenseAccountingReviewOptionsAction, transitionExpenseApprovalResultAction, transitionExpenseApprovalBatchResultAction } from "@/app/finance/expense-resolutions/actions";
import { documentInboxTasks, inboxTotals } from "@/features/approval/unified-inbox-model";
import { loadSmallExpenseInbox } from "@/features/approval/small-expense-inbox";
import { loadExpenseResolutionBudgetView } from "@/features/finance/expense-resolution-budget-view";

export const dynamic = "force-dynamic";
const tabs = ["all", "general", "expense", "small"];
const box = "rounded-2xl border border-slate-200 bg-white p-5";

async function inboxBudgets(rows: Awaited<ReturnType<typeof loadExpenseInboxPage>>["rows"], organizationId: string) {
  try {
    const { resolutions } = await loadExpenseResolutionBudgetView(rows, organizationId);
    return { snapshots: Object.fromEntries(resolutions.map(row => [row.id, row.budgetSnapshot])) };
  } catch (error) {
    console.warn("[approval-inbox] Budget data unavailable", error instanceof Error ? error.message : "unknown");
    return { snapshots: {}, error: "공식 예산을 불러오지 못했습니다. 예산 미편성으로 판단하지 말고 잠시 후 새로고침해주세요." };
  }
}

export default async function Page({ searchParams }: { searchParams: Promise<InboxQuery & { type?: string; month?: string }> }) {
  const query = { ...await searchParams };
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month ?? "") ? query.month! : koreaDate().slice(0, 7);
  let viewer: Awaited<ReturnType<typeof requireReimbursementIdentity>>;
  try { viewer = await requireReimbursementIdentity(); }
  catch (error) { return <ReimbursementLogin title="통합 결재함" description="본인 계정으로 로그인해줘." error={error instanceof Error ? error.message : "로그인이 필요해."} />; }
  const canReadDocuments = viewer.permissions.some(p => ["ADMIN", "APPROVE", "PAY"].includes(p));
  const canReadExpenses = canReadDocuments || viewer.permissions.includes("ACCOUNTING");
  const preference = "erp-inbox-" + viewer.organization_id + "-" + viewer.user_id;
  const saved = (await cookies()).get(preference)?.value ?? "";
  const [last, options] = saved.split("|");
  const type = tabs.includes(query.type ?? "") ? query.type! : !query.type && tabs.includes(last) ? last : "all";
  const previous = new URLSearchParams(options);
  if (type === "expense") {
    query.filter = "내 결재대기";
    query.sort ??= previous.get("sort") ?? undefined;
    query.view ??= previous.get("view") ?? undefined;
    if (!query.type) query.period = previous.get("period") ?? undefined;
  }
  const prefs = new URLSearchParams();
  for (const field of ["view", "period", "sort"] as const) {
    const value = type === "expense" ? query[field] : previous.get(field);
    if (value && /^(monthly|list|\d{4}-\d{2}|(createdAt|actualExpenseDate)\.(asc|desc))$/.test(value)) prefs.set(field, value);
  }
  const expense = prefs.size ? "&" + prefs : "";
  const results = await Promise.allSettled([
    canReadDocuments && ["all", "general"].includes(type) ? listInboxDocuments() : Promise.resolve([]),
    canReadExpenses && type === "all" ? listExpenseApprovalInboxCandidatesFromSupabase(viewer).then((rows) => {
      if (!rows) throw new Error("지출결의 저장소 연결이 필요해.");
      return { resolutions: rows };
    }) : canReadExpenses && type === "expense" ? measureServerRead("expense-inbox", () => loadExpenseInboxPage(viewer, query)).then(({ rows, pagination }) => ({
      pagination, resolutions: rows, budgets: inboxBudgets(rows, viewer.organization_id),
      reviewPromise: expenseReviewChecks(viewer.organization_id, rows.map(row => row.id)),
    })) : Promise.resolve({ resolutions: [] }),
    type === "all" || type === "small" ? loadSmallExpenseInbox(viewer) : Promise.resolve([]),
    type === "small" && query.month ? loadSmallExpenseWorkspace(viewer, month) : Promise.resolve(null),
  ]);
  const labels = ["기안", "지출결의", "소액지출 확인대기", "소액지출"];
  const errors = results.flatMap((r, i) => r.status === "rejected" ? [`${labels[i]}: ${r.reason instanceof Error ? r.reason.message : "조회하지 못했어."}`] : []);
  const documents = results[0].status === "fulfilled" ? results[0].value : [];
  const expenseView = results[1].status === "fulfilled" ? results[1].value : { resolutions: [] };
  const resolutions = expenseView.resolutions;
  const pagination = "pagination" in expenseView ? expenseView.pagination : undefined;
  const smallTasks = results[2].status === "fulfilled" ? results[2].value : [];
  const smallWorkspace = results[3].status === "fulfilled" ? results[3].value : null;
  const tasks = [...documentInboxTasks(viewer, documents, resolutions), ...smallTasks];
  const counts = {
    general: results[0].status === "rejected" ? null : tasks.filter(t => t.kind === "general").length,
    expense: results[1].status === "rejected" ? null : pagination?.summary.myPendingCount ?? tasks.filter(t => t.kind === "expense").length,
    small: results[2].status === "rejected" ? null : smallTasks.length,
  };
  // Other tabs' badges must not delay the active list or repeat its reads.
  async function otherCounts() {
    const [general, expense, small] = await Promise.all([
      canReadDocuments && type !== "general" ? listInboxDocuments().then(rows => documentInboxTasks(viewer, rows, []).length).catch(() => null) : counts.general,
      canReadExpenses && type !== "expense" ? listExpenseApprovalInboxCandidatesFromSupabase(viewer).then(rows => rows ? documentInboxTasks(viewer, [], rows).length : null).catch(() => null) : counts.expense,
      type !== "small" ? loadSmallExpenseInbox(viewer).then(rows => rows.length).catch(() => null) : counts.small,
    ]);
    return inboxTotals({ general, expense, small });
  }
  const badges = type === "all" ? inboxTotals(counts) : otherCounts();
  const pending = "then" in badges ? badges.then(summary => summary.all) : badges.all;
  return <ErpShell approvalCount={<Suspense fallback="…"><InboxCount counts={badges} name="all" /></Suspense>} userLabel={viewer.display_name} activeLabel="기안·결재" activeDetailLabel="통합 결재함"><div className="mx-auto max-w-[1480px] space-y-3">
    <Suspense fallback={null}>
      <DashboardApprovalCount accountKey={viewer.organization_id + ":" + viewer.user_id} count={pending} />
    </Suspense>
    <header className="rounded-xl border border-slate-200 bg-white px-4 sm:px-5">
      <h1 className="py-3 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">통합 결재함</h1>
      <InboxTabs type={type} counts={badges} preference={preference} expense={expense} />
    </header>
    {type==="all" && <Suspense fallback={null}>{inboxReminder()}</Suspense>}
    {errors.map(error => <p key={error} role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900">{error}</p>)}
    {((type === "general" && !canReadDocuments) || (type === "expense" && !canReadExpenses)) ? <p className={box}>기안·지출결의 조회 권한이 필요해. 소액지출은 지정된 담당자 권한으로 확인할 수 있어.</p> : null}
    {(type === "all" || (type === "general" && canReadDocuments) || (type === "small" && !query.month)) && <TaskList key={type} tasks={tasks} partial={errors.length > 0}
      monthLink={type === "small" ? "/approval/inbox?type=small&month=" + month : undefined} />}
    {type === "expense" && canReadExpenses && results[1].status === "fulfilled" && <ExpenseApprovalInboxPage reviewPromise={"reviewPromise" in expenseView ? expenseView.reviewPromise : undefined} pagination={pagination} key={JSON.stringify([viewer.user_id, query.id, query.filter, query.sort, query.view, query.period, query.page])} amendAccountingReview={amendExpenseAccountingReviewAction} budgets={"budgets" in expenseView ? expenseView.budgets : undefined} createEvidenceDownloadUrl={createExpenseEvidenceDownloadUrlAction} embedded viewer={viewer} initialResolutions={resolutions} initialDetailId={query.id} loadAccountingReviewOptions={loadExpenseAccountingReviewOptionsAction} transitionApproval={transitionExpenseApprovalResultAction} transitionBatchApproval={transitionExpenseApprovalBatchResultAction} />}
    {type === "small" && smallWorkspace && <SmallExpensePage key={`${month}:${smallWorkspace.rows.map(r => `${r.id}:${r.revision}`).join(",")}`} workspace={smallWorkspace} mode="review" />}
  </div></ErpShell>;
}
