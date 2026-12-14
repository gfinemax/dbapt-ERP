"use client";

import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock3,
  DatabaseZap,
  Download,
  ExternalLink,
  Landmark,
  MoreVertical,
  Settings2,
  TriangleAlert,
  X,
} from "lucide-react";
import { Suspense, use, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { expenseApprovalChangedEvent } from "@/features/finance/expense-approval-notifications";

import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import type { buildApprovalDashboard } from "@/features/approval/approval-dashboard";
import { formatMeasure } from "./dashboard-rates";
import type { WorkList } from "./today-work";
import type { ApprovalBudgetSummary } from "@/features/approval/approval-repository";
import {
  cashFlowWidget,
  dashboardActivity,
  dashboardModules,
  dashboardTasks,
  dashboardWarnings,
  buildDashboardStats,
  depositBalanceWidget,
  integrationStatuses,
  type DashboardStat,
  type CashFlowViewMode,
  type Tone,
} from "./dashboard-data";

const toneClasses: Record<Tone, string> = {
  blue: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  orange: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  purple: "bg-[var(--color-lilac-mist)] text-[var(--color-amethyst)]",
  mustard: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  green: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  neutral: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
};

const statusClasses = {
  정상: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  지연: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  확인: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
};

const cashFlowChartKeys: Record<
  CashFlowViewMode,
  keyof typeof cashFlowWidget.chart
> = {
  일별: "daily",
  월별: "monthly",
  분기별: "quarterly",
};

const ringClasses: Record<Tone, string> = {
  blue: "text-[var(--color-deep-cobalt)]",
  orange: "text-[var(--color-tangerine)]",
  purple: "text-[var(--color-amethyst)]",
  mustard: "text-[var(--color-mustard)]",
  green: "text-[var(--color-green-ink)]",
  neutral: "text-[var(--color-stone)]",
};

const dashboardClockFormatter = new Intl.DateTimeFormat("ko-KR", {
  day: "2-digit",
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Seoul",
  weekday: "short",
  year: "numeric",
});

function formatDashboardClock(date: Date) {
  const parts = Object.fromEntries(
    dashboardClockFormatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${parts.year}.${parts.month}.${parts.day}`,
    dateTime: `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
    weekday: parts.weekday,
  };
}

function isPercentStat(
  stat: DashboardStat,
): stat is Extract<DashboardStat, { kind: "percent" }> {
  return stat.kind === "percent";
}

type ApprovalData = Omit<ReturnType<typeof buildApprovalDashboard>, "tasks">;
type ApprovalSource = ApprovalData | Promise<ApprovalData>;

function ApprovalOverview({ data }: { data: ApprovalSource }) {
  const approvalDashboard = "then" in data ? use(data) : data;
  return <>
    <section
      aria-label="기안·결재 업무 요약"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {approvalDashboard.cards.map((card) => (
        <Link
          className="rounded-2xl border border-[var(--color-soft-border)] bg-white p-5 shadow-[var(--shadow-air)] transition hover:-translate-y-0.5"
          href={card.href}
          key={card.label}
        >
          <p className="text-sm font-bold text-[var(--color-stone)]">
            {card.label}
          </p>
          <p className="mt-2 text-3xl font-bold">{card.count === null ? "조회 불가" : `${card.count.toLocaleString("ko-KR")}건`}</p>
          <p className="mt-2 text-xs text-[var(--color-deep-cobalt)]">
            {card.note}
          </p>
        </Link>
      ))}
    </section>
  </>;
}

const workBatchSize = 5;

export function TodayWorkTable({ work }: { work: WorkList | Promise<WorkList> }) {
  const { rows, unavailable } = "then" in work ? use(work) : work;
  const [limit, setLimit] = useState(workBatchSize);
  const listId = useId();
  const expanded = limit > 0;
  return (
    <section aria-label="오늘의 업무 목록" className="rounded-2xl border border-[var(--color-soft-border)] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold">오늘의 업무 <span className="text-[var(--color-deep-cobalt)]">{unavailable.length ? "조회된 " : "총 "}{rows.length.toLocaleString("ko-KR")}건</span></h2>
            <button type="button" aria-expanded={expanded} aria-controls={listId}
              onClick={() => setLimit(expanded ? 0 : workBatchSize)}
              className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              {expanded ? "목록 접기" : "목록 펼치기"}
              <ChevronDown aria-hidden="true" className={expanded ? "size-4 rotate-180" : "size-4"} />
            </button>
          </div>
          <p hidden={!expanded} className="text-sm text-[var(--color-stone)]">
            내가 처리할 업무를 먼저 표시하고, 기한이 지난 건은 긴급으로 표시합니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className="rounded-full border border-[var(--color-soft-border)] px-3 py-2 text-xs font-bold"
            href="/approval/new"
          >
            기안 작성
          </Link>
          <Link
            className="rounded-full border border-[var(--color-soft-border)] px-3 py-2 text-xs font-bold"
            href="/approval/new?type=EXPENSE"
          >
            지출품의 작성
          </Link>
          <Link
            className="rounded-full border border-[var(--color-soft-border)] px-3 py-2 text-xs font-bold"
            href="/finance/exp"
          >
            지출결의서 작성
          </Link>
          <Link
            className="rounded-full border border-[var(--color-soft-border)] px-3 py-2 text-xs font-bold"
            href="/approval/small-expense"
          >
            소액경비 등록
          </Link>
        </div>
      </div>
      {unavailable.length > 0 && <p role="alert" className="mt-3 text-sm text-amber-800">{unavailable.join(", ")} 자료를 불러오지 못했습니다.</p>}
      <div id={listId} hidden={!expanded}>
        {!rows.length ? (unavailable.length ? null : (
          <p className="mt-4 rounded-xl bg-[var(--color-cloud-veil)] p-4 text-sm text-[var(--color-stone)]">
            현재 처리할 업무가 없습니다.
          </p>
        )) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead>
                <tr className="text-xs text-[var(--color-stone)]">
                  {[
                    "우선순위",
                    "문서명",
                    "문서번호",
                    "현재 상태",
                    "금액",
                    "처리기한",
                    "담당자",
                    "실행",
                  ].map((label) => (
                    <th className="px-3 py-2" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-soft-border)]">
                {rows.slice(0, limit).map(row => (
                  <tr key={row.key}>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-1 text-xs font-bold ${row.priority === "긴급" ? "bg-red-100 text-red-800" : row.priority === "주의" ? "bg-amber-100 text-amber-900" : "bg-slate-100"}`}>{row.priority}</span>
                    </td>
                    <td className="px-3 py-3 font-bold">{row.title}</td>
                    <td className="px-3 py-3">{row.number || "—"}</td>
                    <td className="px-3 py-3">{row.status}</td>
                    <td className="px-3 py-3">{row.amount.toLocaleString("ko-KR")}원</td>
                    <td className="px-3 py-3">{row.due || "—"}</td>
                    <td className="px-3 py-3">{row.owner}</td>
                    <td className="px-3 py-3"><Link prefetch={false} className="font-bold text-[var(--color-deep-cobalt)]" href={row.href}>{row.action}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > workBatchSize && (
          <div className="mt-4 flex gap-2">
            {limit < rows.length && (
              <button type="button" className="flex-1 rounded-xl bg-slate-50 py-3 text-sm font-semibold hover:bg-slate-100"
                onClick={() => setLimit(current => current + workBatchSize)}>
                더보기 ({limit}/{rows.length})
              </button>
            )}
            {limit > workBatchSize && (
              <button type="button" className="grow rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold hover:bg-slate-50"
                onClick={() => setLimit(workBatchSize)}>
                처음 {workBatchSize}건만 보기
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function ApprovalAlerts({ data }: { data: ApprovalSource }) {
  const approvalDashboard = "then" in data ? use(data) : data;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {approvalDashboard.alerts.length
        ? approvalDashboard.alerts.map((warning) => (
            <Link
              className="rounded-xl border border-[var(--color-soft-border)] bg-white p-4"
              href={warning.href}
              key={`${warning.documentId}-${warning.label}`}
            >
              <span
                className={`mb-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${warning.severity === "긴급" ? toneClasses.orange : toneClasses.mustard}`}
              >
                {warning.severity} · {warning.label}
              </span>
              <p className="text-sm leading-6 text-[var(--color-stone)]">
                {warning.detail}
              </p>
            </Link>
          ))
        : dashboardWarnings.map((warning) => (
            <article
              className="rounded-xl border border-[var(--color-soft-border)] bg-white p-4"
              key={warning.title}
            >
              <span
                className={`mb-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${toneClasses[warning.tone]}`}
              >
                {warning.title}
              </span>
              <p className="text-sm leading-6 text-[var(--color-stone)]">
                {warning.detail}
              </p>
            </article>
          ))}
    </div>
  );
}

type DashboardPageProps = {
  work?: WorkList | Promise<WorkList>;
  approvalBudget?: ApprovalBudgetSummary | Promise<ApprovalBudgetSummary | null>;
  approvalDashboard?: ApprovalSource;
  dashboardStats?: DashboardStat[] | Promise<DashboardStat[]>;
  logoutAction?: () => Promise<void>;
  userLabel?: string;
};

export function DashboardPage({
  work = { rows: [], unavailable: [] },
  approvalBudget = { approved: 0, available: 0, executed: 0, reserved: 0 },
  approvalDashboard = { cards: [], alerts: [], documentsUnavailable: false },
  dashboardStats: stats = buildDashboardStats(),
  logoutAction,
  userLabel = "로그인 필요",
}: DashboardPageProps = {}) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => router.refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 300_000);
    window.addEventListener("focus", refresh);
    window.addEventListener(expenseApprovalChangedEvent, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(expenseApprovalChangedEvent, refresh);
    };
  }, [router]);
  const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false);


  return (
    <ErpShell logoutAction={logoutAction} userLabel={userLabel}>
      <div className="mx-auto flex max-w-[1480px] flex-col gap-6">
        <section className="flex flex-col gap-4 rounded-[28px] border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 shadow-[var(--shadow-air)] lg:flex-row lg:items-end lg:justify-between lg:p-7">
          <div className="max-w-3xl">
            <p className="mb-3 inline-flex rounded-full bg-[var(--color-morning-tint)] px-3 py-1 text-xs font-semibold text-[var(--color-deep-cobalt)]">
              ERP Core + 읽기 중심 연동 대시보드
            </p>
            <h1 className="text-3xl font-bold tracking-normal sm:text-4xl">
              대방동 지역주택조합 ERP
            </h1>
            <p className="mt-3 text-base leading-7 text-[var(--color-stone)]">
              조합원, 총회, 토지, 수지분석 현황을 한 화면에서 확인하고 외부
              모듈의 연동 상태를 추적합니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]"
              size="lg"
            >
              <Download className="size-4" />
              보고서 내보내기
            </Button>
            <Button className="rounded-full" size="lg" variant="outline">
              연동 설정
              <ArrowUpRight className="size-4" />
            </Button>
          </div>
        </section>

        <Suspense fallback={<div role="status" className="rounded-2xl bg-white p-5">운영 지표를 불러오는 중…</div>}>
          <DashboardMetrics stats={stats} />
        </Suspense>

        <Suspense fallback={<div role="status" className="min-h-80 rounded-2xl bg-white p-5">결재 문서를 불러오는 중…</div>}>
          <ApprovalOverview data={approvalDashboard} />
        </Suspense>

        <Suspense fallback={<div role="status" className="rounded-2xl bg-white p-5">오늘의 업무를 불러오는 중…</div>}>
          <TodayWorkTable work={work} />
        </Suspense>

        <CashFlowProcessingWidget
          onOpenSettings={() => setIsPeriodModalOpen(true)}
        />
        <Suspense fallback={<div role="status" className="rounded-2xl bg-white p-5">예산 현황을 불러오는 중…</div>}>
          <DashboardBudget summary={approvalBudget} />
        </Suspense>
        <DepositBalanceWidget />

        <section className="grid gap-6 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">주의 필요</h2>
                <p className="text-sm text-[var(--color-stone)]">
                  오늘 바로 확인해야 할 운영 리스크입니다.
                </p>
              </div>
              <TriangleAlert className="size-5 text-[var(--color-tangerine)]" />
            </div>
            <Suspense fallback={<p role="status">주의 항목을 확인하는 중…</p>}>
              <ApprovalAlerts data={approvalDashboard} />
            </Suspense>
          </div>

          <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">연동 상태</h2>
                <p className="text-sm text-[var(--color-stone)]">
                  5개 외부 모듈의 읽기 연동 기준입니다.
                </p>
              </div>
              <DatabaseZap className="size-5 text-[var(--color-deep-cobalt)]" />
            </div>
            <div className="space-y-3">
              {integrationStatuses.map((item) => (
                <div
                  className="flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3"
                  key={item.source}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {item.source}
                    </p>
                    <p className="text-xs text-[var(--color-fog)]">
                      {item.module} · {item.lastSync}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses[item.status]}`}
                  >
                    {item.source === "db-landon" ? <Suspense fallback="조회 중"><RateSummary stats={stats} label="토지 확보율" status /></Suspense> : item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
            <div className="mb-4">
              <h2 className="text-xl font-bold">모듈 요약</h2>
              <p className="text-sm text-[var(--color-stone)]">
                기존 앱은 전문 모듈로 유지하고 ERP에서 상태를 관제합니다.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {dashboardModules.map((module) => (
                <article
                  className="group rounded-2xl border border-[var(--color-soft-border)] bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-air)]"
                  key={module.name}
                >
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <span
                      className={`rounded-2xl px-3 py-2 text-xs font-bold ${toneClasses[module.tone]}`}
                    >
                      {module.source}
                    </span>
                    <ExternalLink className="size-4 text-[var(--color-fog)] transition group-hover:text-[var(--color-midnight-ink)]" />
                  </div>
                  <h3 className="text-lg font-bold">{module.name}</h3>
                  <p className="mt-2 min-h-12 text-sm leading-6 text-[var(--color-stone)]">
                    {module.description}
                  </p>
                  <p className="mt-4 text-sm font-semibold text-[var(--color-midnight-ink)]">
                    {module.metric === "지출결의 승인대기" ? <ExpensePendingLink stats={stats} />
                      : ["납부율", "토지 확보율"].includes(module.metric)
                        ? <Suspense fallback={module.metric}><RateSummary stats={stats} label={module.metric} /></Suspense>
                        : module.metric}
                  </p>
                </article>
              ))}
            </div>
          </div>

          <aside className="grid gap-6">
            <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
              <h2 className="text-xl font-bold">기타 업무 안내</h2>
              <div className="mt-4 space-y-3">
                {dashboardTasks.map((task) => (
                  <div className="rounded-xl bg-white p-4" key={task.title}>
                    <p className="text-sm font-semibold">{task.title}</p>
                    <p className="mt-1 text-xs text-[var(--color-stone)]">
                      {task.description === "지출결의 승인대기" ? <ExpensePendingLink stats={stats} /> : task.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
              <h2 className="text-xl font-bold">최근 변경 이력</h2>
              <div className="mt-4 space-y-4">
                {dashboardActivity.map((activity) => (
                  <div
                    className="flex gap-3"
                    key={`${activity.time}-${activity.text}`}
                  >
                    <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-morning-tint)]">
                      {activity.text.includes("지연") ? (
                        <Clock3 className="size-3.5 text-[var(--color-tangerine)]" />
                      ) : (
                        <CheckCircle2 className="size-3.5 text-[var(--color-deep-cobalt)]" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[var(--color-fog)]">
                        {activity.time}
                      </p>
                      <p className="text-sm leading-6 text-[var(--color-stone)]">
                        {activity.text}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </section>
      </div>

      {isPeriodModalOpen ? (
        <PeriodSettingsDialog onClose={() => setIsPeriodModalOpen(false)} />
      ) : null}
    </ErpShell>
  );
}

function RateSummary({ stats, label, status = false }: {
  stats: DashboardStat[] | Promise<DashboardStat[]>; label: string; status?: boolean;
}) {
  const values = Array.isArray(stats) ? stats : use(stats);
  const stat = values.find(item => item.label === label);
  if (stat?.kind !== "percent") return null;
  const rate = "then" in stat.rate ? use(stat.rate) : stat.rate;
  if (status) return rate.percent === null ? rate.reason : "정상";
  return <Link className="hover:underline" href={stat.href}>{label} {rate.percent === null ? rate.reason : rate.percent.toFixed(1) + "%"}</Link>;
}

function ExpensePendingValue({ stats }: { stats: DashboardStat[] | Promise<DashboardStat[]> }) {
  const values = Array.isArray(stats) ? stats : use(stats);
  return values.find(stat => stat.label === "지출결의 승인대기")?.value ?? "조회 불가";
}

function ExpensePendingLink({ stats }: { stats: DashboardStat[] | Promise<DashboardStat[]> }) {
  return <Link href="/approval/inbox?type=expense" className="hover:underline">
    지출결의 승인대기 <Suspense fallback="…"><ExpensePendingValue stats={stats} /></Suspense>
  </Link>;
}

function DashboardMetrics({ stats }: { stats: DashboardStat[] | Promise<DashboardStat[]> }) {
  return <DashboardKpiSummary dashboardStats={Array.isArray(stats) ? stats : use(stats)} />;
}

function DashboardBudget({ summary }: { summary: NonNullable<DashboardPageProps["approvalBudget"]> }) {
  const approvalBudget = "then" in summary ? use(summary) : summary;
  if (!approvalBudget) return <p className="rounded-xl bg-white p-4 text-sm">예산 현황을 확인할 수 없습니다.</p>;
  return <>
  <section className="rounded-2xl border border-[var(--color-soft-border)] bg-white p-5">
    <div className="flex items-center justify-between">
      <div>
        <h2 className="text-xl font-bold">예산 현황</h2>
        <p className="text-sm text-[var(--color-stone)]">
          집행예정액은 실제 집행액과 분리해 표시해.
        </p>
      </div>
      <Link
        className="text-sm font-bold text-[var(--color-deep-cobalt)]"
        href="/approval?view=execution"
      >
        구성 문서 보기
      </Link>
    </div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["편성예산", approvalBudget.approved],
        ["실제 집행액", approvalBudget.executed],
        ["승인된 집행예정액", approvalBudget.reserved],
        [approvalBudget.unresolvedCount ? "귀속 확인분 잔액" : "실질 사용 가능액", approvalBudget.available],
      ].map(([label, amount]) => (
        <div
          className="rounded-xl bg-[var(--color-cloud-veil)] p-4"
          key={String(label)}
        >
          <p className="text-xs font-bold text-[var(--color-stone)]">
            {label}
          </p>
          <p className="mt-1 text-lg font-bold">
            {Number(amount).toLocaleString("ko-KR")}원
          </p>
        </div>
      ))}
    </div>
  </section>
  {!!approvalBudget.unresolvedCount&&<p className="rounded-xl bg-amber-50 p-4 text-sm">예산 귀속 확인 필요 {approvalBudget.unresolvedCount}건 · 집행액과 잔액은 확인된 내역 기준이야. <Link className="underline" href="/finance/reimbursements?tab=budgets">월 예산·마감에서 확인</Link></p>}
  </>;
}

function DashboardKpiSummary({
  dashboardStats,
}: {
  dashboardStats: DashboardStat[];
}) {
  const percentStats = dashboardStats.filter(isPercentStat);
  const tableStats = dashboardStats.filter((stat) => !isPercentStat(stat));

  return (
    <section
      aria-label="핵심 운영 지표"
      className="grid gap-4 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-4 shadow-[var(--shadow-air)] 2xl:grid-cols-[minmax(330px,0.8fr)_1.2fr]"
    >
      <div className="min-w-0">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">핵심 운영 지표</h2>
          <span className="rounded-full bg-[var(--color-cloud-veil)] px-2.5 py-1 text-xs font-semibold text-[var(--color-stone)]">
            5분마다 갱신
          </span>
        </div>
        <div className="overflow-hidden rounded-lg border border-[var(--color-soft-border)]">
          <table
            aria-label="핵심 운영 지표 요약"
            className="w-full table-fixed text-left text-sm"
          >
            <thead className="bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]">
              <tr>
                <th className="px-3 py-2 font-bold" scope="col">
                  지표
                </th>
                <th className="px-3 py-2 font-bold" scope="col">
                  값
                </th>
                <th className="px-3 py-2 font-bold" scope="col">
                  기준
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-soft-border)] bg-white">
              {tableStats.map((stat) => (
                <tr key={stat.label}>
                  <th
                    className="px-3 py-2 text-xs font-bold text-[var(--color-stone)]"
                    scope="row"
                  >
                    {stat.label}
                  </th>
                  <td className="px-3 py-2 text-lg font-bold tracking-normal">
                    {stat.label === "지출결의 승인대기" ? <Link href="/approval/inbox?type=expense" className="hover:underline">{stat.value}</Link> : stat.value}
                  </td>
                  <td className="truncate px-3 py-2 text-xs font-semibold">
                    <span
                      className={`rounded-full px-2 py-1 ${toneClasses[stat.tone]}`}
                    >
                      {stat.description}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {percentStats.map((stat) => (
          <Suspense key={stat.label} fallback={<div role="status" className="rounded-xl border p-3 text-sm">{stat.label} 조회 중…</div>}>
            <CircularKpi stat={stat} />
          </Suspense>
        ))}
      </div>
    </section>
  );
}

function CircularKpi({
  stat,
}: {
  stat: Extract<DashboardStat, { kind: "percent" }>;
}) {
  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const rate = "then" in stat.rate ? use(stat.rate) : stat.rate;
  const percent = rate.percent;
  const value = percent === null ? "—" : percent.toFixed(1) + "%";
  const progressOffset = circumference * (1 - Math.min(100, percent ?? 0) / 100);
  const area = stat.source === "land";

  return (
    <Link href={stat.href} target={area ? "_blank" : undefined} rel={area ? "noopener noreferrer" : undefined}
      className="flex min-w-0 flex-col items-center gap-1 rounded-xl border border-[var(--color-soft-border)] bg-white px-3 py-3 hover:border-[var(--color-deep-cobalt)] focus-visible:outline-2">
      <div className="flex w-full items-center justify-between gap-1">
        <span className="whitespace-nowrap text-sm font-bold">{stat.label}</span>
        <ArrowUpRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
      </div>
      <div
        aria-label={percent === null ? undefined : stat.label + " " + value}
        aria-valuemax={percent === null ? undefined : Math.max(100, percent)}
        aria-valuemin={percent === null ? undefined : 0}
        aria-valuenow={percent ?? undefined}
        className={`relative size-20 ${ringClasses[stat.tone]}`}
        role={percent === null ? undefined : "progressbar"}
      >
        <svg
          aria-hidden="true"
          className="size-20 -rotate-90"
          viewBox="0 0 80 80"
        >
          <circle
            className="stroke-[var(--color-cloud-veil)]"
            cx="40"
            cy="40"
            fill="none"
            r={radius}
            strokeWidth="8"
          />
          <circle
            cx="40"
            cy="40"
            fill="none"
            r={radius}
            stroke="currentColor"
            strokeDasharray={circumference}
            strokeDashoffset={progressOffset}
            strokeLinecap={percent ? "round" : "butt"}
            strokeWidth="8"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-[var(--color-midnight-ink)]">
          {value}
        </span>
      </div>
      <p className="text-center text-xs break-keep text-[var(--color-stone)]">{stat.description}</p>
      {rate.percent === null ? (
        <p className="my-auto py-3 text-sm font-semibold text-slate-600">{rate.reason}</p>
      ) : (
        <div className="mt-1 w-full space-y-1 border-t border-slate-100 pt-2 text-xs tabular-nums" data-rate={stat.source}>
          {[rate.used, rate.total, rate.total - rate.used].map((amount, index) => (
            <div key={index} className="flex flex-wrap justify-between gap-x-1">
              <span className="whitespace-nowrap text-slate-600">{index === 2 && amount < 0 ? "초과" : stat.fields[index]}</span>
              <span className="ml-auto whitespace-nowrap font-semibold">{formatMeasure(Math.abs(amount), area)}</span>
            </div>
          ))}
          {rate.note && <p className="break-keep text-amber-800">{rate.note}</p>}
        </div>
      )}
    </Link>
  );
}

function CashFlowProcessingWidget({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
}) {
  const [selectedViewMode, setSelectedViewMode] =
    useState<CashFlowViewMode>("월별");
  const [currentDateTime, setCurrentDateTime] = useState(() => new Date());
  const clock = formatDashboardClock(currentDateTime);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDateTime(new Date()), 1000);

    return () => window.clearInterval(timer);
  }, []);
  const selectedPoints =
    cashFlowWidget.chart[cashFlowChartKeys[selectedViewMode]];
  const maxAmount = Math.max(
    ...selectedPoints.flatMap((point) => [point.income, point.expense]),
    1,
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
      <div className="flex flex-col gap-3 border-b border-[var(--color-soft-border)] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xl font-bold">
            {clock.date} <span className="text-sm">({clock.weekday})</span>
          </p>
          <h2 className="mt-3 text-lg font-bold">{cashFlowWidget.title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-stone)]">
          <span>조회기준일시 : {clock.dateTime}</span>
          <Button className="rounded-full" size="sm" variant="outline">
            위젯설정
          </Button>
          <MoreVertical className="size-5 text-[var(--color-fog)]" />
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.6fr_0.9fr]">
        <div className="border-b border-[var(--color-soft-border)] p-5 lg:border-b-0 lg:border-r">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2 text-xs">
              <Legend color="bg-[#ef3f6b]" label="수입" value="102,753천원" />
              <Legend color="bg-[#2878e5]" label="지출" value="20,238천원" />
              <Legend
                color="bg-[var(--color-green-ink)]"
                label="순증감"
                value="82,515천원"
              />
            </div>
            <div className="flex overflow-hidden rounded-md border border-[var(--color-soft-border)] bg-white">
              {cashFlowWidget.viewModes.map((mode) => (
                <button
                  aria-pressed={mode === selectedViewMode}
                  className={`min-h-8 px-3 text-xs font-bold ${mode === selectedViewMode ? "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]" : "text-[var(--color-stone)]"}`}
                  key={mode}
                  onClick={() => setSelectedViewMode(mode)}
                  type="button"
                >
                  {mode}
                </button>
              ))}
              <button
                aria-label="조회기간 설정"
                className="min-h-8 border-l border-[var(--color-soft-border)] px-3 text-[var(--color-deep-cobalt)]"
                onClick={onOpenSettings}
                type="button"
              >
                <Settings2 className="size-4" />
              </button>
            </div>
          </div>

          <div className="mt-10 h-56">
            <div className="flex h-full items-end justify-between gap-4 border-b border-[var(--color-soft-border)] px-2">
              {selectedPoints.map((point) => {
                const incomeHeight = Math.max(
                  (point.income / maxAmount) * 170,
                  point.income > 0 ? 24 : 0,
                );
                const expenseHeight = Math.max(
                  (point.expense / maxAmount) * 170,
                  point.expense > 0 ? 18 : 0,
                );
                return (
                  <div
                    className="flex h-full min-w-16 flex-1 flex-col justify-end"
                    key={point.label}
                  >
                    <div className="flex h-44 items-end justify-center gap-1 border-l border-[var(--color-soft-border)]">
                      <div
                        className="w-5 bg-[#ef3f6b]"
                        style={{ height: `${incomeHeight}px` }}
                      />
                      <div
                        className="w-8 bg-[#2878e5]"
                        style={{ height: `${expenseHeight}px` }}
                      />
                    </div>
                    <p className="mt-2 text-center text-xs font-semibold text-[var(--color-stone)]">
                      {point.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-bold text-[var(--color-fog)]">
            {cashFlowWidget.periodLabel}
          </p>
          <div className="mt-4 space-y-5">
            {cashFlowWidget.statusGroups.map((group) => (
              <div
                className="border-b border-[var(--color-soft-border)] pb-4 last:border-b-0 last:pb-0"
                key={group.title}
              >
                <h3
                  className={`border-l-2 pl-3 text-sm font-bold ${group.tone === "income" ? "border-[#ef3f6b] text-[#e3234f]" : "border-[#2878e5] text-[#1160ce]"}`}
                >
                  {group.title}
                </h3>
                <div className="mt-3 space-y-2">
                  {group.items.map((item) => (
                    <div
                      className="grid grid-cols-[1fr_auto_auto] items-center gap-3 text-xs"
                      key={`${group.title}-${item.label}`}
                    >
                      <span className="font-semibold">{item.label}</span>
                      <span className="text-right text-[var(--color-stone)]">
                        {item.amount}
                      </span>
                      <span className="text-right font-semibold text-[var(--color-deep-cobalt)]">
                        {item.status} {item.countLabel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function DepositBalanceWidget() {
  return (
    <section className="grid min-h-28 overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] sm:grid-cols-[280px_1fr_auto]">
      <div className="border-b border-[var(--color-soft-border)] px-5 py-5 sm:border-b-0 sm:border-r">
        <h2 className="text-sm font-bold">{depositBalanceWidget.title}</h2>
        <p className="mt-3 text-lg font-bold text-[var(--color-deep-cobalt)]">
          {depositBalanceWidget.totalAmount}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-8 px-5 py-5">
        {depositBalanceWidget.accounts.map((account) => (
          <div
            className="flex min-w-52 items-center gap-4"
            key={account.bankName}
          >
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]">
              <Landmark className="size-6" />
            </div>
            <div>
              <p className="text-xs text-[var(--color-stone)]">
                {account.bankName}
              </p>
              <p className="mt-1 text-sm font-bold">{account.amount}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-start justify-end px-4 py-5 text-[var(--color-fog)]">
        <MoreVertical className="size-5" />
      </div>
    </section>
  );
}

function Legend({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className={`size-2.5 ${color}`} />
      <span className="font-semibold">{label}</span>
      <span className="text-[var(--color-stone)]">{value}</span>
    </div>
  );
}

function PeriodSettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4">
      <section
        aria-label="조회기간 설정"
        aria-modal="true"
        className="w-full max-w-2xl overflow-hidden rounded-lg bg-white shadow-[0_24px_80px_rgba(16,20,24,0.28)]"
        role="dialog"
      >
        <div className="flex items-center justify-between bg-[#4b5968] px-5 py-4 text-white">
          <h2 className="text-base font-bold">조회기간 설정</h2>
          <button aria-label="닫기" onClick={onClose} type="button">
            <X className="size-5" />
          </button>
        </div>
        <div className="p-5">
          <div className="flex flex-col gap-3 bg-[#f4f4f5] p-4 sm:flex-row sm:items-center">
            <span className="text-sm font-bold">기준연도</span>
            <div className="flex items-center rounded-md border border-[var(--color-soft-border)] bg-white">
              <button
                className="px-3 py-1 text-lg text-[var(--color-stone)]"
                type="button"
              >
                ‹
              </button>
              <span className="px-4 text-sm font-bold">2026</span>
              <button
                className="px-3 py-1 text-lg text-[var(--color-stone)]"
                type="button"
              >
                ›
              </button>
            </div>
            <span className="text-sm font-bold">
              {cashFlowWidget.periodRange}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              "1년",
              "상반기",
              "하반기",
              "분기별",
              "1/4분기",
              "2/4분기",
              "3/4분기",
              "4/4분기",
            ].map((label) => (
              <button
                className={`min-h-11 border border-[var(--color-soft-border)] text-sm font-bold ${label === "1년" ? "bg-[var(--color-deep-cobalt)] text-white" : "bg-white text-[var(--color-stone)]"}`}
                key={label}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-7">
            <p className="text-sm font-bold">
              대시보드 조회 기준을 설정합니다.
            </p>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              {[
                "세금계산서 등",
                "거래명세표",
                "은행/카드 거래내역",
                "전표 처리일 기준",
              ].map((label) => (
                <label className="flex items-center gap-2" key={label}>
                  <input
                    defaultChecked={label === "은행/카드 거래내역"}
                    type="radio"
                    name="dashboard-period-source"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="mt-5 flex justify-center gap-2 border-t border-[var(--color-soft-border)] pt-4">
            <Button
              className="bg-[var(--color-deep-cobalt)] text-white hover:bg-[var(--color-midnight-ink)]"
              size="sm"
            >
              적용
            </Button>
            <Button onClick={onClose} size="sm" variant="outline">
              취소
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
