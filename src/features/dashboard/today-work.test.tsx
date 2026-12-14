import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import type { PaymentWorkspace } from "@/features/finance/fund-payment-repository";
import type { DashboardDocument } from "@/features/approval/approval-dashboard";
import type { InboxTask } from "@/features/approval/unified-inbox-model";
import { todayWork, type ResolutionRow } from "./today-work";
import { TodayWorkTable } from "./dashboard-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const viewer: ReimbursementMember = { organization_id: "org", user_id: "me", permissions: ["ADMIN"], display_name: "담당자", active: true };
const payment = { transactions: [], eligibility: [] } as unknown as PaymentWorkspace;
const doc: DashboardDocument = {
  id: "1", documentNo: "A", title: "품의", amount: 1000, approvalStatus: "APPROVED",
  approvalSteps: [], drafterLabel: "작성자", executionStatus: "EXECUTION_READY", meetingStatus: "NOT_REQUIRED",
  paymentDueDate: "2026-12-14",
};
const resolution: ResolutionRow = {
  id: "2", resolution_no: "E", subject: "결의", total_payment_amount: 1000, approval_document_id: "1",
  approval_status: "승인완료", payment_status: "지급대기", voucher_no: null, voucher_status: null, expense_kind: "GENERAL",
};
function task(key: string, kind: InboxTask["kind"]): InboxTask {
  return { key, kind, title: key, href: "/" + key, label: key, amount: 1000 };
}

it("uses inbox links and orders overdue tasks by Seoul date without treating expense dates as deadlines", () => {
  const rows = todayWork(viewer, [doc], [
    { ...task("small:3", "small"), date: "2020-01-01" }, task("expense:2", "expense"), task("general:1", "general"),
  ], payment, [], "2026-12-15");
  expect(rows.map(row => row.action)).toEqual(["결재하기", "확인하기", "승인하기"]);
  expect(rows.map(row => row.priority)).toEqual(["긴급", "일반", "일반"]);
  expect(rows[1].href).toBe("/small:3");
});

it("moves from drafting to payment to voucher creation and removes completed tasks", () => {
  expect(todayWork(viewer, [doc], [], payment, [])[0].action).toBe("결의서 작성");
  const linked = { ...doc, expenseResolutionId: "2" };
  const tasks = (r: ResolutionRow) => todayWork(viewer, [linked], [], payment, [r]);
  expect(tasks(resolution).map(row => row.action)).toEqual(["지급 처리"]);
  const paid = { ...resolution, payment_status: "지급완료" };
  expect(tasks(paid).map(row => row.action)).toEqual(["전표 생성"]);
  expect(tasks({ ...paid, voucher_no: "V1" })).toEqual([]);
  expect(tasks({ ...resolution, expense_kind: "BANK_POST_APPROVAL" })).toEqual([]);
  expect(todayWork({ ...viewer, permissions: ["APPROVE"] }, [linked], [], payment, [resolution])).toEqual([]);
});

it("routes workflow transactions by eligibility and never offers duplicate standalone payment", () => {
  const tx = { id: "tx", source_kind: "RESOLUTION", source_id: "2", source_snapshot: {}, title: "거래", route: "UNKNOWN", amount: 1000, amounts: { paid: 0 } };
  const workspace = { transactions: [tx], eligibility: [] } as unknown as PaymentWorkspace;
  const run = () => todayWork(viewer, [doc], [], workspace, [resolution]);
  expect(run().map(row => row.href)).toEqual(["/finance/trust?transaction=tx#route-tx"]);
  tx.route = "OPERATING";
  expect(run()).toEqual([]);
  workspace.eligibility.push({ transaction_id: "tx", available: 1000, reason: "" });
  expect(run().map(row => row.href)).toEqual(["/finance/payments?tab=READY&q=E"]);
});

it("only offers resubmission to the bound author and keeps meeting actions distinct", () => {
  const rejected = { ...doc, approvalStatus: "REJECTED" as const };
  expect(todayWork(viewer, [rejected], [], null, [])).toEqual([]);
  expect(todayWork(viewer, [{ ...rejected, canResubmit: true }], [], null, [])[0].action).toBe("수정·재상신");
  expect(todayWork(viewer, [{ ...doc, meetingStatus: "REQUIRED" }], [], null, [])[0].action).toBe("안건 연결");
});

it("expands five tasks at a time and can reset before or after the last batch", () => {
  const inbox = Array.from({ length: 12 }, (_, i) => task("small:" + i, "small"));
  render(<TodayWorkTable work={{ rows: todayWork(viewer, [], inbox, null, []), unavailable: ["기안"] }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("기안");
  expect(screen.getByText("조회된 12건")).toBeVisible();
  const visible = () => screen.getAllByRole("link", { name: "확인하기" }).length;
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  expect(visible()).toBe(5);
  click("더보기 (5/12)");
  expect(visible()).toBe(10);
  click("처음 5건만 보기");
  expect(visible()).toBe(5);
  click("더보기 (5/12)");
  click("더보기 (10/12)");
  expect(visible()).toBe(12);
  expect(screen.queryByRole("button", { name: /더보기/ })).toBeNull();
  click("처음 5건만 보기");
  expect(visible()).toBe(5);
});

it.each([3, 25])("collapses the list while keeping the total and toggle available (%i tasks)", count => {
  const inbox = Array.from({ length: count }, (_, i) => task("small:" + i, "small"));
  render(<TodayWorkTable work={{ rows: todayWork(viewer, [], inbox, null, []), unavailable: [] }} />);
  if (count > 5) fireEvent.click(screen.getByRole("button", { name: /더보기/ }));
  fireEvent.click(screen.getByRole("button", { name: "목록 접기", expanded: true }));
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByText("총 " + count + "건")).toBeVisible();
  expect(screen.getByRole("button", { name: "목록 펼치기" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "목록 펼치기", expanded: false }));
  expect(screen.getAllByRole("link", { name: "확인하기" })).toHaveLength(Math.min(count, 5));
});

it("filters overdue work without counting the same task twice in the total", () => {
  const rows = todayWork(viewer,[doc],[],payment,[],"2026-12-15");
  render(<TodayWorkTable work={{rows, unavailable:[]}} today="2026-12-15"/>);
  for (const name of ["내 결재 0","집행 1","확인 필요 1","기한 초과 1"]) {
    fireEvent.click(screen.getByRole("button",{name}));
    expect(screen.queryAllByRole("link",{name:"결의서 작성"})).toHaveLength(name.endsWith("0")?0:1);
    expect(screen.getByText("총 1건")).toBeVisible();
  }
});
