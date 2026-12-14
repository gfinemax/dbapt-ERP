import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { UnclassifiedExpenses } from "./unclassified-expenses";
import type { ReimbursementMember } from "./reimbursement-domain";

const db = vi.hoisted(() => ({
  schema: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(), range: vi.fn(),
}));
vi.mock("./reimbursement-repository", () => ({ reimbursementDb: () => db }));
const member: ReimbursementMember = {
  active: true, organization_id: "org", user_id: "user", display_name: "담당자", permissions: ["PAY"],
};

it("uses the badge's organization and route filters, and links to the original transaction", async () => {
  db.range.mockResolvedValue({ count: 21, data: [{ id: "a", title: "거래", amount: 1000, source_kind: "QUICK", source_id: "tx" }] });
  render(await UnclassifiedExpenses({ member, page: 2 }));
  expect(db.from).toHaveBeenCalledWith("workflow_transactions");
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(db.eq).toHaveBeenCalledWith("route", "UNKNOWN");
  expect(db.range).toHaveBeenCalledWith(20, 39);
  expect(screen.getByText("처리 경로 미분류 21건")).toBeVisible();
  expect(screen.getByRole("link", { name: /거래/ })).toHaveAttribute("href", "/finance/expenses?source_kind=QUICK&source_id=tx");
});

it("does not load organization transactions for personal accounts", async () => {
  db.from.mockClear();
  expect(await UnclassifiedExpenses({ member: { ...member, permissions: [] }, page: 1 })).toBeNull();
  expect(db.from).not.toHaveBeenCalled();
});
