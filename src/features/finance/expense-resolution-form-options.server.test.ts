vi.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  approvalDocuments: vi.fn(),
  bankTransactions: vi.fn(),
  pending: vi.fn(),
  cardTransactions: vi.fn(),
  expenseDetails: vi.fn(),
  settings: vi.fn(),
  actor: vi.fn(),
  expenseDb: vi.fn(),
  nextResolutionNo: vi.fn(),
}));

vi.mock("@/features/basic-info/account-subject-repository", () => ({ listAccountSubjectsFromSupabase: mocks.accounts }));
vi.mock("@/features/approval/approval-repository", () => ({ listApprovedApprovalDocumentCandidates: mocks.approvalDocuments }));
vi.mock("./expense-authorization", () => ({ requireExpenseActor: mocks.actor, expenseDb: mocks.expenseDb }));
vi.mock("./expense-pending-withdrawals", () => ({ readPendingWithdrawals: mocks.pending }));
vi.mock("./expense-compliance-repository", () => ({
  getExpenseComplianceSettings: mocks.settings,
  listUnresolvedWithdrawalTransactions: mocks.bankTransactions,
}));
vi.mock("./corporate-card-transaction-repository", () => ({ listUnresolvedCorporateCardTransactions: mocks.cardTransactions }));
vi.mock("./operating-budget-repository", () => ({ listOperatingExpenseDetails: mocks.expenseDetails }));
vi.mock("./expense-resolution-repository", () => ({ getNextExpenseResolutionNoFromSupabase: mocks.nextResolutionNo }));

import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { loadExpenseResolutionFormOptions } from "./expense-resolution-form-options.server";

describe("expense resolution form options", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accounts.mockResolvedValue([]);
    mocks.expenseDb.mockReturnValue({ schema: () => ({
      from: () => ({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), data: [], error: null }),
    }) });
    mocks.actor.mockResolvedValue({ organization_id: "org-one" });
    mocks.approvalDocuments.mockResolvedValue([{ id: "approval-one" }]);
    mocks.bankTransactions.mockResolvedValue([{ id: "bank-one" }]);
    mocks.cardTransactions.mockResolvedValue([{ id: "card-one" }]);
    mocks.expenseDetails.mockResolvedValue([{ id: "detail-one" }]);
    mocks.settings.mockResolvedValue(null);
    mocks.nextResolutionNo.mockResolvedValue("지결-2026-0042");
  });

  it("checks the requested withdrawal even outside the recent options and removes stale entries", async () => {
    mocks.pending.mockResolvedValueOnce({ rows: [{ id: "older" }] });
    expect((await loadExpenseResolutionFormOptions("older")).bankTransactions).toEqual([{ id: "older" }, { id: "bank-one" }]);
    expect(mocks.pending).toHaveBeenCalledWith("org-one", true, "older");
    mocks.pending.mockResolvedValueOnce({ rows: [] });
    expect((await loadExpenseResolutionFormOptions("bank-one")).bankTransactions).toEqual([]);
  });

  it("limits the edit query to linked withdrawals and skips the next document number", async () => {
    await loadExpenseResolutionFormOptions(undefined, Promise.resolve(["older"]));
    expect(mocks.bankTransactions).toHaveBeenCalledExactlyOnceWith("org-one", 1, ["older"]);
    expect(mocks.nextResolutionNo).not.toHaveBeenCalled();
  });

  it("loads batch classification references and approved vendor history within the authenticated organization", async () => {
    const subject = {id:"rent",name:"임대료",isActive:true,isPrimary:true,subjectType:"지출",normalBalance:"차변"};
    mocks.accounts.mockResolvedValue([subject, {...subject,id:"inactive",isActive:false}]);
    const select = vi.fn().mockReturnThis();
    const eq = vi.fn().mockReturnThis();
    mocks.expenseDb.mockReturnValue({ schema: () => ({
      from: () => ({
        data: [{account_subject_id:"rent",budget_id:"budget"}, {account_subject_id:"inactive",budget_id:"old"}],
        select, eq, is: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        limit: async () => ({ data: [{ vendor: "문구점", detail_id: "detail-one", account_title: "사무용품비", project: "사무국 운영관리" }] }),
      }),
    }) });
    const options = await loadExpenseResolutionFormOptions(undefined, "bulk");
    expect(options.accountBudgetLinks).toEqual([{accountTitle:"임대료",budgetId:"budget"}]);
    expect(eq).toHaveBeenCalledWith("status","ACTIVE");
    expect(options.expenseDetails).toEqual([{ id: "detail-one" }]);
    expect(options.recentWithdrawalClassifications).toEqual([{ vendor: "문구점", detailId: "detail-one", accountTitle: "사무용품비", projectName: "사무국 운영관리" }]);
    expect(eq).toHaveBeenCalledWith("organization_id", "org-one");
    expect(eq).toHaveBeenCalledWith("approval_status", "승인완료");
    expect(mocks.settings).toHaveBeenCalledWith("org-one");
    for (const query of [mocks.approvalDocuments, mocks.bankTransactions, mocks.cardTransactions, mocks.nextResolutionNo]) {
      expect(query).not.toHaveBeenCalled();
    }
    expect((await loadExpenseResolutionFormOptions()).recentWithdrawalClassifications).toEqual(options.recentWithdrawalClassifications);
  });

  it("loads all creation-only data in one authenticated request", async () => {
    await expect(loadExpenseResolutionFormOptions()).resolves.toEqual({
      approvalDocuments: [{ id: "approval-one" }],
      bankTransactions: [{ id: "bank-one" }],
      cardTransactions: [{ id: "card-one" }],
      directExpenseSettings: defaultExpenseComplianceSettings,
      expenseDetails: [{ id: "detail-one" }], accountBudgetLinks: [], primaryAccounts: [],
      nextResolutionNo: "지결-2026-0042", recentWithdrawalClassifications: [],
    });
    expect(mocks.approvalDocuments).toHaveBeenCalledWith("org-one", 50);
    expect(mocks.bankTransactions).toHaveBeenCalledWith("org-one", 500);
    expect(mocks.cardTransactions).toHaveBeenCalledWith("org-one", 50);
    expect(mocks.expenseDetails).toHaveBeenCalledWith("org-one", null);
    expect(mocks.settings).toHaveBeenCalledWith("org-one");
    expect(mocks.nextResolutionNo).toHaveBeenCalledWith(expect.objectContaining({ organization_id: "org-one" }));
  });
});
