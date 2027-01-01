import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import Page from "./page";

const { actor, rpc } = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: actor, expenseDb: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../reimbursements/actions", () => ({ reimbursementLogout: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

it("shows the overage, paginates raw debits and only offers verified deposit candidates to accounting", async () => {
  const doc = { writer: "author", reviewer: "chair", status: "반려", day: "2026-05-01", id: "r", number: "R-1", amount: 500, returned: 100,
    events: [{ revision: 4, stage: "일부 환수", target: 500, name: "accounting", note: "일부 입금", at: "2026-05-05" }] };
  actor.mockResolvedValue({ organization_id: "org", user_id: "accounting", permissions: ["ADMIN"] });
  rpc.mockResolvedValue({ data: { docs: [doc],
    budgets: [{ year: 2026, name: "통신비", allocation: 500, committed: 800, used: 200, paid: 600 }],
    unlinked: Array.from({ length: 26 }, (_, i) => ({ id: String(i), kind: "BANK", title: "거래-" + i, amount: 500, month: "2026-05-01" })),
    deposits: [400, 401].map(amount => ({ id: String(amount), amount, title: "입금" + amount, day: "2026-05-06" })),
  } });
  render(await Page({ searchParams: Promise.resolve({ section: "sources", page: "2" }) }));
  expect(rpc).toHaveBeenCalledWith("expense_review_report", { p_org: "org" });
  expect(screen.getByText(/300원 초과/)).toBeInTheDocument();
  expect(screen.getByText(/거래-25/)).toBeVisible();
  expect(screen.queryByText(/거래-24/)).toBeNull();
  expect(screen.getByText(/입금400/)).toBeInTheDocument();
  expect(screen.queryByText(/입금401/)).toBeNull();
  expect(screen.getByText(/환수 잔액 400원/)).toBeInTheDocument();
});
