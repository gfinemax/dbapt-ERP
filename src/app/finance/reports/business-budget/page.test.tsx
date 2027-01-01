import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { financeWorkspaceMenus } from "@/features/finance/finance-navigation";
import BusinessBudgetPage from "./page";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
beforeEach(() => { window.history.replaceState(null, "", "/finance/reports/business-budget"); });
const summary = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/expense-authorization", () => ({ expenseDb: () => ({ schema: () => ({ rpc: summary }) }) }));
const identity = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/reimbursement-auth", () => ({ requireReimbursementIdentity: identity }));
vi.mock("@/features/finance/finance-access-panel", () => ({ FinanceAccessPanel: () => <p>권한 확인</p> }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({ children }: { children: React.ReactNode }) => children }));

const member = { organization_id: "9641e5ba-4640-4db1-bf18-23aa7acadf83", active: true, permissions: ["ADMIN"] };

const report = {
  asOf: "2027-01-01T00:00:00Z", documents: [], history: [],
  summary: { ceiling: 1_000_000_000, approved: 1000, pending: 2000, external: 100_000_000, revision: 1,
    projectApproved: 0, projectPending: 0, reviewCount: 0 },
};

it("allows reading the approved budget but hides inconsistent amounts when the detailed read fails", async () => {
  identity.mockResolvedValue(member);
  summary.mockResolvedValue({ data: { ...report, summary: { ...report.summary, projectPending: 2000 } } });
  const view = render(await BusinessBudgetPage());
  expect(screen.getByRole("alert")).toHaveTextContent("집행현황을 확인할 수 없습니다");
  expect(screen.queryByText("899,997,000원")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "예산 원본" }));
  view.rerender(await BusinessBudgetPage());
  expect(screen.getByText("131,000,000,000원")).toBeVisible();
});

it("shows the April resolution and its four amounts separately from operating budget limits", async () => {
  identity.mockResolvedValue(member);
  summary.mockResolvedValue({ data: report });
  const view = render(await BusinessBudgetPage());
  expect(financeWorkspaceMenus.find(menu => menu.label === "보고서·공시")?.items).toContainEqual({
    label: "사업비 예산", href: "/finance/reports/business-budget",
  });
  expect(screen.getByRole("heading", { name: "2026년 사업비 예산" })).toBeVisible();
  expect(screen.getByText("899,997,000원")).toBeVisible();
  expect(screen.getByRole("button", { name: "집행현황" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByText("131,000,000,000원")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "예산 원본" }));
  view.rerender(await BusinessBudgetPage());
  expect(screen.getByText("2026년 4월 18일").parentElement).toHaveTextContent(/정기총회\s*가결/);
  expect(screen.getByText("131,000,000,000원")).toBeVisible();
  const table = within(screen.getByRole("table", { name: "2026년 사업비 예산표" }));
  const rows = table.getAllByRole("row").slice(1);
  expect(rows.map(row => within(row).getAllByRole("cell")[0].textContent)).toEqual(["0", "1,200", "100", "10", "1,310"]);
  expect(table.getByText("외부 자금")).toBeVisible();
  expect(screen.getByText(/95% 이상/)).toBeVisible();
  expect(screen.getByRole("link", { name: "운영비 예산 보기" })).toHaveAttribute("href", "/finance/reports?section=budget");
  expect(screen.queryByRole("table", { name: "운영비 예산표" })).toBeNull();
});

it("separates paid reservations from approvals and filters missing evidence for a report reader", async () => {
  identity.mockResolvedValue({ ...member, permissions: ["CLOSE"] });
  const entry = { project: "2026 임시총회", account: "인쇄비", source: "INCIDENTAL", state: "PENDING",
    paid: true, approval: "작성중", evidence: false, amount: 2000, gross: 2000, returned: 0 };
  summary.mockResolvedValue({ data: { ...report, summary: { ...report.summary, projectPending: 2000, revision: 0, external: null },
    documents: [entry, { ...entry, account: "우편비", state: "DRAFT", paid: false, evidence: true }] } });
  const view = render(await BusinessBudgetPage());
  expect(screen.getByText("산정 전")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /2026년 임시총회/ }));
  expect(screen.getByText(/실출금 2,000원/)).toBeVisible();
  expect(screen.queryByText("목표예산 설정")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /증빙 미첨부 1건/ }));
  view.rerender(await BusinessBudgetPage());
  expect(screen.getByLabelText("결재·출금·증빙 필터")).toHaveValue("missing");
  expect(screen.getByText("상세 권한 필요")).toBeVisible();
  expect(screen.queryByText("우편비")).toBeNull();
});

it("withholds the association's report outside the authorized organization", async () => {
  identity.mockResolvedValueOnce({ ...member, organization_id: "other" })
    .mockResolvedValueOnce({ ...member, permissions: [] })
    .mockRejectedValueOnce(new FinanceAccessError("AUTH_REQUIRED", "로그인 필요"));
  for (let index = 0; index < 3; index++) {
    const view = render(await BusinessBudgetPage());
    expect(screen.getByText("권한 확인")).toBeVisible();
    expect(screen.queryByText("1,310억 원")).toBeNull();
    view.unmount();
  }
});
