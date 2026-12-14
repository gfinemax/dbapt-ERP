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
  status: "정상" | "지연" | "확인";
  lastSync: string;
  read: "가능" | "보류";
  write: "보류";
};

export type DashboardWarning = {
  title: string;
  detail: string;
  tone: Tone;
};

export type DashboardTask = {
  title: string;
  description: string;
};

export type DashboardActivity = {
  time: string;
  text: string;
};

export type CashFlowPoint = {
  expense: number;
  income: number;
  label: string;
};

export type CashFlowStatusItem = {
  amount: string;
  countLabel: string;
  label: string;
  status: string;
};

export type CashFlowStatusGroup = {
  items: CashFlowStatusItem[];
  title: string;
  tone: "income" | "expense";
};

export type CashFlowViewMode = "일별" | "월별" | "분기별";

export type CashFlowWidget = {
  chart: {
    daily: CashFlowPoint[];
    monthly: CashFlowPoint[];
    quarterly: CashFlowPoint[];
  };
  periodLabel: string;
  periodRange: string;
  statusGroups: CashFlowStatusGroup[];
  title: string;
  viewModes: CashFlowViewMode[];
};

export type DepositBalanceWidget = {
  accounts: {
    amount: string;
    bankName: string;
  }[];
  title: string;
  totalAmount: string;
};

export const cashFlowWidget: CashFlowWidget = {
  title: "자금 입출금 및 전표처리 현황",
  periodLabel: "2026-06",
  periodRange: "2026년 01월 01일 ~ 2026년 12월 31일",
  viewModes: ["일별", "월별", "분기별"],
  chart: {
    daily: [
      { label: "6월 1일", income: 0, expense: 0 },
      { label: "6월 2일", income: 0, expense: 0 },
      { label: "6월 3일", income: 0, expense: 0 },
      { label: "6월 4일", income: 0, expense: 0 },
      { label: "6월 5일", income: 0, expense: 0 },
      { label: "6월 6일", income: 0, expense: 0 },
      { label: "6월 7일", income: 0, expense: 0 },
    ],
    monthly: [
      { label: "11월", income: 0, expense: 0 },
      { label: "12월", income: 0, expense: 0 },
      { label: "1월", income: 0, expense: 0 },
      { label: "2월", income: 102753, expense: 0 },
      { label: "3월", income: 0, expense: 8266 },
      { label: "4월", income: 0, expense: 0 },
    ],
    quarterly: [
      { label: "1/4분기", income: 102753, expense: 20238 },
      { label: "2/4분기", income: 0, expense: 0 },
      { label: "3/4분기", income: 0, expense: 0 },
      { label: "4/4분기", income: 0, expense: 0 },
    ],
  },
  statusGroups: [
    {
      title: "수입",
      tone: "income",
      items: [
        { label: "조합원 분담금", amount: "0원", countLabel: "0건", status: "미처리" },
        { label: "차입금", amount: "0원", countLabel: "0건", status: "미분류" },
        { label: "기타수입", amount: "0원", countLabel: "0건", status: "확인필요" },
        { label: "미분류 입금", amount: "0원", countLabel: "0건", status: "확인필요" },
      ],
    },
    {
      title: "지출",
      tone: "expense",
      items: [
        { label: "토지비", amount: "0원", countLabel: "0건", status: "증빙누락" },
        { label: "외주용역비", amount: "3,000,000원", countLabel: "1건", status: "전표미처리" },
        { label: "운영비", amount: "8,266,110원", countLabel: "2건", status: "증빙누락" },
        { label: "금융비용", amount: "0원", countLabel: "0건", status: "전표미처리" },
        { label: "기타지출", amount: "1,000,000원", countLabel: "1건", status: "확인필요" },
      ],
    },
  ],
};

export const depositBalanceWidget: DepositBalanceWidget = {
  title: "입출식예금 잔액",
  totalAmount: "1,436,936원",
  accounts: [{ bankName: "신협", amount: "1,436,936원" }],
};

export const dashboardStats: DashboardStat[] = [
  {
    label: "등기조합원",
    value: "85명",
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

export function buildDashboardStats(registeredMemberCount: number | null | undefined = 85, expensePending: number | null = null, rates?: Rates): DashboardStat[] {
  const count = typeof registeredMemberCount === "number" && Number.isFinite(registeredMemberCount) ? registeredMemberCount : 85;

  return dashboardStats.map(stat => {
    if (stat.kind === "percent" && rates) return { ...stat, rate: rates[stat.source] };
    if (stat.label === "지출결의 승인대기" && expensePending !== null) {
      return { ...stat, value: `${expensePending.toLocaleString("ko-KR")}건` };
    }
    if (stat.kind === "count" && stat.label === "등기조합원") {
      return { ...stat, value: `${count.toLocaleString()}명` };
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
    status: "정상",
    lastSync: "3분 전",
    read: "가능",
    write: "보류",
  },
  {
    source: "VoteCast",
    module: "총회관리",
    status: "정상",
    lastSync: "5분 전",
    read: "가능",
    write: "보류",
  },
  {
    source: "db-landon",
    module: "토지관리",
    status: "확인",
    lastSync: "면적 집계",
    read: "가능",
    write: "보류",
  },
  {
    source: "valueON",
    module: "수지분석",
    status: "정상",
    lastSync: "1일 전",
    read: "가능",
    write: "보류",
  },
  {
    source: "dbapt-site",
    module: "홈페이지/포털",
    status: "확인",
    lastSync: "미연결",
    read: "보류",
    write: "보류",
  },
];

export const dashboardWarnings: DashboardWarning[] = [
  {
    title: "서류 미비 12건",
    detail: "조합원 상세에서 보완 요청이 필요합니다.",
    tone: "mustard",
  },
  {
    title: "총회 위임장 부족",
    detail: "성원 충족 예상치가 기준선에 가깝습니다.",
    tone: "purple",
  },
];

export const dashboardTasks: DashboardTask[] = [
  {
    title: "조합원 등록 검토",
    description: "검토중 상태 7건",
  },
  {
    title: "지출결의 승인 검토",
    description: "지출결의 승인대기",
  },
  {
    title: "총회 참석 현황 확인",
    description: "위임장 접수율 점검",
  },
  {
    title: "토지 협의 기록 업데이트",
    description: "지연 필지 담당자 확인",
  },
];

export const dashboardActivity: DashboardActivity[] = [
  {
    time: "15:20",
    text: "조합원 김OO 연락처가 수정되었습니다.",
  },
  {
    time: "14:10",
    text: "납부 증빙 3건이 문서함에 등록되었습니다.",
  },
  {
    time: "13:55",
    text: "업무대행비 지출 요청 1건이 승인 대기로 등록되었습니다.",
  },
];
