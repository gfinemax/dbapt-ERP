import { disconnected, type Rates } from "./dashboard-rates";

export type Tone = "blue" | "orange" | "purple" | "mustard" | "green" | "neutral";

type DashboardBaseStat = {
  label: string;
  value: string;
  description: string;
  tone: Tone;
};

export type DashboardStat =
  | (DashboardBaseStat & {
      kind: "count" | "deadline";
      expenseCount?: Promise<number | null>;
    })
  | (DashboardBaseStat & {
      kind: "percent";
      source: keyof Rates;
      rate: Rates[keyof Rates];
      href: string;
      fields: [string, string, string];
    });

export type DashboardModule = {
  name: string;
  source: string;
  description: string;
  metric: string;
  tone: Tone;
};

export type IntegrationStatus = {
  source: string;
  module: string;
};

export const dashboardStats: DashboardStat[] = [
  {
    label: "등기조합원",
    value: "조회 불가",
    description: "peopleON 등기조합원 기준",
    kind: "count",
    tone: "blue",
  },
  {
    label: "지출결의 승인대기",
    value: "조회 불가",
    description: "내 결재 순서",
    kind: "count",
    tone: "mustard",
  },
  {
    label: "납부율",
    value: "—",
    description: "납기 도래분 · 부과별 배정액",
    kind: "percent",
    source: "collection",
    fields: ["납부", "부과", "미납"],
    href: "/finance/collections",
    rate: disconnected,
    tone: "green",
  },
  {
    label: "예산 집행률",
    value: "—",
    description: "연간 실제 집행 기준",
    kind: "percent",
    source: "budget",
    fields: ["집행", "편성", "미집행"],
    href: "/finance/reimbursements?tab=budgets",
    rate: disconnected,
    tone: "mustard",
  },
  {
    label: "토지 확보율",
    value: "—",
    description: "국공유지 확보 가정",
    kind: "percent",
    source: "land",
    fields: ["확보 추정", "대상", "미확보"],
    href: "https://db-landon.vercel.app/dashboard/home",
    rate: disconnected,
    tone: "orange",
  },
  {
    label: "다음 총회",
    value: "12월 26일",
    description: "2026년 정기총회 준비 중",
    kind: "deadline",
    tone: "purple",
  },
];

export function buildDashboardStats(
  registeredMemberCount: number | null = null,
  expensePending: number | null | Promise<number | null> = null,
  rates?: Rates,
): DashboardStat[] {
  const count =
    typeof registeredMemberCount === "number" && Number.isFinite(registeredMemberCount)
      ? registeredMemberCount
      : null;

  return dashboardStats.map((stat) => {
    if (stat.kind === "percent" && rates) return { ...stat, rate: rates[stat.source] };
    if (stat.label === "지출결의 승인대기" && expensePending !== null) {
      if (typeof expensePending !== "number" && stat.kind === "count") return { ...stat, expenseCount: expensePending };
      return { ...stat, value: `${expensePending.toLocaleString("ko-KR")}건` };
    }
    if (stat.kind === "count" && stat.label === "등기조합원") {
      return { ...stat, value: count === null ? "조회 불가" : `${count.toLocaleString()}명` };
    }
    return stat;
  });
}

export const dashboardModules: DashboardModule[] = [
  {
    name: "조합원관리",
    source: "peopleON",
    description: "조합원 원장, 권리, 납부, 정산 상태를 확인합니다.",
    metric: "납부율",
    tone: "blue",
  },
  {
    name: "회계·자금",
    source: "ERP Core",
    description: "입출금, 계정과목, 예산 집행, 신탁/대행/시공 지출을 관리합니다.",
    metric: "지출결의 승인대기",
    tone: "mustard",
  },
  {
    name: "총회관리",
    source: "VoteCast",
    description: "총회 출석, 위임, 서면결의, 안건 결과를 요약합니다.",
    metric: "총회 12월 26일",
    tone: "purple",
  },
  {
    name: "토지관리",
    source: "db-landon",
    description: "필지, 소유자, 계약 상태와 확보율을 추적합니다.",
    metric: "토지 확보율",
    tone: "orange",
  },
  {
    name: "수지분석",
    source: "valueON",
    description: "사업성 시나리오와 최신 분석 기준일을 비교합니다.",
    metric: "검토중",
    tone: "mustard",
  },
  {
    name: "문서/공지",
    source: "dbapt-site",
    description: "홈페이지, 포털 공지, 자료실 공개 상태를 관리합니다.",
    metric: "연결 확인",
    tone: "neutral",
  },
];

export const integrationStatuses: IntegrationStatus[] = [
  {
    source: "peopleON",
    module: "조합원관리",
  },
  {
    source: "VoteCast",
    module: "총회관리",
  },
  {
    source: "db-landon",
    module: "토지관리",
  },
  {
    source: "valueON",
    module: "수지분석",
  },
  {
    source: "dbapt-site",
    module: "홈페이지/포털",
  },
];
