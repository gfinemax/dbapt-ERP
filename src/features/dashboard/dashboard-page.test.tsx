import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildDashboardStats } from "./dashboard-data";
import { DashboardPage } from "./dashboard-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("DashboardPage", () => {
  it("renders the ERP shell and first dashboard modules", () => {
    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "대방동 지역주택조합 ERP" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("조합원관리").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "회계·자금" })).toBeInTheDocument();
    expect(screen.getByText("총회관리")).toBeInTheDocument();
    expect(screen.getAllByText("연동 상태").length).toBeGreaterThan(0);
  });

  it("renders a compact KPI panel with circular progress indicators", () => {
    render(<DashboardPage dashboardStats={buildDashboardStats(85, null, {
      collection: { percent: 82.4, total: 100000, used: 82400 },
      budget: { percent: 64.8, total: 200000, used: 129600 },
      land: { percent: 71.2, total: 10000, used: 7120 },
    })} />);

    const kpiPanel = screen.getByRole("region", { name: "핵심 운영 지표" });

    expect(within(kpiPanel).getByText("등기조합원")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("85명")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("지출결의 승인대기")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("조회 불가")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("다음 총회")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("12월 26일")).toBeInTheDocument();
    expect(within(kpiPanel).getByRole("progressbar", { name: "납부율 82.4%" })).toHaveAttribute("aria-valuenow", "82.4");
    expect(within(kpiPanel).getByRole("progressbar", { name: "예산 집행률 64.8%" })).toHaveAttribute("aria-valuenow", "64.8");
    expect(within(kpiPanel).getByRole("progressbar", { name: "토지 확보율 71.2%" })).toHaveAttribute("aria-valuenow", "71.2");
    expect(within(kpiPanel).getByText("17,600원").closest("a")).toHaveAttribute("href", "/finance/collections");
    expect(within(kpiPanel).getByText("70,400원").closest("a")).toHaveAttribute("href", "/finance/reimbursements?tab=budgets");
    expect(within(kpiPanel).getByText("2,880㎡").closest("a")).toHaveAttribute("href", "https://db-landon.vercel.app/dashboard/home");
    expect(within(kpiPanel).getByRole("table", { name: "핵심 운영 지표 요약" })).toBeInTheDocument();
  });

  it("distinguishes an absent integration, zero collections and overruns", () => {
    render(<DashboardPage dashboardStats={buildDashboardStats(85, 0, {
      collection: { percent: 0, total: 4576052940, used: 0, note: "조합원 단위 인정 211건 제외" },
      budget: { percent: 110, total: 1000, used: 1100 },
      land: { percent: null, reason: "미연동" },
    })} />);
    const panel = within(screen.getByRole("region", { name: "핵심 운영 지표" }));
    expect(panel.getByRole("progressbar", { name: "납부율 0.0%" })).toBeVisible();
    expect(panel.getByText("조합원 단위 인정 211건 제외")).toBeVisible();
    expect(panel.getByText("초과")).toBeVisible();
    expect(panel.getByText("100원")).toBeVisible();
    expect(panel.getByText("미연동")).toBeVisible();
    expect(panel.getAllByRole("progressbar")).toHaveLength(2);
  });

  it("renders the registered member count supplied by the route", () => {
    render(<DashboardPage dashboardStats={buildDashboardStats(371)} />);

    const kpiPanel = screen.getByRole("region", { name: "핵심 운영 지표" });

    expect(within(kpiPanel).getByText("등기조합원")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("371명")).toBeInTheDocument();
  });

  it("renders the cash flow and voucher processing widget with period settings", () => {
    render(<DashboardPage />);

    expect(screen.getByRole("heading", { name: "자금 입출금 및 전표처리 현황" })).toBeInTheDocument();
    expect(screen.getByText(/^조회기준일시 : \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "월별" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("조합원 분담금")).toBeInTheDocument();
    expect(screen.getByText("증빙누락 2건")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "보고서" })).not.toBeInTheDocument();
    expect(screen.queryByText("실적보고서")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "입출식예금 잔액" })).toBeInTheDocument();
    expect(screen.getAllByText("1,436,936원")).toHaveLength(2);
    expect(screen.getByText("신협")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "조회기간 설정" }));

    expect(screen.getByRole("dialog", { name: "조회기간 설정" })).toBeInTheDocument();
    expect(screen.getByText("2026년 01월 01일 ~ 2026년 12월 31일")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1년" })).toHaveClass("bg-[var(--color-deep-cobalt)]");
    expect(within(screen.getByRole("dialog", { name: "조회기간 설정" })).getByLabelText("은행/카드 거래내역")).toBeChecked();
  });

  it("switches the cash flow chart between daily, monthly, and quarterly views", () => {
    render(<DashboardPage />);

    expect(screen.getByRole("button", { name: "월별" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("11월")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "일별" }));

    expect(screen.getByRole("button", { name: "일별" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "월별" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("6월 1일")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "분기별" }));

    expect(screen.getByRole("button", { name: "분기별" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "일별" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("1/4분기")).toBeInTheDocument();
  });

  it("uses compact typography in the cash flow widget", () => {
    render(<DashboardPage />);

    expect(screen.getByText(/^\d{4}\.\d{2}\.\d{2}/)).toHaveClass("text-xl");
    expect(screen.getByRole("heading", { name: "자금 입출금 및 전표처리 현황" })).toHaveClass("text-lg");
    expect(screen.getByText(/^조회기준일시 : \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/).parentElement).toHaveClass("text-xs");
    expect(screen.getByRole("heading", { name: "수입" })).toHaveClass("text-sm");
    expect(screen.getByText("증빙누락 2건").parentElement).toHaveClass("text-xs");
  });
});
