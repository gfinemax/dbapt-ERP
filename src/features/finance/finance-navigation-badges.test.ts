import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ small: vi.fn(), general: vi.fn(), identity: vi.fn(), readiness: vi.fn(), rpc: vi.fn(), candidates: vi.fn() }));
vi.mock("@/features/approval/approval-repository", () => ({ listInboxDocuments: mocks.general }));
vi.mock("@/features/approval/small-expense-inbox", () => ({ loadSmallExpenseInbox: mocks.small }));
vi.mock("./finance-readiness", () => ({ loadFinanceReadiness: mocks.readiness }));
vi.mock("./reimbursement-auth", () => ({ requireReimbursementIdentity: mocks.identity }));
vi.mock("./reimbursement-repository", () => ({ reimbursementDb: () => ({ schema: () => ({ rpc: mocks.rpc }) }) }));
vi.mock("./expense-resolution-repository", () => ({ listExpenseApprovalInboxCandidatesFromSupabase: mocks.candidates }));
import { loadInboxSummary, loadExpenseApprovalCount, loadFinanceNavigationBadges } from "./finance-navigation-badges";

import type { ReimbursementMember } from "./reimbursement-domain";

const approver: ReimbursementMember = { display_name: "결재자", organization_id: "org", user_id: "actor", permissions: ["APPROVE"], active: true };

describe("finance navigation badges", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.general.mockResolvedValue([]);
    mocks.small.mockResolvedValue([]);
    mocks.identity.mockResolvedValue({ organization_id: "org", user_id: "actor", permissions: ["ADMIN"] });
  });

  it("loads every shell badge through one aggregate database call", async () => {
    mocks.rpc.mockResolvedValue({ data: { advance_settlement_open: 5, budget_review_pending: 8, card_link_pending: 2, collection_pending: 9, current_budget_count: 2, evidence_pending: 3, missing_role_count: 1, operating_contract_count: 0, operating_period_open: 6, personal_payment_pending: 4, refund_pending: 10, resolution_required: 1, route_unclassified: 7, verified_contract_count: 1 }, error: null });
    await expect(loadFinanceNavigationBadges()).resolves.toEqual({ "전체 지출": 8, "지출 등록·신청": 7, "법인카드 내역 연결": 2, "선지급 사용정산": 5, "운영비 사용정산": 6, "조합 지급대기": 4, "증빙자료 관리": 3, "분담금 수납관리": 9, "환급관리": 10, "운영 준비 점검": 2, "기존 자료 정리": 21 });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("finance_navigation_badges", { p_actor: "actor", p_org: "org" });
    expect(mocks.readiness).not.toHaveBeenCalled();
  });

  it("uses the legacy reader only while a rolling migration is unavailable", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function in the schema cache" } });
    mocks.readiness.mockResolvedValue({ fiscalYear: 2026, configuration: { missingRoles: ["마감"], verifiedTrustContracts: 1, operatingFundContracts: 0, currentYearBudgets: 2 }, queues: { cardLinkPending: 2, evidencePending: 3, resolutionRequired: 1, personalPaymentPending: 4, advanceSettlementOpen: 5, operatingPeriodOpen: 6, routeUnclassified: 7, budgetReviewPending: 8, collectionPending: 9, refundPending: 10 } });
    await expect(loadFinanceNavigationBadges()).resolves.toEqual({ "전체 지출": 8, "지출 등록·신청": 7, "법인카드 내역 연결": 2, "선지급 사용정산": 5, "운영비 사용정산": 6, "조합 지급대기": 4, "증빙자료 관리": 3, "분담금 수납관리": 9, "환급관리": 10, "운영 준비 점검": 2, "기존 자료 정리": 21 });
    expect(mocks.readiness).toHaveBeenCalledTimes(1);
  });

  it("counts only the viewer's current actionable expense approvals", async () => {
    mocks.identity.mockResolvedValue(approver);
    const review = { approvalStatus: "승인대기", approvalLine: [{ status: "결재대기" }, { status: "대기" }] };
    const ownTurn = { ...review, authorization: { steps: [{ order: 1, approver_user_id: "actor" }] } };
    mocks.candidates.mockResolvedValue([
      ownTurn,
      { ...review, authorization: { steps: [{ order: 1, approver_user_id: "someone-else" }, { order: 2, approver_user_id: "actor" }] } },
      { ...ownTurn, approvalStatus: "승인완료" },
      { ...review, authorization: null },
    ]);
    await expect(loadExpenseApprovalCount()).resolves.toEqual({ accountKey: "org:actor", count: 1 });
    expect(mocks.candidates).toHaveBeenCalledWith(approver);
  });

  it("counts pending tasks from all three sources", async () => {
    mocks.identity.mockResolvedValue(approver);
    mocks.general.mockResolvedValue([{ approvalStatus: "SUBMITTED", approvalSteps: [{ status: "PENDING", order: 1 }], authorization: { steps: [{ user_id: "actor", order: 1 }] } }]);
    mocks.small.mockResolvedValue([{ kind: "small" }]);
    mocks.candidates.mockResolvedValue([]);
    await expect(loadExpenseApprovalCount()).resolves.toEqual({ accountKey: "org:actor", count: 2 });
  });

  it("keeps unavailable totals distinct from zero when one source fails", async () => {
    mocks.identity.mockResolvedValue(approver);
    mocks.candidates.mockResolvedValue([]);
    mocks.small.mockRejectedValue(new Error("offline"));
    await expect(loadInboxSummary(approver)).resolves.toMatchObject({ all: null, expense: 0, small: null });
    await expect(loadExpenseApprovalCount()).resolves.toBeNull();
  });

  it("skips the count lookup for accounts without access to the expense inbox", async () => {
    mocks.identity.mockResolvedValue({ ...approver, permissions: ["EXPENSE_EDIT"] });
    await expect(loadExpenseApprovalCount()).resolves.toEqual({ accountKey: "org:actor", count: 0 });
    expect(mocks.candidates).not.toHaveBeenCalled();
  });
});
