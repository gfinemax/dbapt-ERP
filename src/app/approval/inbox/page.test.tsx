import { act, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import Page from "./page";
import { ErpFavoritesBar } from "@/components/erp-favorites-bar";
import { loadExpenseApprovalCountAction } from "@/app/finance/navigation/actions";
vi.mock("@/features/attendance/reminder", () => ({ inboxReminder: () => <a href="/attendance">내 근태 · 최근 31일 누락 2건</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/approval/inbox" }));
vi.mock("@/app/finance/quick-menu/actions", () => ({
  loadQuickMenuPreferencesAction: async () => ({ authenticated: true, menuIds: ["approval-inbox"], revision: 1 }),
  saveQuickMenuPreferencesAction: vi.fn(),
}));
vi.mock("@/app/finance/navigation/actions", () => ({
  loadFinanceNavigationBadgesAction: async () => ({}),
  loadExpenseApprovalCountAction: vi.fn(async () => null),
}));
const mocks = vi.hoisted(() => ({ preference: vi.fn(), review: vi.fn(), budgetView: vi.fn(), candidates: vi.fn(), identity: vi.fn(), documents: vi.fn(), resolutions: vi.fn(), small: vi.fn(), workspace: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.preference }) }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/features/finance/reimbursement-auth", () => ({ requireReimbursementIdentity: mocks.identity }));
vi.mock("@/features/finance/reimbursement-login", () => ({ ReimbursementLogin: () => <p>로그인 필요</p> }));
vi.mock("@/features/approval/approval-repository", () => ({ listInboxDocuments: mocks.documents }));
vi.mock("@/features/finance/expense-resolution-repository", () => ({ listExpenseApprovalInboxCandidatesFromSupabase: mocks.candidates, loadExpenseInboxPage: mocks.resolutions }));
vi.mock("@/features/finance/expense-resolution-budget-view", () => ({ loadExpenseResolutionBudgetView: mocks.budgetView }));
vi.mock("@/features/approval/small-expense-repository", () => ({ loadSmallExpenseWorkspace: mocks.workspace }));
vi.mock("@/features/approval/small-expense-inbox", () => ({ loadSmallExpenseInbox: mocks.small }));
vi.mock("@/features/approval/small-expense-page", () => ({ SmallExpensePage: ({ mode }: { mode: string }) => <p>소액 화면 {mode}</p> }));
vi.mock("@/features/finance/expense-approval-inbox-page", () => ({
  ExpenseApprovalInboxPage: ({ initialDetailId, budgets }: { initialDetailId?: string; budgets: import("@/features/finance/expense-approval-review").InboxBudgets }) => {
    mocks.review(budgets);
    return <p>결의 상세 {initialDetailId}</p>;
  },
}));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({
  amendExpenseAccountingReviewAction: vi.fn(),
  createExpenseEvidenceDownloadUrlAction: vi.fn(),
  loadExpenseAccountingReviewOptionsAction: vi.fn(),
  transitionExpenseApprovalResultAction: vi.fn(),
  transitionExpenseApprovalBatchResultAction: vi.fn(),
  transitionExpenseDisbursementResultAction: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.identity.mockResolvedValue({ user_id: "chair", organization_id: "org", display_name: "조합장", permissions: ["APPROVE"], active: true });
  mocks.candidates.mockResolvedValue([]); mocks.documents.mockResolvedValue([]); mocks.resolutions.mockResolvedValue({ rows: [] }); mocks.small.mockResolvedValue([]);
  mocks.budgetView.mockImplementation(async (resolutions) => ({ budgetProfiles: {}, lookupStatuses: {}, resolutions }));
});
describe("통합 결재함", () => {
  it("즐겨찾기에 현재 탭과 페이지를 넘는 내 전체 대기 건수를 공유하고 처리 후 갱신한다", async () => {
    mocks.resolutions.mockResolvedValue({ rows: [], pagination: { summary: { myPendingCount: 41 } } });
    mocks.small.mockResolvedValue([{ kind: "small", key: "small:1" }]);
    const view = render(<><ErpFavoritesBar accountKey="org:chair" /></>);
    await act(async () => {
      const page = await Page({ searchParams: Promise.resolve({ type: "expense" }) });
      view.rerender(<><ErpFavoritesBar accountKey="org:chair" />{page}</>);
    });
    const link = screen.getByRole("link", { name: "즐겨찾기 결재함" });
    expect(await within(link).findByText("42")).toBeVisible();
    expect(link).toHaveAccessibleDescription("결재함 대기 42건");
    expect(mocks.resolutions).toHaveBeenCalledTimes(1);
    expect(mocks.candidates).not.toHaveBeenCalled();
    expect(mocks.small).toHaveBeenCalledTimes(1);
    mocks.small.mockResolvedValue([]);
    view.rerender(<><ErpFavoritesBar accountKey="org:chair" />{await Page({ searchParams: Promise.resolve({}) })}</>);
    await waitFor(() => expect(link).not.toHaveAccessibleDescription());
    expect(within(link).queryByText("42")).not.toBeInTheDocument();
    expect(loadExpenseApprovalCountAction).not.toHaveBeenCalled();
  });
  it("전체 탭의 대기 건수는 같은 계정의 즐겨찾기에만 표시한다", async () => {
    mocks.small.mockResolvedValue([{ key: "small:1", kind: "small", title: "문구", label: "소액지출 확인", amount: 1000, href: "/approval/inbox?type=small" }]);
    const page = await Page({ searchParams: Promise.resolve({}) });
    const view = render(<><ErpFavoritesBar accountKey="org:chair" />{page}</>);
    const link = screen.getByRole("link", { name: "즐겨찾기 결재함" });
    expect(await within(link).findByText("1")).toBeVisible();
    expect(screen.getByRole("link", { name: /내 근태/ })).toHaveAttribute("href", "/attendance");
    view.rerender(<><ErpFavoritesBar accountKey="other:chair" />{page}</>);
    expect(screen.getByRole("link", { name: "즐겨찾기 결재함" })).not.toHaveAccessibleDescription();
  });
  it("다른 유형 조회가 실패해도 지난달 소액 확인 원본으로 이동한다", async () => {
    mocks.documents.mockRejectedValue(new Error("기안 연결 실패"));
    mocks.small.mockResolvedValue([{ key: "small:1", kind: "small", title: "지난달 문구", label: "소액지출 확인", amount: 1000, href: "/approval/inbox?type=small&month=2026-08#small-1" }]);
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent("기안 연결 실패");
    expect(screen.getByRole("link", { name: /지난달 문구/ })).toHaveAttribute("href", "/approval/inbox?type=small&month=2026-08#small-1");
  });
  it("소액 담당자에게 일반 문서 권한을 확대하지 않는다", async () => {
    mocks.identity.mockResolvedValue({ user_id: "chair", organization_id: "org", display_name: "조합장", permissions: [], active: true });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.documents).not.toHaveBeenCalled(); expect(mocks.resolutions).not.toHaveBeenCalled();
    expect(mocks.small).toHaveBeenCalled();
  });
  it("저장된 거래월과 보기 방식을 복원하고 명시한 문서 유형을 우선한다", async () => {
    mocks.preference.mockReturnValueOnce({ value: "expense|&view=monthly&period=2026-01&sort=actualExpenseDate.asc" });
    await Page({ searchParams: Promise.resolve({}) });
    expect(mocks.resolutions).toHaveBeenCalledWith(expect.objectContaining({ user_id: "chair" }),
      expect.objectContaining({ filter: "내 결재대기", view: "monthly", period: "2026-01", sort: "actualExpenseDate.asc" }));
    mocks.preference.mockReturnValueOnce({ value: "expense|&view=monthly" });
    await Page({ searchParams: Promise.resolve({ type: "general" }) });
    expect(mocks.resolutions).toHaveBeenCalledTimes(1);
  });
  it("지출 상세 원본 ID를 전달한다", async () => {
    render(await Page({ searchParams: Promise.resolve({ type: "expense", id: "original-1" }) }));
    expect(screen.getByText("결의 상세 original-1")).toBeInTheDocument();
  });
  it("전체 확인대기는 승인대기 후보만 경량 조회한다", async () => {
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.candidates).toHaveBeenCalledWith(expect.objectContaining({ user_id: "chair" }));
    expect(mocks.resolutions).not.toHaveBeenCalled();
    expect(mocks.budgetView).not.toHaveBeenCalled();
  });
  it("공식 예산 대기 중에도 목록을 전달하고 조회 실패를 구분한다", async () => {
    let fail!: (reason: Error) => void;
    mocks.budgetView.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    render(await Page({ searchParams: Promise.resolve({ type: "expense" }) }));
    const budgets = mocks.review.mock.calls.at(-1)?.[0];
    fail(new Error("offline"));
    await expect(budgets).resolves.toMatchObject({ snapshots: {}, error: expect.stringContaining("공식 예산") });
  });
  it("지출 결재함에도 공식 예산으로 보정한 결의서를 전달한다", async () => {
    const raw = { id: "original-1", approvalLine: [], approvalStatus: "작성중", budgetSnapshot: { budgetPeriod: "2026-01", monthlyBudgetAmount: 0 } };
    const enriched = { ...raw, budgetSnapshot: { ...raw.budgetSnapshot, monthlyBudgetAmount: 650000 } };
    mocks.resolutions.mockResolvedValue({ rows: [raw] });
    mocks.budgetView.mockResolvedValue({ budgetProfiles: {}, lookupStatuses: { "original-1": "LINKED" }, resolutions: [enriched] });
    render(await Page({ searchParams: Promise.resolve({ type: "expense", id: "original-1" }) }));
    expect(mocks.budgetView).toHaveBeenCalledWith([raw], "org");
    await expect(mocks.review.mock.calls.at(-1)?.[0]).resolves.toMatchObject({ snapshots: { "original-1": enriched.budgetSnapshot } });
  });
  it("소액 확인 화면은 지정 월의 같은 원본을 review 모드로 연다", async () => {
    mocks.workspace.mockResolvedValue({ rows: [] });
    render(await Page({ searchParams: Promise.resolve({ type: "small", month: "2026-08" }) }));
    expect(mocks.workspace).toHaveBeenCalledWith(expect.objectContaining({ user_id: "chair" }), "2026-08");
    expect(screen.getByText("소액 화면 review")).toBeInTheDocument();
  });
});
