import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildDashboardStats } from "./dashboard-data";
import { periods, type CashRow } from "./cash-flow";
import { DashboardPage } from "./dashboard-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("DashboardPage", () => {
  it("streams the member count independently and links to registered members", async () => {
    const count = Promise.withResolvers<Response>();
    const fetchCount = vi.spyOn(globalThis, "fetch").mockReturnValueOnce(count.promise);
    await act(async () => { render(<DashboardPage liveMembers dashboardStats={buildDashboardStats(null, 23)} />); });
    expect(fetchCount).toHaveBeenCalledTimes(1);
    fetchCount.mockRestore();
    const card = screen.getByRole("link", { name: /등기조합원.*조회 중/ });
    expect(card).toHaveAttribute("href", "/members?tier=등기조합원");
    expect(screen.getByText("23건")).toBeVisible();
    await act(async () => { count.resolve(Response.json({count:91})); });
    expect(within(card).getByText("91명")).toBeVisible();
  });
  it("renders the ERP shell and first dashboard modules", () => {
    render(<DashboardPage />);

    expect(screen.getByRole("heading", { name: "업무 대시보드" })).toBeInTheDocument();
    expect(screen.getAllByText("조합원관리").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "회계·자금" })).toBeInTheDocument();
    expect(screen.getByText("총회관리")).toBeInTheDocument();
    expect(screen.getAllByText("연동 상태").length).toBeGreaterThan(0);
  });

  it("renders a compact KPI panel with circular progress indicators", () => {
    render(
      <DashboardPage
        dashboardStats={buildDashboardStats(85, null, {
          collection: { percent: 82.4, total: 100000, used: 82400 },
          budget: { percent: 64.8, total: 200000, used: 129600 },
          land: { percent: 71.2, total: 10000, used: 7120 },
        })}
      />,
    );

    const kpiPanel = screen.getByRole("region", { name: "핵심 운영 지표" });

    expect(within(kpiPanel).getByText("등기조합원")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("85명")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("지출결의 승인대기")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("조회 불가")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("다음 총회")).toBeInTheDocument();
    expect(within(kpiPanel).getByText("12월 26일")).toBeInTheDocument();
    expect(within(kpiPanel).getByRole("progressbar", { name: "납부율 82.4%" })).toHaveAttribute(
      "aria-valuenow",
      "82.4",
    );
    expect(within(kpiPanel).getByRole("progressbar", { name: "예산 집행률 64.8%" })).toHaveAttribute(
      "aria-valuenow",
      "64.8",
    );
    expect(within(kpiPanel).getByRole("progressbar", { name: "토지 확보율 71.2%" })).toHaveAttribute(
      "aria-valuenow",
      "71.2",
    );
    expect(within(kpiPanel).getByText("17,600원").closest("a")).toHaveAttribute(
      "href",
      "/finance/collections",
    );
    expect(within(kpiPanel).getByText("70,400원").closest("a")).toHaveAttribute(
      "href",
      "/finance/reimbursements?tab=budgets",
    );
    expect(within(kpiPanel).getByText("2,880㎡").closest("a")).toHaveAttribute(
      "href",
      "https://db-landon.vercel.app/dashboard/home",
    );
    expect(within(kpiPanel).getAllByText("산출 내역")).toHaveLength(3);
  });

  it("distinguishes an absent integration, zero collections and overruns", () => {
    render(
      <DashboardPage
        dashboardStats={buildDashboardStats(85, 0, {
          collection: { percent: 0, total: 4576052940, used: 0, note: "조합원 단위 인정 211건 제외" },
          budget: { percent: 110, total: 1000, used: 1100 },
          land: { percent: null, reason: "미연동" },
        })}
      />,
    );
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

  const row: CashRow = {
    id: "b",
    date: "2026-06-30",
    income: 0,
    expense: 1000,
    stage: "승인완료",
    page: 2,
    evidence: "NONE",
    resolution: "r",
  };
  it("keeps daily, monthly and quarterly boundaries in sync", () => {
    const rows = [row, { ...row, date: "2026-07-01", income: 3000, expense: 0 }];
    expect(periods(rows, 2026, "일별", 6)[29].rows).toEqual([row]);
    expect(periods([], 2024, "일별", 2)).toHaveLength(29);
    expect(periods(rows, 2026, "월별", 6)[6].income).toBe(3000);
    expect(periods(rows, 2026, "분기별", 6)[1]).toMatchObject({
      from: "2026-04-01",
      to: "2026-06-30",
      expense: 1000,
      income: 0,
    });
  });

  it("shows actual balances and drilldowns for the selected period", async () => {
    const cash = {
      year: 2026,
      flow: Promise.resolve({ readAt: "2026-12-15T01:00:00Z", rows: [row] }),
      accounts: Promise.resolve([
        { id: "a", balance: 0, name: "신협", synced: null },
        { id: "b", balance: null, name: "미확인", synced: null },
      ]),
    };
    await act(async () => {
      render(<DashboardPage cash={cash} />);
    });
    expect(screen.getByText(/잔액 확인 1\/2/)).toBeVisible();
    expect(screen.getByText(/증빙 없음·불비 1건/)).toBeVisible();
    const stage = within(screen.getByText("승인완료 1건").closest("details")!);
    expect(stage.queryByRole("link", {hidden:true})).toBeNull();
    fireEvent.click(screen.getByText("승인완료 1건"));
    await stage.findByRole("link");
    expect(
      within(screen.getByText("승인완료 1건").closest("details")!).getByRole("link").getAttribute("href"),
    ).toContain("page=2&transactionId=b");
    fireEvent.click(screen.getByText("5월"));
    expect(screen.queryByText(/증빙 없음·불비/)).toBeNull();
    fireEvent.click(screen.getByText("분기별"));
    expect(screen.getByText("2분기 전표 처리")).toBeVisible();
    fireEvent.click(screen.getByText("일별"));
    expect(screen.getByText("6월 30일 전표 처리")).toBeVisible();
    fireEvent.click(screen.getByText("위젯 설정"));
    fireEvent.click(screen.getByLabelText("입출금·전표"));
    expect(screen.queryByText("자금 입출금")).toBeNull();
  });
  it("does not substitute demo amounts on read failures", async () => {
    await act(async () => {
      render(
        <DashboardPage cash={{ year: 2026, flow: Promise.resolve(null), accounts: Promise.resolve(null) }} />,
      );
    });
    expect(screen.getByText(/거래 조회 불가/)).toBeVisible();
    expect(screen.queryByText("1,436,936원")).toBeNull();
  });
});
