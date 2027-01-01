import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { canPrepareBankDraftSubmissions } from "./bank-draft-submission";
import { prepareExpenseApprovalDraft } from "./expense-approval-period";
import { hasExpenseApprovalRouteDrift } from "./expense-approval-routing";
import { canApproveExpense } from "./expense-access-model";
import { approvalOutcome } from "./expense-voucher-outcome";
import { ExpenseVoucherQueue } from "./expense-voucher-queue";
import type { VoucherQueueRow } from "@/app/finance/expense-resolutions/voucher-preview";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/finance/expense-resolutions/voucher-preview", () => ({
  previewExpenseVouchers: vi.fn(), retryExpenseVoucher: vi.fn(),
}));

const config = { revision: 2, primaryName: "오학동", alternateName: "장현제", chairName: "안동연" };
it.each(["SECRETARY_CHAIR", "DIRECTOR_FULL"] as const)("uses the account settings for %s even when delegated approval is requested", route => {
  const author = route === "SECRETARY_CHAIR" ? "오학동" : "장현제";
  const reviewer = route === "SECRETARY_CHAIR" ? "장현제" : "오학동";
  const day = "2027-01-01";
  const saved = prepareExpenseApprovalDraft(expenseResolutionFixture({
    author, expenseKind: "BANK_POST_APPROVAL", approvalRoute: "DIRECTOR_DELEGATED",
  }), null, true, day, { ...config, route });
  expect(saved.approvalLine.map(step => step.approver)).toEqual([reviewer,"안동연"]);
  expect(saved.approvalParticipants?.find(p => p.action === "작성")?.name).toBe(author);
  expect(hasExpenseApprovalRouteDrift(saved, day)).toBe(false);
  expect(hasExpenseApprovalRouteDrift({ ...saved, approvalLine: saved.approvalLine.slice(1) }, day)).toBe(true);
});

it("honors revoked and reassigned accounts and blocks a writer assigned to their own step", () => {
  const actor = { active: true, display_name:"오학동", permissions:["ADMIN" as const], organization_id:"org", user_id:"a" };
  expect(canPrepareBankDraftSubmissions({ ...actor, expense_writer_route: null })).toBe(false);
  expect(canPrepareBankDraftSubmissions({ ...actor, display_name:"새 담당자", expense_writer_route:
    { ...config, primaryName:"새 담당자", route:"SECRETARY_CHAIR" } })).toBe(true);
  const step = { order:1, approver:"오학동", role:"검토" };
  expect(canApproveExpense(expenseResolutionFixture({ approvalStatus:"승인대기", approvalLine:[{ ...step, status:"결재대기" }],
    authorization:{ author_user_id:"a", version:1, steps:[{ order:1, approver_user_id:"a", legacy_step:step }] } }), actor)).toBe(false);
});

it("reports outcomes separately on mixed approvals", () => {
  const approved = expenseResolutionFixture({ approvalStatus:"승인완료", paymentStatus:"지급완료", voucherStatus:"전표확정" });
  const summary = approvalOutcome([approved, { ...approved, voucherStatus:"전표초안" },
    { ...approved, paymentStatus:"지급대기", voucherStatus:undefined }, { ...approved, approvalStatus:"승인대기" }]);
  expect(summary).toContain("전표 자동확정 완료 1건");
  expect(summary).toContain("회계 확인 필요 1건");
  expect(summary).toContain("지급 완료 후 전표 검증 1건");
});

it("separates accounting exceptions, eligible drafts, confirmed and corrected records without posting on refresh", () => {
  const row: VoucherQueueRow = { id:"1", resolutionNo:"지결-1", subject:"식비", date:"2026-01-03",
    totalPaymentAmount:5000, expenseKind:"BANK_POST_APPROVAL", resolutionType:"SINGLE", voucherNo:"전표-1",
    updatedAt:"t", automatic:false, revision:0, memoChanges:0, voucherStatus:"전표초안", reason:"증빙 미첨부" };
  render(<ExpenseVoucherQueue actor="회계" rows={[row,{ ...row,id:"2",subject:"통신비",reason:"확인완료" },
    { ...row,id:"3",subject:"복지비",voucherStatus:"전표확정", reason:null,automatic:true,memoChanges:1 }]} />);
  expect(screen.getByText("식비")).toBeVisible();
  expect(screen.queryByText("확정 검토")).toBeNull();
  fireEvent.click(screen.getByText("다시 검증"));
  expect(refresh).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("확정 가능 1"));
  expect(screen.getByText("통신비")).toBeVisible();
  expect(screen.getByText("이 페이지 1건 확정 검토")).toBeEnabled();
  fireEvent.click(screen.getByText("수정 이력 1"));
  expect(screen.getByRole("link",{name:"적요·이력"})).toHaveAttribute("href","/finance/expense-vouchers/memo?id=3");
});
