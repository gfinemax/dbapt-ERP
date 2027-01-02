"use client";
import {
  ArrowUpRight,
  ChevronDown,
  Download,
  FileText,
  Gavel,
  Coins,
  ShieldCheck,
  ChevronRight,
  TriangleAlert,
  FilePenLine,
  CalendarDays,
  Users,
} from "lucide-react";
import { CashFlow, Balances } from "./cash-flow";
import type { CashSource } from "./cash-flow-repository";
import { createContext, type ReactNode, Suspense, use, useEffect, useId, useState } from "react";
import { useMemberCount } from "./use-member-count";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { expenseApprovalChangedEvent } from "@/features/finance/expense-approval-notifications";

import { ErpShell } from "@/components/erp-shell";

import type { buildApprovalDashboard } from "@/features/approval/approval-dashboard";
import { budgetRate, formatMeasure } from "./dashboard-rates";
import type { WorkList } from "./today-work";
import type { ApprovalBudgetSummary } from "@/features/approval/approval-repository";
import {
  dashboardModules,
  buildDashboardStats,
  integrationStatuses,
  type DashboardStat,
  type Tone,
} from "./dashboard-data";
const ringClasses: Record<Tone, string> = {
  blue: "text-[var(--color-deep-cobalt)]",
  orange: "text-[var(--color-tangerine)]",
  purple: "text-[var(--color-amethyst)]",
  mustard: "text-[var(--color-mustard)]",
  green: "text-[var(--color-green-ink)]",
  neutral: "text-[var(--color-stone)]",
};

function isPercentStat(stat: DashboardStat): stat is Extract<DashboardStat, { kind: "percent" }> {
  return stat.kind === "percent";
}

type ApprovalData = Omit<ReturnType<typeof buildApprovalDashboard>, "tasks">;
type ApprovalSource = ApprovalData | Promise<ApprovalData>;

function ApprovalOverview({ data }: { data: ApprovalSource }) {
  const dashboard = "then" in data ? use(data) : data;
  const icons = [FileText, Gavel, Coins, ShieldCheck];
  const colors = [
    "bg-blue-50 text-blue-700",
    "bg-purple-50 text-purple-700",
    "bg-emerald-50 text-emerald-700",
    "bg-amber-50 text-amber-700",
  ];
  return (
    <section aria-label="기안·결재 업무 요약" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {dashboard.cards.map((card, i) => {
        const Icon = icons[i];
        return (
          <Link
            key={card.label}
            href={card.href}
            title={card.note}
            className={
              "flex items-center gap-3 rounded-2xl border bg-white p-3 hover:border-blue-500 lg:p-4 " +
              (i ? "border-slate-200" : "border-blue-500 text-blue-700")
            }
          >
            <span className={"hidden rounded-xl p-3 sm:block " + colors[i]}>
              <Icon size={22} />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-800">{card.label}</p>
              <p className="text-2xl font-bold">
                {card.count === null ? "조회 불가" : card.count.toLocaleString("ko-KR") + "건"}
              </p>
            </div>
            <ChevronRight className="ml-auto hidden size-4 text-slate-400 lg:block" />
          </Link>
        );
      })}
    </section>
  );
}

const workBatchSize = 5;

