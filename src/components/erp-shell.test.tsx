import { ApprovalProvider } from "./approval-navigation";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const navigation = vi.hoisted(() => ({ badges: vi.fn() }));
vi.mock("@/app/finance/navigation/actions", () => ({ loadFinanceNavigationBadgesAction: navigation.badges }));

vi.mock("@/app/finance/quick-menu/actions", () => ({
  loadQuickMenuPreferencesAction: vi.fn(async () => ({ authenticated: false, menuIds: null, revision: 0 })),
  saveQuickMenuPreferencesAction: vi.fn(),
}));
import { ErpShell } from "./erp-shell";
import { clearFinanceBadgesCache } from "./finance-navigation-badges-client";
async function renderShell(element: ReactElement) {
  const mounted = render(element);
  await waitFor(() => expect(screen.queryByText("설정을 불러오는 중입니다.")).not.toBeInTheDocument());
  return mounted;
}

describe("ErpShell", () => {
  beforeEach(() => { clearFinanceBadgesCache(); localStorage.clear(); navigation.badges.mockReset().mockResolvedValue({}); });

  it("offers contextual help and menu search when signed out", async () => {
    await renderShell(<ErpShell><p>로그인 전 화면</p></ErpShell>);
    expect(screen.getByRole("link", { name: "도움말" })).toHaveAttribute("href", "/help");
    expect(screen.getByRole("button", { name: "이 화면 도움말" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "메뉴·기능 검색" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "알림" })).toBeInTheDocument();
    expect(screen.queryByText("로그인 필요")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "로그아웃" })).not.toBeInTheDocument();
  });

  it("submits the logout form on a signed-in page without a page-specific action", async () => {
    await renderShell(<ErpShell activeDetailLabel="지출결의서 관리" activeLabel="회계·자금" userLabel="테스트 사용자"><p>지출결의서 관리</p></ErpShell>);
    const form = screen.getByRole("button", { name: "로그아웃" }).closest("form");
    expect(form).toHaveAttribute("method", "post");
    expect(form).toHaveAttribute("action", "/api/auth/logout");
  });

  it("shows progress immediately, ignores duplicate submissions and lets the user retry", async () => {
    const first = Promise.withResolvers<Response>();
    const fallback = vi.fn();
    const request = vi.spyOn(globalThis, "fetch")
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(new Error("network"));
    try {
      await renderShell(<ErpShell userLabel="테스트 사용자" logoutAction={fallback}><p>업무</p></ErpShell>);
      const button = screen.getByRole("button", { name: "로그아웃" });
      expect(button).toHaveTextContent("나가기");
      fireEvent.click(button);
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("aria-busy", "true");
      expect(button).toHaveTextContent("나가는 중");
      fireEvent.submit(button.closest("form")!);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({
        method: "POST", headers: { Accept: "application/json" }, credentials: "same-origin",
      }));
      expect(fallback).not.toHaveBeenCalled();
      first.resolve(new Response(null, { status: 403 }));
      expect(await screen.findByRole("alert")).toHaveTextContent("다시 시도");
      expect(button).toBeEnabled();
      fireEvent.click(button);
      await screen.findByRole("alert");
      expect(request).toHaveBeenCalledTimes(2);
      expect(button).toBeEnabled();
    } finally {
      request.mockRestore();
    }
  });

  it("highlights the explicitly selected approval detail menu", async () => {
    await renderShell(<ErpShell activeDetailLabel="새 기안" activeLabel="기안·결재"><p>새 기안 작성</p></ErpShell>);
    const detailMenu = screen.getByRole("navigation", { name: "기안·결재 상세 메뉴" });
    expect(within(detailMenu).getByRole("link", { name: "새 기안" })).toHaveAttribute("aria-current", "page");
    expect(navigation.badges).not.toHaveBeenCalled();
  });

  it("separates document scopes and restricts the settings shortcut to admins", async () => {
    const screenFor = (role: string) => <ApprovalProvider permissions={[role]}>
      <ErpShell activeDetailLabel="내 작성문서" activeLabel="기안·결재">본문</ErpShell>
    </ApprovalProvider>;
    const view = render(screenFor("APPROVE"));
    const links = within(screen.getByRole("navigation", { name: "기안·결재 상세 메뉴" }));
    expect(links.getByRole("link", { name: "내 작성문서" })).toHaveAttribute("aria-current", "page");
    expect(links.getByRole("link", { name: "내가 처리한 문서" })).toHaveAttribute("href", "/approval/documents?scope=processed");
    expect(links.queryByRole("link", { name: "결재 설정" })).toBeNull();
    view.rerender(screenFor("ADMIN"));
    expect(links.getByRole("link", { name: "결재 설정" })).toHaveAttribute("href", "/basic-info/approval");
  });

  it("orders finance workspaces by task priority and separates their sections", async () => {
    await renderShell(<ErpShell activeLabel="회계·자금"><p>본문</p></ErpShell>);
    const workspaceNavigation = screen.getByRole("navigation", { name: "회계·자금 업무 영역" });
    expect(within(workspaceNavigation).getAllByRole("link").map((link) => link.textContent)).toEqual([
      "업무 홈", "수납·지급", "거래·대사", "지출결의", "전표·증빙", "예산·결산", "보고서·공시",
      "채권·채무", "인사·급여", "세무 자료", "기준정보", "연동·설정",
    ]);
    ["오늘 할 일", "핵심 회계 업무", "전문 업무", "관리"].forEach((label) => {
      expect(within(workspaceNavigation).getByText(label)).toBeInTheDocument();
    });
    expect(within(workspaceNavigation).getByRole("link", { name: "업무 홈" })).toHaveAttribute("aria-current", "page");
    const detailMenu = screen.getByRole("navigation", { name: "회계·자금 상세 메뉴" });
    expect(within(detailMenu).getAllByRole("link").map((link) => link.textContent)).toEqual(["업무현황", "통합 결재함"]);
    expect(within(detailMenu).getByRole("link", { name: "업무현황" })).toHaveAttribute("aria-current", "page");
  });

  it("routes every finance workspace to an implemented destination", async () => {
    await renderShell(<ErpShell activeLabel="회계·자금"><p>본문</p></ErpShell>);
    const menu = screen.getByRole("navigation", { name: "회계·자금 업무 영역" });
    const expectedRoutes = {
      "업무 홈": "/finance/workspace",
      "수납·지급": "/finance?workspace=cash",
      "거래·대사": "/finance/bank-transactions",
      "지출결의": "/finance/expense-resolutions?scope=actionable",
      "전표·증빙": "/finance",
      "예산·결산": "/finance?workspace=budget",
      "보고서·공시": "/finance/reports",
      "채권·채무": "/finance?workspace=receivables",
      "인사·급여": "/hr-payroll",
      "세무 자료": "/finance?workspace=tax",
      "기준정보": "/basic-info",
      "연동·설정": "/finance?workspace=settings",
    };
    Object.entries(expectedRoutes).forEach(([label, href]) => {
      expect(within(menu).getByRole("link", { name: label })).toHaveAttribute("href", href);
    });
    expect(within(menu).queryByRole("link", { name: "부가서비스" })).not.toBeInTheDocument();
  });

  it.each([
    ["수납·지급", "분담금 수납관리", "/finance/collections"],
    ["거래·대사", "미매칭 거래 검토", "/finance/bank-unmatched"],
    ["지출결의", "지출결의서 관리", "/finance/expense-resolutions?scope=actionable"],
    ["전표·증빙", "수입·지출 전표관리", "/finance"],
    ["예산·결산", "월 마감", "/finance/month-close"],
    ["보고서·공시", "보고서 현황", "/finance/reports"],
    ["기준정보", "은행계좌 관리", "/basic-info?section=bank-accounts"],
    ["연동·설정", "은행 거래 업로드", "/finance/bank-transactions/upload"],
    ["연동·설정", "시스템 속도", "/finance/performance"],
  ])("renders %s with its own focused detail menu", async (workspace, detail, href) => {
    await renderShell(<ErpShell activeLabel="회계·자금" activeWorkspaceLabel={workspace} activeDetailLabel={detail}><p>본문</p></ErpShell>);
    expect(screen.getByRole("link", { name: workspace })).toHaveAttribute("aria-current", "page");
    const detailMenu = screen.getByRole("navigation", { name: "회계·자금 상세 메뉴" });
    expect(within(detailMenu).getByRole("link", { name: detail })).toHaveAttribute("href", href);
    expect(within(detailMenu).getByRole("link", { name: detail })).toHaveAttribute("aria-current", "page");
  });

  it("keeps old page labels mapped to the new workspace and detail names", async () => {
    await renderShell(<ErpShell activeLabel="회계/자금" activeWorkspaceLabel="통합 거래관리" activeDetailLabel="계좌 연동 설정"><p>본문</p></ErpShell>);
    expect(screen.getByRole("link", { name: "연동·설정" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "은행계좌 연동" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("회계·자금")).toBeInTheDocument();
  });

  it("opens mobile navigation with the current focused workspace", async () => {
    await renderShell(<ErpShell activeLabel="회계·자금" activeWorkspaceLabel="수납·지급" activeDetailLabel="조합 지급대기"><p>본문</p></ErpShell>);
    const toggle = screen.getByRole("button", { name: "회계·자금 · 조합 지급대기 메뉴 열기" });
    fireEvent.click(toggle);
    const menu = screen.getByRole("navigation", { name: "회계·자금 모바일 상세 메뉴" });
    expect(within(menu).getByRole("link", { name: "조합 지급대기" })).toHaveAttribute("aria-current", "page");
    const workspaceMenus = screen.getAllByRole("navigation", { name: "회계·자금 업무 영역" });
    expect(within(workspaceMenus[1]).getByRole("link", { name: "수납·지급" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(toggle);
    expect(screen.queryByRole("navigation", { name: "회계·자금 모바일 상세 메뉴" })).not.toBeInTheDocument();
  });

  it("shows actionable queue badges on both workspace and detail links", async () => {
    navigation.badges.mockResolvedValue({ "지출 원본": 3, "지출 등록·신청": 2, "증빙자료 관리": 1 });
    await renderShell(<ErpShell activeLabel="회계·자금" activeWorkspaceLabel="지출결의" activeDetailLabel="지출 원본"><p>본문</p></ErpShell>);
    expect(await screen.findByLabelText("지출결의 대기 5건")).toHaveTextContent("5");
    const detailMenu = screen.getByRole("navigation", { name: "회계·자금 상세 메뉴" });
    expect(within(detailMenu).getByLabelText("지출 원본 대기 3건")).toHaveTextContent("3");
    await waitFor(() => expect(navigation.badges).toHaveBeenCalledTimes(1));
  });

  it("leaves room for the global favorites bar without duplicating it", async () => {
    await renderShell(<ErpShell activeLabel="회계·자금"><p>본문</p></ErpShell>);
    expect(screen.getByRole("banner")).toHaveClass("top-16");
    expect(screen.getByRole("complementary", { name: "사이드바" })).toHaveClass("top-16");
    expect(screen.queryByRole("navigation", { name: "즐겨찾기 바로가기" })).not.toBeInTheDocument();
  });

  it("collapses to an accessible icon rail without hiding finance navigation", async () => {
    await renderShell(<ErpShell activeLabel="회계·자금"><p>본문</p></ErpShell>);
    fireEvent.click(screen.getByRole("button", { name: "사이드바 닫기" }));
    const rail = screen.getByRole("navigation", { name: "축소된 전체 메뉴" });
    expect(within(rail).getByRole("link", { name: "회계·자금" })).toHaveAttribute("href", "/finance/workspace");
    expect(within(rail).getByRole("link", { name: "회계·자금" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "사이드바 열기" }));
    expect(screen.queryByRole("navigation", { name: "축소된 전체 메뉴" })).not.toBeInTheDocument();
  });
});
