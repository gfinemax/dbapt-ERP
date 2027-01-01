const items = [
  { code: "LABOR-CHAIR", name: "조합장", previous: 51_600_000, basis: "조합장 급여" },
  { code: "LABOR-EXEC", name: "사무장", previous: 42_000_000, basis: "사무장 급여" },
  { code: "LABOR-STAFF", name: "사무직원", previous: 27_600_000, basis: "사무직원 급여" },
  { code: "LABOR-BONUS", name: "상여금", previous: 39_200_004, basis: "연 4회 지급 (급여 변경분 반영)" },
  { code: "LABOR-STATUTORY", name: "보험료", previous: 11_154_960, basis: "조합부담 4대 보험료" },
  { code: "LABOR-RETIREMENT", name: "퇴직예치금", previous: 9_800_004, basis: "조합장, 직원 퇴직금 (상근자 1년 이상)" },
];

export const decisionLabels = {
  PENDING: "총회 의결 대기",
  APPROVED: "가결 · 예산 반영 완료",
  REJECTED: "부결 · 기존 예산 유지",
};

export const budgetNote = "월 예산은 7~12월 기준입니다. 상여금은 연 4회 지급하며 월 예산은 연간 금액을 12개월로 나눈 편성액입니다.";

// Use the registered proposal, never the adjusted spending limits or payment records.
export function laborBudget(proposal: unknown, status: unknown) {
  if (!Array.isArray(proposal) || (status !== "PENDING" && status !== "APPROVED" && status !== "REJECTED")) {
    throw new Error("2026년 운영비 변경안과 의결 상태를 확인해 주세요.");
  }
  const labor = proposal.filter(row => row?.section === "인건비");
  if (labor.length !== items.length) throw new Error("등록된 인건비 예산 항목을 확인해 주세요.");
  const lines = items.map(item => {
    const matches = labor.filter(row => row.code === item.code);
    const annual: number = matches[0]?.amount;
    if (matches.length !== 1 || !Number.isSafeInteger(annual) || annual < 0) {
      throw new Error(item.name + " 연간예산을 확인해 주세요.");
    }
    // The 2026 amendment changes the staff salary from July only.
    const staff = item.code === "LABOR-STAFF";
    const first = staff ? 2_300_000 : annual / 12;
    const second = staff ? (annual - first * 6) / 6 : first;
    if (!Number.isInteger(second) || second < 0) throw new Error(item.name + " 월 예산을 확인해 주세요.");
    const basis = staff
      ? item.basis + " (1~6월 " + first / 10_000 + "만원, 7월부터 " + second / 10_000 + "만원)"
      : item.basis;
    return { ...item, basis, first, second, annual };
  });
  const sum = (field: "first" | "second" | "annual" | "previous") =>
    lines.reduce((total, line) => total + line[field], 0);
  return {
    status: decisionLabels[status],
    lines,
    total: { first: sum("first"), second: sum("second"), annual: sum("annual"), previous: sum("previous") },
  };
}

export type LaborBudget = ReturnType<typeof laborBudget>;

export function laborWorkbook({ lines, total, status }: LaborBudget) {
  const title = "2026년 인건비 예산안 · " + status + " · 단위 원";
  return [
    {
      sheet: "인건비 예산안",
      columns: [12, 16, 15, 18, 18, 18, 50].map(width => ({ width })),
      data: [
        [title],
        ["항", "목", "세목", "월 예산 (7~12월)", "2026년 연간예산", "2025년 연간예산", "내역 및 산출근거"],
        ...lines.map((line, i) => [
          "인건비", i < 3 ? "급여" : line.name, i < 3 ? line.name : "", line.second, line.annual, line.previous, line.basis,
        ]),
        ["인건비", "소계", "", total.second, total.annual, total.previous, ""],
        [budgetNote],
      ],
    },
    {
      sheet: "월별 편성액",
      columns: [12, ...lines.map(() => 16), 18].map(width => ({ width })),
      data: [
        [title],
        ["월", ...lines.map(line => line.name), "소계"],
        ...Array.from({ length: 12 }, (_, month) => {
          const half = month < 6 ? "first" : "second";
          return [(month + 1) + "월", ...lines.map(line => line[half]), total[half]];
        }),
        ["연간예산", ...lines.map(line => line.annual), total.annual],
      ],
    },
  ];
}
