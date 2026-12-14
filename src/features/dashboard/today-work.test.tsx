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

it("shows a partial result warning and expands beyond eight items", () => {
  const inbox = Array.from({ length: 10 }, (_, i) => task("small:" + i, "small"));
  render(<TodayWorkTable work={{ rows: todayWork(viewer, [], inbox, null, []), unavailable: ["기안"] }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("기안");
  expect(screen.getByText("조회된 10건")).toBeVisible();
  expect(screen.queryByText("small:9")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "더보기 (8/10)" }));
  expect(screen.getByText("small:9")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "접기" }));
  expect(screen.queryByText("small:9")).toBeNull();
});
