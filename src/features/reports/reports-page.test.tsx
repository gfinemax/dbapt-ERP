import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReportsPage } from "./reports-page";
import { laborBudget } from "./labor-budget";

describe("ReportsPage", () => {
  it("renders ERP bank and collection values when the server supplies live report data", () => {
    const workspace = { live: { generated_at: "2026-11-04T00:00:00Z", source: "ERP", monthly: {
      period_start: "2026-10-01", period_end: "2026-10-31", opening_balance: 1000, deposit_total: 100000,
      withdrawal_total: 20000, closing_balance: 81000, unclassified_count: 1,
      categories: [{ category: "조합원 분담금", deposit_amount: 100000, withdrawal_amount: 0, transaction_count: 1 }],
      transactions: [{ id: "tx", date: "2026-10-01T00:00:00Z", description: "분담금", counterparty: "홍길동", deposit_amount: 100000, withdrawal_amount: 0, category: "조합원 분담금", classification_status: "CONFIRMED" }],
    }, quarterly: { period_start: "2026-10-01", period_end: "2026-12-31", deposit_total: 100000,
      withdrawal_total: 20000, closing_balance: 81000, assessment_total: 200000, receipt_total: 50000, external_recognition_total: 30000, satisfied_total: 80000, active_member_count: 1 } }, history: [] };
    render(<ReportsPage initialSection="cash-flow" workspace={workspace} />);
    expect(screen.getByRole("heading", { name: "2026-10 자금 입출금명세서" })).toBeInTheDocument();
    expect(screen.getByText("81,000원")).toBeInTheDocument();
    expect(screen.getAllByText("조합원 분담금").length).toBeGreaterThan(0);
  });
  it("renders a managed report list with automatic generation and publication status", () => {
    render(<ReportsPage initialSection="overview" />);

    expect(screen.getByText("회계·자금 > 보고서·공시 > 보고서 현황")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "보고서 현황" })).toBeInTheDocument();
    expect(screen.getByText("분기 종료 다음 달 1일")).toBeInTheDocument();
    expect(screen.getByText("대상월 다음 달 1일")).toBeInTheDocument();
    expect(screen.getAllByText("홈페이지/정보몽땅 공개").length).toBeGreaterThanOrEqual(1);

    const reportTable = screen.getByRole("table", { name: "자동 생성 보고서 목록" });
    expect(within(reportTable).getByRole("columnheader", { name: "생성예정일" })).toHaveClass("text-center");
    expect(within(reportTable).getByText("2026년 1분기 실적보고서")).toBeInTheDocument();
    expect(within(reportTable).getAllByText("2026-04-01")).toHaveLength(2);
    expect(within(reportTable).getAllByText("수정필요")).toHaveLength(2);
    expect(within(reportTable).getAllByText("v2")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "재생성" })).toHaveLength(2);
  });

  it("opens printable statutory fund report documents from the report overview", () => {
    render(<ReportsPage initialSection="overview" />);

    fireEvent.click(screen.getByRole("button", { name: "월별 자금 입출금 명세서 출력" }));
    let dialog = screen.getByRole("dialog", { name: "월별 자금 입출금 명세서" });
    expect(within(dialog).getByRole("heading", { name: "2026년 3월 월별 자금 입출금 명세서" })).toBeInTheDocument();
    expect(within(dialog).getAllByText("당월 수입 합계").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("20,728,000원").length).toBeGreaterThan(0);
    expect(within(dialog).getByText("운영비 세부내역")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "브라우저 프린트" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));

    fireEvent.click(screen.getByRole("button", { name: "연간 자금운용 계획서 출력" }));
    dialog = screen.getByRole("dialog", { name: "연간 자금운용 계획서" });
    expect(within(dialog).getByRole("heading", { name: "2026년 연간 자금운용 계획서" })).toBeInTheDocument();
    expect(within(dialog).getByText("자금수입 계획")).toBeInTheDocument();
    expect(within(dialog).getByText("조합원 분담금")).toBeInTheDocument();
    expect(within(dialog).getByText("토지매입비")).toBeInTheDocument();
    expect(within(dialog).getByText("연간 자금수지")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));

    fireEvent.click(screen.getByRole("button", { name: "분기별 사업실적보고서 출력" }));
    dialog = screen.getByRole("dialog", { name: "분기별 사업실적보고서" });
    expect(within(dialog).getByRole("heading", { name: "2026년 1분기 사업실적보고서" })).toBeInTheDocument();
    expect(within(dialog).getByText("사업추진 실적")).toBeInTheDocument();
    expect(within(dialog).getByText("조합원 모집 현황")).toBeInTheDocument();
    expect(within(dialog).getByText("지급 및 증빙관리")).toBeInTheDocument();
  });

  it("renders the DOCX-based quarterly performance report", () => {
    render(<ReportsPage initialSection="performance" />);

    expect(screen.getByText("회계·자금 > 보고서·공시 > 사업실적보고서")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "대방동 지역주택조합 실적보고서" })).toBeInTheDocument();
    expect(screen.getByText("2026.1.1.부터 2026.3.31.까지")).toBeInTheDocument();
    expect(screen.getByText(/주택법 제 12조/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "DOCX 원본 양식" })).toHaveAttribute("href", "/templates/reports/performance-report-q1-2026.docx");
    expect(screen.getByRole("columnheader", { name: "주택형" })).toHaveClass("text-center");
    expect(screen.getByText("1차조합원 조합변경인가 신청중(조합원 현행화)")).toBeInTheDocument();
    expect(screen.getByText("분기별 의무 작성")).toBeInTheDocument();
  });

  it("renders the monthly cash flow statement from the spreadsheet reference", () => {
    render(<ReportsPage initialSection="cash-flow" />);

    expect(screen.getByText("회계·자금 > 보고서·공시 > 자금 입출금 명세서")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2026년 3월 자금 입출금명세서" })).toBeInTheDocument();
    expect(screen.getByText("3월 운영비 세부내역")).toBeInTheDocument();
    expect(screen.getByText("8,266,110")).toBeInTheDocument();
    expect(screen.getByText("전월말 현금예금 잔액")).toBeInTheDocument();
  });

  it("does not substitute a sample for a missing proposal", () => {
    render(<ReportsPage initialSection="budget" />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("예산표 내보내기")).toBeNull();
  });

  it("renders the registered annual operating budget and separates first and second half amounts", () => {
    const plan = laborBudget(Object.entries({
      CHAIR: 51600000, EXEC: 42000000, STAFF: 34800000, BONUS: 41600004, RETIREMENT: 9800004, STATUTORY: 11154960,
    }).map(([code, amount]) => ({ code: "LABOR-" + code, section: "인건비", amount })), "PENDING");
    const budget = { ...plan, canReadReports: true, canManage: true };
    const { rerender } = render(<ReportsPage initialSection="budget" budget={budget} />);

    expect(screen.getByText("회계·자금 > 보고서·공시 > 운영비 예산")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2026년 운영비 예산(안)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "사업비 예산 보기" })).toHaveAttribute("href", "/finance/reports/business-budget");
    expect(screen.queryByRole("table", { name: "2026년 사업비 예산표" })).toBeNull();
    expect(screen.getByText("(당기 : 2026/01/01 ~ 2026/12/31)")).toBeInTheDocument();
    const budgetTable = screen.getByRole("table", { name: "운영비 예산표" });
    expect(within(budgetTable).getByRole("columnheader", { name: "월 예산" })).toHaveClass("text-center");
    expect(within(budgetTable).getByText("조합장 급여")).toBeInTheDocument();
    expect(screen.getByText("총회 의결 대기")).toBeInTheDocument();
    expect(screen.getByText("15,312,914원")).toBeInTheDocument();
    expect(screen.getByText("16,512,914원")).toBeInTheDocument();
    expect(screen.getByText("190,954,968원")).toBeInTheDocument();
    expect(within(budgetTable).getByText("사무직원 급여 (1~6월 230만원, 7월부터 350만원)")).toBeInTheDocument();
    expect(within(budgetTable).getByText("연 4회 지급 (급여 변경분 반영)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "운영비 예산안 의결 관리" })).toHaveAttribute("href", "/basic-info/operating-2026");
    rerender(<ReportsPage initialSection="budget" budget={{ ...budget, canReadReports: false, canManage: false }} />);
    expect(screen.queryByText("운영비 예산안 의결 관리")).toBeNull();
    expect(screen.queryByText("사업비 예산 보기")).toBeNull();
  });
});
