import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./api/dashboard/registered-members/route";
vi.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
import Home from "./page";
import { listDashboardDocuments } from "@/features/approval/approval-repository";

vi.mock("@/features/dashboard/cash-flow-repository", () => ({dashboardCash: () => undefined}));
vi.mock("@/features/finance/reimbursement-repository", () => ({
  reimbursementDb: () => ({ schema: () => ({ rpc: async () => ({ data: {
    assessments: [{ status: "ACTIVE", due_date: "2020-01-01", assessed_amount: 100, satisfied_amount: 25 }],
  } }) }) }),
}));
vi.mock("@/features/dashboard/today-work-repository", () => ({
  loadFinanceWork: vi.fn(async () => ({ payments: null, resolutions: [], unavailable: [] })),
}));
vi.mock("@/features/finance/finance-navigation-badges", () => ({
  loadInboxSummary: vi.fn(async () => ({ tasks: [], generalIds: [], all: 23, expense: 17 })),
}));
vi.mock("@/features/approval/approval-repository", () => ({
  listDashboardDocuments: vi.fn(async () => []),
  getApprovalBudgetSummary: vi.fn(async () => ({ approved: 0, available: 0, executed: 0, reserved: 0 })),
}));
import { fetchPeopleOnMembersTable } from "@/lib/peopleon/members-table";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";

vi.mock("@/lib/peopleon/members-table", () => ({
  fetchPeopleOnMembersTable: vi.fn(),
}));
vi.mock("@/features/finance/reimbursement-auth", () => ({
  reimbursementIdentity: vi.fn(),
}));
vi.mock("@/app/finance/reimbursements/actions", () => ({
  reimbursementLogin: vi.fn(),
  reimbursementLogout: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ refresh: vi.fn() }),
}));

describe("home route", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(GET));
    vi.mocked(reimbursementIdentity).mockResolvedValue({
      active: true,
      display_name: "운영 관리자",
      organization_id: "organization-one",
      permissions: ["ADMIN"],
      user_id: "user-one",
    });
  });

  it("uses the registered peopleON member total for the dashboard KPI", async () => {
    vi.mocked(fetchPeopleOnMembersTable).mockResolvedValueOnce({
      pagination: {
        hasNext: false,
        hasPrevious: false,
        page: 1,
        pageSize: 1,
        totalCount: 85,
        totalPages: 85,
      },
      rows: [],
    });

    const page = await Home();
    expect(fetchPeopleOnMembersTable).not.toHaveBeenCalled();
    await act(async () => { render(page); });

    expect(fetchPeopleOnMembersTable).toHaveBeenCalledWith({
      page: "1",
      pageSize: "1",
      tier: "등기조합원",
    });

    const kpiPanel = await screen.findByRole("region", { name: "핵심 운영 지표" });

    expect(within(kpiPanel).getByText("등기조합원")).toBeInTheDocument();
    expect(within(kpiPanel).getByRole("link", { name: "17건" })).toHaveAttribute("href", "/approval/inbox?type=expense");
    expect(screen.getByRole("link", { name: /내 결재 대기 23건/ })).toHaveAttribute("href", "/approval/inbox?type=all");
    expect(within(kpiPanel).getByRole("progressbar", { name: "납부율 25.0%" })).toBeVisible();
    expect(within(kpiPanel).getByText("편성예산 없음")).toBeVisible();
    expect(within(kpiPanel).getByText("85명")).toBeInTheDocument();
    expect(screen.getByText("운영 관리자")).toBeInTheDocument();
  });

  it("shows the signed-in navigation while approval documents are still pending", async () => {
    let complete!: () => void;
    vi.mocked(listDashboardDocuments).mockReturnValueOnce(new Promise(resolve => {
      complete = () => resolve([]);
    }));
    await act(async () => { render(await Home()); });
    expect(screen.getByText("운영 관리자")).toBeVisible();
    expect(screen.getByRole("button", { name: "사이드바 닫기" })).toBeEnabled();
    expect(screen.getByText("결재 문서를 불러오는 중…")).toBeVisible();
    await act(async () => { complete(); });
    expect(screen.queryByText("결재 문서를 불러오는 중…")).toBeNull();
  });

  it("requires the shared ERP session before rendering dashboard data", async () => {
    vi.mocked(reimbursementIdentity).mockResolvedValueOnce(null);

    render(await Home());

    expect(screen.getByRole("heading", { name: "ERP 로그인" })).toBeInTheDocument();
    expect(screen.getAllByText("로그인 필요").length).toBeGreaterThan(0);
    expect(fetchPeopleOnMembersTable).not.toHaveBeenCalled();
    expect(listDashboardDocuments).not.toHaveBeenCalled();
  });

  it("does not expose the aggregate to anonymous requests", async () => {
    vi.mocked(reimbursementIdentity).mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
    expect(fetchPeopleOnMembersTable).not.toHaveBeenCalled();
  });
});
