import type { ManagedExpenseResolution, PaymentTarget, EvidenceType } from "./expense-resolution-types";

export const currentUser = {
  name: "오학동",
  title: "사무국장",
};

export const currentUserName = `${currentUser.name} ${currentUser.title}`;

export const paymentTargets: PaymentTarget[] = [
  {
    accountHolder: "오학동",
    accountNumber: "110-123-456789",
    bankName: "국민은행",
    id: "staff-oh",
    label: "오학동 사무국장",
    sourceLabel: "직원 기본정보",
  },
  {
    accountHolder: "대방사무용품",
    accountNumber: "1002-333-444555",
    bankName: "우리은행",
    id: "vendor-office",
    label: "대방사무용품",
    sourceLabel: "업체 기본정보",
  },
  {
    accountHolder: "박서연",
    accountNumber: "110-987-654321",
    bankName: "신한은행",
    id: "member-refund",
    label: "박서연 조합원",
    sourceLabel: "조합원 환불계좌",
  },
  {
    accountHolder: "",
    accountNumber: "",
    bankName: "",
    id: "manual",
    label: "직접 입력",
    sourceLabel: "이번 결의서 직접 입력",
  },
];

export const resolutionNoPrefix = "지결";

export const evidenceTypeOptions: EvidenceType[] = ["세금계산서", "계산서", "영수증", "현금영수증", "이체확인증", "계약서", "견적서", "의결서", "기타"];

export const transactionEvidenceTypeOptions: EvidenceType[] = ["세금계산서", "계산서", "영수증", "현금영수증", "이체확인증", "기타"];

export function normalizeExpenseProjectName(input: string) {
  const name = input.trim().normalize("NFC").replace(/\s+/g, " ");
  return name.length <= 100 && !/\p{Cc}/u.test(name) ? name : "";
}

const businessBudgetBasis = "2026년 정기총회 의결 사업비 예산 집행";

// Display the project's budget category separately from the posted operating budget.
export function projectBudgetLabel(row: Pick<ManagedExpenseResolution,
  "projectName" | "approvalSkipReason" | "budgetMonth" | "actualExpenseDate"
>) {
  return row.approvalSkipReason === businessBudgetBasis
    && /^2026년?\s*임시총회$/.test(row.projectName?.trim() ?? "")
    && (row.budgetMonth || row.actualExpenseDate)?.startsWith("2026-")
    ? "사업비 › 부대비용 (프로젝트 기준)" : undefined;
}

export const approvalSkipReasons = [
  "승인 예산 내 일상 지출",
  businessBudgetBasis,
  "정기·반복 지출",
  "기존 계약에 따른 지급",
];

export const projectNameOptions = [
  "사무국 비품 구입",
  "사무국 운영관리",
  "2026년 정기총회 준비",
  "2026 임시총회",
  "이사회 운영",
  "동작구청 실태조사 대응",
  "업무대행계약 해지 대응",
  "조합원 현행화 작업",
  "탈퇴·자격상실 환불관리",
  "제3차 사업부지 매입 추진",
  "홈페이지·ERP 구축",
  "세무·회계 정비",
  "기타",
];

export const batchEvidenceTypeOptions = ["세금계산서", "계산서", "카드영수증", "현금영수증", "계좌이체확인증", "견적서", "계약서", "의결서", "기타"];

export const legacyOperatingExpenseDetailOptions = [
  "조합장 급여",
  "사무장 급여",
  "사무직원 급여",
  "상여금",
  "보험료",
  "퇴직예치금",
  "감사비",
  "회의비",
  "업무추진비",
  "임대료",
  "도서인쇄비",
  "사무등록비",
  "사무용품비",
  "소모품비",
  "복리후생비",
  "수선비",
  "광고비",
  "수도광열비",
  "통신비",
  "여비교통비",
  "지급수수료",
  "예비비",
  "기타",
];
