import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ pathname: "/", identity: vi.fn(), load: vi.fn(), save: vi.fn(), badges: vi.fn(), approvals: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("@/features/finance/reimbursement-auth", () => ({ reimbursementIdentity: mocks.identity }));
vi.mock("@/app/finance/quick-menu/actions", () => ({ loadQuickMenuPreferencesAction: mocks.load, saveQuickMenuPreferencesAction: mocks.save }));
vi.mock("@/app/finance/navigation/actions", () => ({ loadFinanceNavigationBadgesAction: mocks.badges, loadExpenseApprovalCountAction: mocks.approvals }));
import { DashboardApprovalCount } from "@/components/dashboard-approval-count";
import RootLayout from "./layout";
import { ErpShell } from "@/components/erp-shell";
import { notifyExpenseApprovalChanged } from "@/features/finance/expense-approval-notifications";
async function pageBody(label: React.ReactNode = "페이지 본문") {
  const layout = await RootLayout({ children: <p>{label}</p> });
  // Resolve the async server component before mounting the client tree in jsdom.
  const [boundary, body] = layout.props.children.props.children;
  return <>{await boundary.props.children.type()}{body}</>;
}
async function loaded() {
  await waitFor(() => expect(screen.queryByText("설정을 불러오는 중입니다.")).not.toBeInTheDocument());
}
describe("global favorites layout", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.pathname = "/";
    mocks.identity.mockReset().mockResolvedValue({ organization_id: "org", user_id: "actor" });
    mocks.load.mockReset().mockResolvedValue({ authenticated: true, menuIds: null, revision: 0 });
    mocks.save.mockReset();
    mocks.badges.mockReset().mockResolvedValue({});
    mocks.approvals.mockReset().mockResolvedValue(null);
  });
  it.each(["/", "/finance/expense-resolutions", "/finance", "/approval/new", "/members", "/basic-info", "/hr-payroll"])("shows one favorites bar on %s without requiring an ERP shell", async (path) => {
    mocks.pathname = path;
    const view = render(await pageBody());
    await loaded();
    expect(screen.getAllByRole("navigation", { name: "즐겨찾기 바로가기" })).toHaveLength(1);
    expect(screen.getByText("즐겨찾기", { exact: true })).toBeVisible();
    expect(screen.getByRole("link", { name: "즐겨찾기 지출결의서" })).toHaveAttribute("href", "/finance/expense-resolutions?scope=actionable");
    expect(view.container.querySelector("[data-erp-global-favorites]")).toHaveClass("sticky", "top-0", "print:hidden");
    expect(screen.getByText("페이지 본문")).toBeInTheDocument();
  });
  it("keeps the account favorite order when navigating between unrelated pages", async () => {
    mocks.load.mockResolvedValue({ authenticated: true, menuIds: ["vouchers", "resolution-list"], revision: 4 });
    mocks.pathname = "/finance";
    const view = render(await pageBody("전표"));
    await loaded();
    mocks.pathname = "/members";
    view.rerender(await pageBody("조합원"));
    await loaded();
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["전표", "지출결의서"]);
    expect(mocks.load).toHaveBeenCalledTimes(2);
  });
  it("refreshes preferences when the logged-in account changes on the same page", async () => {
    mocks.load.mockResolvedValueOnce({ authenticated: true, menuIds: ["vouchers"], revision: 2 });
    const view = render(await pageBody());
    await loaded();
    mocks.identity.mockResolvedValue({ organization_id: "org", user_id: "other" });
    mocks.load.mockResolvedValueOnce({ authenticated: true, menuIds: ["budget"], revision: 1 });
    view.rerender(await pageBody());
    await loaded();
    expect(screen.getByRole("link", { name: "즐겨찾기 예산" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "즐겨찾기 전표" })).not.toBeInTheDocument();
  });
  it("remains visible with a collapsed sidebar and avoids rendering twice", async () => {
    render(await pageBody(<ErpShell activeLabel="회계·자금">본문</ErpShell>));
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "사이드바 닫기" }));
    expect(screen.getAllByRole("navigation", { name: "즐겨찾기 바로가기" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "즐겨찾기 편집" })).toBeVisible();
  });
  it("uses the dashboard total without a second inbox request", async () => {
    render(await pageBody(<DashboardApprovalCount accountKey="org:actor" count={23} />));
    const inboxLink = screen.getByRole("link", { name: "즐겨찾기 결재함" });
    await waitFor(() => expect(inboxLink).toHaveAccessibleDescription("결재함 대기 23건"));
    expect(mocks.approvals).not.toHaveBeenCalled();
  });
  it("shows the current approval count on the inbox shortcut and refreshes it after a decision", async () => {
    mocks.pathname = "/finance";
    mocks.approvals.mockResolvedValueOnce({ accountKey: "org:actor", count: 49 }).mockResolvedValueOnce({ accountKey: "org:actor", count: 0 });
    render(await pageBody());
    const inboxLink = screen.getByRole("link", { name: "즐겨찾기 결재함" });
    expect(inboxLink).toHaveAttribute("href", "/approval/inbox");
    await waitFor(() => expect(inboxLink).toHaveAccessibleDescription("결재함 대기 49건"));
    notifyExpenseApprovalChanged();
    await waitFor(() => expect(inboxLink).not.toHaveAccessibleDescription());
    expect(mocks.approvals).toHaveBeenCalledTimes(2);
  });
  it("refreshes unclassified expenses before the badge cache expires", async () => {
    mocks.badges.mockResolvedValueOnce({ "지출 등록·신청": 2 }).mockResolvedValueOnce({ "지출 등록·신청": 1 });
    render(await pageBody());
    const link = screen.getByRole("link", { name: "즐겨찾기 지출 등록·신청" });
    await waitFor(() => expect(link).toHaveAccessibleDescription("지출 등록·신청 대기 2건"));
    notifyExpenseApprovalChanged();
    await waitFor(() => expect(link).toHaveAccessibleDescription("지출 등록·신청 대기 1건"));
  });
  it("does not show counts returned for a different account", async () => {
    mocks.pathname = "/finance";
    mocks.approvals.mockResolvedValueOnce({ accountKey: "org:actor", count: 49 }).mockResolvedValueOnce({ accountKey: "org:other", count: 4 });
    render(await pageBody());
    const inboxLink = screen.getByRole("link", { name: "즐겨찾기 결재함" });
    await waitFor(() => expect(inboxLink).toHaveAccessibleDescription("결재함 대기 49건"));
    notifyExpenseApprovalChanged();
    await waitFor(() => expect(inboxLink).not.toHaveAccessibleDescription());
  });
  it("keeps default links available on login screens and on authentication lookup failure", async () => {
    mocks.identity.mockRejectedValueOnce(new Error("offline"));
    render(await pageBody("로그인"));
    expect(mocks.load).not.toHaveBeenCalled();
    await loaded();
    expect(screen.getByRole("link", { name: "즐겨찾기 전표" })).toBeVisible();
    expect(mocks.badges).not.toHaveBeenCalled();
    expect(mocks.approvals).not.toHaveBeenCalled();
  });
});
