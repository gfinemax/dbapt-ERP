import { expenseProject } from "./expense-project";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { getResolutionSubject, getResolutionOverBudgetAmount } from "./expense-resolution-display";
import { normalizeExpenseTiming } from "./expense-resolution-domain";
import { getExpenseTimingLabel } from "./expense-resolution-calculations";
import { getRelatedVoucherNo, getVoucherStatusLabel } from "./expense-resolution-document";
import { type ManagedExpenseResolution, type ResolutionDocumentType } from "./expense-resolution-types";

function getResolutionTypeLabel(type: ResolutionDocumentType) {
  return type === "BATCH" ? "일괄" : "단일";
}

const expenseResolutionExportHeaders = [
  "결의서번호",
  "건명",
  "작성방식",
  "프로젝트/사업과제",
  "작성일",
  "작성자",
  "집행/지출/정산일",
  "업무유형",
  "지출구분",
  "운영비 세부구분",
  "대표 거래처",
  "거래처명",
  "대표 계정항목",
  "예산항목",
  "항목수",
  "공급가액",
  "부가세",
  "총지급액",
  "예산초과건수",
  "예산초과금액",
  "현재결재자",
  "승인상태",
  "지급상태",
  "전표상태",
  "전표번호",
  "증빙여부",
  "지급은행",
  "지급계좌번호",
  "예금주",
  "지급일",
  "정산상태",
  "지출사유",
  "관련계약",
  "관련회의",
  "메모",
] as const;

function escapeCsvCell(value: string | number | undefined) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function buildExpenseResolutionExportRow(resolution: ManagedExpenseResolution) {
  return [
    resolution.resolutionNo,
    getResolutionSubject(resolution),
    getResolutionTypeLabel(resolution.resolutionType),
    expenseProject(resolution) || "-",
    resolution.createdAt,
    resolution.author,
    resolution.plannedPaymentDate,
    getExpenseTimingLabel(normalizeExpenseTiming(resolution)),
    resolution.expenseType,
    resolution.operationExpenseDetail,
    resolution.representativeVendorName,
    resolution.vendorName,
    resolution.representativeAccountTitle,
    resolution.budgetItem,
    `${resolution.itemCount}건`,
    formatExpenseResolutionAmount(resolution.supplyAmount),
    formatExpenseResolutionAmount(resolution.vat),
    formatExpenseResolutionAmount(resolution.totalPaymentAmount),
    `${resolution.overBudgetItemCount}건`,
    formatExpenseResolutionAmount(getResolutionOverBudgetAmount(resolution)),
    resolution.currentApprover ?? "없음",
    resolution.approvalStatus,
    resolution.paymentStatus,
    getVoucherStatusLabel(resolution),
    getRelatedVoucherNo(resolution),
    resolution.evidenceAttached ? "첨부완료" : "미첨부",
    resolution.paymentBank,
    resolution.paymentAccountNo,
    resolution.accountHolder,
    resolution.paidAt ?? "-",
    resolution.settlementStatus,
    resolution.reason || "-",
    resolution.relatedContract || "-",
    resolution.relatedMeeting || "-",
    resolution.memo || "-",
  ];
}

export function buildExpenseResolutionExportCsv(resolutions: ManagedExpenseResolution[]) {
  return [expenseResolutionExportHeaders, ...resolutions.map(buildExpenseResolutionExportRow)].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}
