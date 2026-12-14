import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "./page";

const auth = vi.hoisted(() => ({ identity: vi.fn(), logout: vi.fn() }));

vi.mock("@/features/finance/reimbursement-auth", () => ({ reimbursementIdentity: auth.identity }));
vi.mock("@/app/finance/reimbursements/actions", () => ({ reimbursementLogout: auth.logout }));
vi.mock("@/features/approval/approval-settings-repository", () => ({
  getApprovalSettings: async () => ({
    organizationId: "org",
    meetingThresholdAmount: 100_000_000,
    smallExpenseLimit: 50_000,
  }),
  listApprovalBudgets: async () => [],
  listApprovalLineRules: async () => [],
  listBudgetGovernance: async () => ({ adjustments: [], items: [], plans: [] }),
  listMeetingRules: async () => [],
}));
vi.mock("./actions");

describe("결재 설정 로그인 표시", () => {
  beforeEach(() => auth.identity.mockReset());

  it("기존 로그인 계정과 공통 로그아웃을 표시한다", async () => {
    auth.identity.mockResolvedValue({ display_name: "오학동" });

    expect((await Page()).props.children.props).toMatchObject({
      userLabel: "오학동",
      logoutAction: auth.logout,
    });
  });

  it("세션이 없을 때 공통 로그인 안내를 사용한다", async () => {
    auth.identity.mockResolvedValue(null);

    expect((await Page()).props.children.props).toMatchObject({
      userLabel: undefined,
      logoutAction: undefined,
    });
  });
});
