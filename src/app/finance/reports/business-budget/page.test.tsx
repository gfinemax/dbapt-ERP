import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { financeWorkspaceMenus } from "@/features/finance/finance-navigation";
import BusinessBudgetPage from "./page";

const summary = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/expense-authorization", () => ({ expenseDb: () => ({ schema: () => ({ rpc: summary }) }) }));
const identity = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/reimbursement-auth", () => ({ requireReimbursementIdentity: identity }));
vi.mock("@/features/finance/finance-access-panel", () => ({ FinanceAccessPanel: () => <p>권한 확인</p> }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({ children }: { children: React.ReactNode }) => children }));

const member = { organization_id: "9641e5ba-4640-4db1-bf18-23aa7acadf83", active: true, permissions: ["ADMIN"] };

it("shows the April resolution and its four amounts separately from operating budget limits", async () => {
  identity.mockResolvedValueOnce(member);
  summary.mockResolvedValueOnce({ data: { ceiling: 1_000_000_000, approved: 1000, pending: 2000, external: 100_000_000 } });
  render(await BusinessBudgetPage());
  expect(financeWorkspaceMenus.find(menu => menu.label === "보고서·공시")?.items).toContainEqual({
    label: "사업비 예산", href: "/finance/reports/business-budget",
  });
  expect(screen.getByRole("heading", { name: "2026년 사업비 예산" })).toBeVisible();
  expect(screen.getByText("2026년 4월 18일").parentElement).toHaveTextContent(/정기총회\s*가결/);
  expect(screen.getByText("131,000,000,000원")).toBeVisible();
  const table = within(screen.getByRole("table", { name: "2026년 사업비 예산표" }));
  const rows = table.getAllByRole("row").slice(1);
  expect(rows.map(row => within(row).getAllByRole("cell")[0].textContent)).toEqual(["0", "1,200", "100", "10", "1,310"]);
  expect(screen.getByText("899,997,000원")).toBeVisible();
  expect(table.getByText("외부 자금")).toBeVisible();
  expect(screen.getByText(/95% 이상/)).toBeVisible();
  expect(screen.getByRole("link", { name: "운영비 예산 보기" })).toHaveAttribute("href", "/finance/reports?section=budget");
  expect(screen.queryByRole("table", { name: "운영비 예산표" })).toBeNull();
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
