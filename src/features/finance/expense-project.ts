export type ProjectSource = {
  projectName?: string;
  expenseType?: string;
  actualExpenseDate?: string;
  plannedPaymentDate?: string;
  createdAt?: string;
  subject?: string;
  reason?: string;
  budgetMonth?: string;
  budgetItem?: string;
  representativeAccountTitle?: string;
};

const annual = ["일반운영", "정기총회", "임시총회", "이사회"];
const ongoing = ["조합원 현행화", "사업부지 매입", "ERP 구축"];
const aliases = new Map([
  ["사무국 운영관리", "일반운영"], ["사무국 비품 구입", "일반운영"], ["조합 일반운영", "일반운영"],
  ["정기총회 준비", "정기총회"], ["이사회 운영", "이사회"],
  ["조합원 현행화 작업", "조합원 현행화"], ["제3차 사업부지 매입 추진", "사업부지 매입"],
  ["홈페이지·ERP 구축", "ERP 구축"],
]);

export function projectYear(row: ProjectSource) {
  return (row.actualExpenseDate || row.plannedPaymentDate || row.createdAt || "").slice(0, 4);
}

export function projectNameOptions(year: string) {
  return [...annual.map(name => year ? year + "년 " + name : name), ...ongoing,
    "동작구청 실태조사 대응", "업무대행계약 해지 대응", "탈퇴·자격상실 환불관리", "세무·회계 정비", "기타"];
}

// Only exact template names are aliases. Preserve the spelling of custom projects.
export function standardProject(name: string, year = "") {
  const match = /^(?:(\d{4})년?\s*)?(.+)$/.exec(name.trim());
  if (!match) return "";
  const label = aliases.get(match[2]) ?? match[2];
  if (annual.includes(label)) {
    const y = year || match[1];
    return y ? y + "년 " + label : label;
  }
  return !match[1] && ongoing.includes(label) ? label : "";
}

export function expenseProject(row: ProjectSource) {
  const year = projectYear(row);
  const name = row.projectName?.trim();
  if (name) return standardProject(name, year) || name;
  if (!year || row.expenseType !== "운영비") return "";
  const purpose = [row.subject, row.reason].join(" ").replace(/(정기|임시)\s+총회/g, "$1총회");
  const events = annual.slice(1).filter(label => purpose.includes(label));
  if (events.length === 1 && !purpose.includes("비정기총회")) return year + "년 " + events[0];
  if (/총회|이사회|대의원|회의|실태조사|사업부지|조합원 환불|사업비/.test(purpose)) return "";
  return year + "년 일반운영";
}

// The source of funds is independent of the expense account and of any approval exemption.
export function projectFundingSource(row: ProjectSource) {
  if (projectYear(row) !== "2026" || (row.budgetMonth && !row.budgetMonth.startsWith("2026-"))) return;
  const project = expenseProject(row);
  if (!project) return;
  return project === "2026년 일반운영" ? "운영비" : "사업비";
}

export function projectBudgetLabel(row: ProjectSource) {
  if (projectFundingSource(row) !== "사업비") return;
  const purpose = [row.projectName, row.subject, row.reason, row.budgetItem, row.representativeAccountTitle].join(" ");
  return /사업부지|토지|부지\s*매입|금융\s*(비용|수수료)|대출\s*(이자|수수료)|이자비용|지급이자|차입금|건축비|공사비|시공비/.test(purpose)
    ? "사업비 항목 확인 필요" : "사업비 › 부대비용";
}