export function TodayWorkTable({ work, today = "" }: { today?: string; work: WorkList | Promise<WorkList> }) {
  const { rows: all, unavailable } = "then" in work ? use(work) : work;
  const [limit, setLimit] = useState(workBatchSize);
  const [tab, setTab] = useState("전체");
  const filter = (label: string) =>
    all.filter(
      (row) =>
        label === "전체" ||
        (label === "확인 필요" && row.attention) ||
        row.group === label ||
        (label === "기한 초과" && row.due && row.due < today),
    );
  const rows = filter(tab);
  const listId = useId();
  const expanded = limit > 0;
  return (
    <section
      aria-label="오늘의 업무 목록"
      className="min-w-0 rounded-2xl border border-[var(--color-soft-border)] bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">
          오늘의 업무{" "}
          <span className="text-[var(--color-deep-cobalt)]">
            {unavailable.length ? "조회된 " : "총 "}
            {all.length.toLocaleString("ko-KR")}건
          </span>
        </h2>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setLimit(expanded ? 0 : workBatchSize)}
          className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          {expanded ? "목록 접기" : "목록 펼치기"}
          <ChevronDown aria-hidden="true" className={expanded ? "size-4 rotate-180" : "size-4"} />
        </button>
      </div>
      {unavailable.length > 0 && (
        <p role="alert" className="mt-3 text-sm text-amber-800">
          {unavailable.join(", ")} 자료를 불러오지 못했습니다.
        </p>
      )}
      <div id={listId} hidden={!expanded}>
        <div className="mt-2 flex flex-wrap gap-x-3 border-b border-slate-100">
          {["전체", "내 결재", "의결", "집행", "확인 필요", "기한 초과"].map((label) => (
            <button
              key={label}
              aria-pressed={tab === label}
              className="shrink-0 border-b-2 border-transparent px-1 py-2 text-xs font-semibold aria-pressed:border-blue-600 aria-pressed:text-blue-700"
              onClick={() => {
                setTab(label);
                setLimit(workBatchSize);
              }}
            >
              {label} {filter(label).length}
            </button>
          ))}
        </div>
        {!rows.length ? (
          unavailable.length ? null : (
            <p className="mt-4 rounded-xl bg-[var(--color-cloud-veil)] p-4 text-sm text-[var(--color-stone)]">
              현재 처리할 업무가 없습니다.
            </p>
          )
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-[13px] whitespace-nowrap @max-[660px]:block">
              <thead className="@max-[660px]:sr-only">
                <tr className="text-xs text-[var(--color-stone)]">
                  {["우선순위", "문서명", "현재 상태", "금액", "처리기한", "실행"].map((label) => (
                    <th
                      className={"bg-slate-50 px-2 py-2 " + (label === "금액" ? "text-right" : "")}
                      key={label}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="@max-[660px]:block divide-y divide-[var(--color-soft-border)]">
                {rows.slice(0, limit).map((row) => (
                  <tr
                    key={row.key}
                    className="@max-[660px]:grid @max-[660px]:grid-cols-[auto_1fr_auto] @max-[660px]:items-center @max-[660px]:py-2 @max-[660px]:[&>td]:p-1"
                  >
                    <td className="px-2 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-bold ${row.priority === "긴급" ? "bg-red-100 text-red-800" : row.priority === "주의" ? "bg-amber-100 text-amber-900" : "bg-slate-100"}`}
                      >
                        {row.priority}
                      </span>
                    </td>
                    <td className="w-full max-w-0 px-2 py-3 @max-[660px]:col-span-2 @max-[660px]:max-w-full @max-[660px]:min-w-0">
                      <details>
                        <summary className="cursor-pointer truncate font-bold" title={row.title}>
                          {row.title}
                        </summary>
                        <p className="mt-1 whitespace-normal">
                          {row.title} · {row.number} · {row.owner}
                        </p>
                      </details>
                    </td>

                    <td className="px-2 py-3 @max-[660px]:col-span-2 @max-[660px]:text-slate-500">
                      <span className="rounded-md bg-blue-50 text-xs px-1.5 py-1 text-blue-800">
                        {row.status}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">
                      {row.amount.toLocaleString("ko-KR")}원
                    </td>
                    <td className="px-2 py-3 @max-[660px]:col-span-2">{row.due || "—"}</td>

                    <td className="px-2 py-3">
                      <Link
                        prefetch={false}
                        className="font-bold text-[var(--color-deep-cobalt)]"
                        href={row.href}
                      >
                        {row.action}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > workBatchSize && (
          <div className="mt-2 flex gap-2">
            {limit < rows.length && (
              <button
                type="button"
                className="flex-1 rounded-xl bg-slate-50 py-3 text-sm font-semibold hover:bg-slate-100"
                onClick={() => setLimit((current) => current + workBatchSize)}
              >
                더보기 ({limit}/{rows.length})
              </button>
            )}
            {limit > workBatchSize && (
              <button
                type="button"
                className="grow rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold hover:bg-slate-50"
                onClick={() => setLimit(workBatchSize)}
              >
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
  const { alerts, documentsUnavailable } = "then" in data ? use(data) : data;
  if (documentsUnavailable) return <p className="text-sm">기안 경고 조회 불가</p>;
  if (!alerts.length) return <p className="text-sm text-slate-500">주의할 기안이 없습니다.</p>;
  const groups = new Map<string, typeof alerts>();
  for (const alert of alerts) {
    if (!groups.has(alert.label)) groups.set(alert.label, []);
    groups.get(alert.label)!.push(alert);
  }
  return Array.from(groups, ([label, items]) => (
    <details key={label} className="rounded-xl border border-slate-200 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {label}{" "}
        <span className={items[0].severity === "긴급" ? "text-red-700" : "text-amber-700"}>
          {items.length}건
        </span>
      </summary>
      {items.map((item) => (
        <Link
          key={item.documentId}
          className="mt-2 block text-xs text-blue-700 hover:underline"
          href={item.href}
        >
          {item.title} · {item.detail} ↗
        </Link>
      ))}
    </details>
  ));
}

type DashboardPageProps = {
  attendance?: ReactNode;
  liveMembers?: boolean;
  today?: string;
  cash?: CashSource;
  work?: WorkList | Promise<WorkList>;
  approvalBudget?: ApprovalBudgetSummary | Promise<ApprovalBudgetSummary | null>;
  approvalDashboard?: ApprovalSource;
  dashboardStats?: DashboardStat[] | Promise<DashboardStat[]>;
  logoutAction?: () => Promise<void>;
  userLabel?: string;
};

export function DashboardPage({
  attendance,
  liveMembers = false,
  work = { rows: [], unavailable: [] },
  today = "",
  cash,
  approvalBudget,
  approvalDashboard = { cards: [], alerts: [], documentsUnavailable: false },
  dashboardStats: stats = buildDashboardStats(),
  logoutAction,
  userLabel = "로그인 필요",
}: DashboardPageProps = {}) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    let lastRefresh = Date.now();
    const refresh = () => {
      lastRefresh = Date.now();
      router.refresh();
    };
    const onFocus = () => {
      if (Date.now() - lastRefresh >= 15_000) refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 300_000);
    window.addEventListener("focus", onFocus);
    window.addEventListener(expenseApprovalChangedEvent, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(expenseApprovalChangedEvent, refresh);
    };
  }, [router]);
  return (
    <MemberProvider enabled={liveMembers}>
    <ErpShell logoutAction={logoutAction} userLabel={userLabel}>
      <div className="@container mx-auto flex max-w-[1640px] flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">
            업무 대시보드{" "}
            <span className="ml-2 text-sm font-medium text-slate-500">{today.replaceAll("-", ".")}</span>
          </h1>
          <div className="flex gap-2 text-sm font-semibold">
            <Link
              href="/finance/reports"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2"
            >
              <Download size={16} />
              보고서
            </Link>
            <Link
              className="rounded-xl bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
              href="/approval/new"
            >
              <span aria-hidden="true">＋ </span>기안 작성
            </Link>
          </div>
        </header>
        {attendance}
        <Suspense fallback={<div role="status">결재 문서를 불러오는 중…</div>}>
          <ApprovalOverview data={approvalDashboard} />
        </Suspense>
        <div className="grid grid-cols-1 gap-4 @min-[990px]:grid-cols-[minmax(0,1fr)_minmax(270px,29%)]">
          <Suspense fallback={<div role="status">오늘의 업무를 불러오는 중…</div>}>
            <TodayWorkTable work={work} today={today} />
          </Suspense>
          <aside className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <TriangleAlert className="text-amber-600" size={18} />
              주의 필요
            </h2>
            <Suspense fallback="조회 중…">
              <ApprovalAlerts data={approvalDashboard} />
            </Suspense>
            <h2 className="mt-2 border-t border-slate-100 pt-3 font-bold">빠른 작성</h2>
            <div className="grid grid-cols-3 gap-2">
              {[
                ["지출품의", "/approval/new?type=EXPENSE"],
                ["지출결의서", "/finance/exp"],
                ["소액경비", "/approval/small-expense"],
              ].map(([label, href], i) => {
                const Icon = [FilePenLine, FileText, Coins][i];
                return (
                  <Link
                    key={label}
                    href={href}
                    className="flex flex-col items-center gap-2 rounded-xl bg-blue-50 py-3 text-xs font-semibold hover:bg-blue-100"
                  >
                    <Icon className="text-blue-600" size={20} />
                    {label}
                  </Link>
                );
              })}
            </div>
          </aside>
        </div>
        <Suspense fallback={<div role="status">운영 지표를 불러오는 중…</div>}>
          <DashboardMetrics stats={stats} />
        </Suspense>
        <section id="cash" className="scroll-mt-36">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">자금·예산 현황</h2>
            <details className="relative text-sm">
              <summary className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold">
                위젯 설정
              </summary>
              <div className="absolute right-0 z-10 mt-1 grid w-44 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
                {["입출금·전표", "올해 예산", "등록 계좌 잔액"].map((label) => (
                  <label key={label} className="flex gap-2">
                    <input
                      type="checkbox"
                      checked={!hidden.includes(label)}
                      onChange={() =>
                        setHidden((old) =>
                          old.includes(label) ? old.filter((x) => x !== label) : [...old, label],
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </details>
          </div>
          <div
            className={
              "grid min-w-0 grid-cols-1 gap-4 " +
              (!hidden.includes("입출금·전표") && hidden.length < 2
                ? "@min-[900px]:grid-cols-[minmax(0,1.8fr)_minmax(320px,1fr)]"
                : "")
            }
          >
            {!hidden.includes("입출금·전표") && (
              <Suspense fallback="은행 거래 조회 중…">
                {cash ? <CashFlow key={cash.year} source={cash} /> : <p>거래 미연동</p>}
              </Suspense>
            )}
            <div className="flex min-w-0 flex-col gap-4">
              {!hidden.includes("올해 예산") && (
                <Suspense fallback="예산 조회 중…">
                  {approvalBudget && <DashboardBudget summary={approvalBudget} />}
                </Suspense>
              )}
              {!hidden.includes("등록 계좌 잔액") && (
                <Suspense fallback="계좌 조회 중…">
                  {cash ? <Balances source={cash} /> : <p>계좌 미연동</p>}
                </Suspense>
              )}
            </div>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-bold">모듈 바로가기</h2>
          <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            {dashboardModules.map((module) => {
              const href: string | undefined = (
                {
                  peopleON: "/members",
                  "ERP Core": "/finance/workspace",
                  "db-landon": "https://db-landon.vercel.app/dashboard/home",
                } as Record<string, string>
              )[module.source];
              return (
                <a
                  key={module.name}
                  href={href}
                  title={module.description}
                  className="rounded-xl bg-slate-50 p-3 text-sm hover:bg-blue-50"
                >
                  <h3 className="font-semibold">{module.name}</h3>
                  <span className="text-xs text-slate-500">
                    {module.source} {href ? "↗" : "· 미연결"}
                  </span>
                </a>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <h2 className="font-bold">연동 상태</h2>
            {integrationStatuses.map((item) => (
              <span key={item.source}>
                {item.source} ·{" "}
                <Suspense fallback="조회 중">
                  <Integration stats={stats} source={item.source} />
                </Suspense>
              </span>
            ))}
          </div>
        </section>
      </div>
    </ErpShell>
    </MemberProvider>
  );
}

const MemberContext = createContext<string | undefined>(undefined);

function MemberProvider({enabled, children}: {enabled: boolean; children: ReactNode}) {
  const value = useMemberCount(enabled);
  return <MemberContext.Provider value={value}>{children}</MemberContext.Provider>;
}

function MemberValue({stat, status = false}: {stat: DashboardStat; status?: boolean}) {
  const value = use(MemberContext) ?? stat.value;
  return status && value.endsWith("명") ? "인원 조회됨" : value;
}

function ExpenseCount({stat}: {stat?: DashboardStat}) {
  if (stat?.kind !== "count" || !stat.expenseCount) return stat?.value;
  const count = use(stat.expenseCount);
  return count === null ? "조회 불가" : count.toLocaleString("ko-KR") + "건";
}

function Integration({
  stats,
  source,
}: {
  stats: NonNullable<DashboardPageProps["dashboardStats"]>;
  source: string;
}) {
  const values = Array.isArray(stats) ? stats : use(stats);
  if (source === "peopleON") {
    const members = values.find((s) => s.label === "등기조합원");
    return members ? <MemberValue stat={members} status /> : "조회 불가";
  }
  const land = values.find((s) => s.kind === "percent" && s.source === "land");
  if (source !== "db-landon" || land?.kind !== "percent") return "미확인";
  const rate = "then" in land.rate ? use(land.rate) : land.rate;
  return rate.percent === null ? rate.reason : "면적 조회됨";
}

function DashboardMetrics({ stats }: { stats: DashboardStat[] | Promise<DashboardStat[]> }) {
  return <DashboardKpiSummary dashboardStats={Array.isArray(stats) ? stats : use(stats)} />;
}

function DashboardBudget({ summary }: { summary: NonNullable<DashboardPageProps["approvalBudget"]> }) {
  const approvalBudget = "then" in summary ? use(summary) : summary;
  if (!approvalBudget)
    return <p className="rounded-xl bg-white p-4 text-sm">예산 현황을 확인할 수 없습니다.</p>;
  const rate = budgetRate(approvalBudget);
  return (
    <>
      <section className="rounded-2xl border border-[var(--color-soft-border)] bg-white p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">올해 예산</h2>
            <p className="text-sm text-[var(--color-stone)]">실제 집행률</p>
          </div>
          <Link
            className="text-sm font-bold text-[var(--color-deep-cobalt)]"
            href="/finance/reimbursements?tab=budgets"
          >
            예산 상세 ↗
          </Link>
        </div>
        <p className="text-2xl font-bold text-blue-700">
          {rate.percent === null ? rate.reason : rate.percent.toFixed(1) + "%"}
        </p>
        <div className="my-3 h-2 rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-blue-600"
            style={{ width: Math.min(100, rate.percent ?? 0) + "%" }}
          />
        </div>
        <div className="grid gap-2">
          {[
            ["편성예산", approvalBudget.approved],
            ["실제 집행액", approvalBudget.executed],
            ["승인된 집행예정액", approvalBudget.reserved],
            [
              approvalBudget.unresolvedCount ? "귀속 확인분 잔액" : "실질 사용 가능액",
              approvalBudget.available,
            ],
          ].map(([label, amount]) => (
            <div
              className="flex flex-wrap items-center justify-between gap-1 rounded-lg p-2 last:bg-blue-50 last:text-blue-700"
              key={String(label)}
            >
              <p className="text-xs font-bold text-[var(--color-stone)]">{label}</p>
              <p className="text-sm font-bold">{Number(amount).toLocaleString("ko-KR")}원</p>
            </div>
          ))}
        </div>
        <Link className="text-xs text-blue-700" href="/approval?view=execution">
          구성 문서 보기 ↗
        </Link>
      </section>
      {!!approvalBudget.unresolvedCount && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm">
          예산 귀속 확인 필요 {approvalBudget.unresolvedCount}건 · 집행액과 잔액은 확인된 내역 기준입니다.{" "}
          <Link className="underline" href="/finance/reimbursements?tab=budgets">
            월 예산·마감에서 확인
          </Link>
        </p>
      )}
    </>
  );
}

function DashboardKpiSummary({ dashboardStats }: { dashboardStats: DashboardStat[] }) {
  const expense = dashboardStats.find((stat) => stat.label === "지출결의 승인대기");
  return (
    <section aria-label="핵심 운영 지표" className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="font-bold">핵심 운영 지표</h2>
        <span className="text-xs">
          {expense?.label}{" "}
          <Link className="font-bold text-blue-700" href="/approval/inbox?type=expense">
            <Suspense fallback="조회 중…"><ExpenseCount stat={expense} /></Suspense>
          </Link>
        </span>
        <span className="ml-auto text-xs text-slate-500">5분마다 갱신</span>
      </div>
      <div className="grid grid-cols-2 gap-2 @min-[880px]:grid-cols-5">
        {dashboardStats
          .filter((stat) => !isPercentStat(stat) && stat !== expense)
          .map((stat) => {
            const meeting = stat.kind === "deadline";
            const Icon = meeting ? CalendarDays : Users;
            const className = "flex flex-col justify-center gap-2 rounded-xl border border-slate-200 p-3";
            const content = (
              <>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Icon className="text-blue-600" size={18} />
                  {stat.label}
                </div>
                <b className="text-xl">
                  {meeting ? stat.value : <MemberValue stat={stat} />}
                </b>
                <span className="text-xs text-slate-500">
                  {meeting ? "2026년 · 예시 일정" : stat.description}
                </span>
              </>
            );
            return meeting ? <div key={stat.label} className={className}>{content}</div> : (
              <Link key={stat.label} href="/members?tier=등기조합원" className={className}>{content}</Link>
            );
          })}
        {dashboardStats.filter(isPercentStat).map((stat) => (
          <Suspense key={stat.label} fallback={<div>{stat.label} 조회 중…</div>}>
            <CircularKpi stat={stat} />
          </Suspense>
        ))}
      </div>
    </section>
  );
}

function CircularKpi({ stat }: { stat: Extract<DashboardStat, { kind: "percent" }> }) {
  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const rate = "then" in stat.rate ? use(stat.rate) : stat.rate;
  const percent = rate.percent;
  const value = percent === null ? "—" : percent.toFixed(1) + "%";
  const progressOffset = circumference * (1 - Math.min(100, percent ?? 0) / 100);
  const area = stat.source === "land";

  return (
    <div className="min-w-0 rounded-xl border border-slate-200 p-2">
      <Link
        href={stat.href}
        target={area ? "_blank" : undefined}
        rel={area ? "noopener noreferrer" : undefined}
        className="flex min-w-0 flex-col items-center gap-1 hover:text-blue-700 focus-visible:outline-2"
      >
        <div className="flex w-full items-center justify-between gap-1">
          <span className="whitespace-nowrap text-sm font-bold">{stat.label}</span>
          <ArrowUpRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
        </div>
        <div
          aria-label={percent === null ? undefined : stat.label + " " + value}
          aria-valuemax={percent === null ? undefined : Math.max(100, percent)}
          aria-valuemin={percent === null ? undefined : 0}
          aria-valuenow={percent ?? undefined}
          className={`relative size-16 ${ringClasses[stat.tone]}`}
          role={percent === null ? undefined : "progressbar"}
        >
          <svg aria-hidden="true" className="size-16 -rotate-90" viewBox="0 0 80 80">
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
      </Link>
      {rate.percent === null ? (
        <p className="my-auto py-3 text-sm font-semibold text-slate-600">{rate.reason}</p>
      ) : (
        <>
          {rate.note && <p className="break-keep text-xs text-amber-800">{rate.note}</p>}
          <details open={rate.percent > 100}>
            <summary className="cursor-pointer text-center text-xs text-blue-700">산출 내역</summary>
            <a
              href={stat.href}
              className="block mt-1 w-full space-y-1 border-t border-slate-100 pt-2 text-xs tabular-nums"
              data-rate={stat.source}
            >
              {[rate.used, rate.total, rate.total - rate.used].map((amount, index) => (
                <div key={index} className="flex flex-wrap justify-between gap-x-1">
                  <span className="whitespace-nowrap text-slate-600">
                    {index === 2 && amount < 0 ? "초과" : stat.fields[index]}
                  </span>
                  <span className="ml-auto whitespace-nowrap font-semibold">
                    {formatMeasure(Math.abs(amount), area)}
                  </span>
                </div>
              ))}
            </a>
          </details>
        </>
      )}
    </div>
  );
}
