import { describe, expect, it, vi } from "vitest";
import { createExpenseApprovalPolicy } from "@/features/approval/approval-effective-policy";
import { getAutomaticExpenseAccountLinks } from "./expense-account-auto-link";
import { autoLinkExpenseAccounts } from "./expense-account-auto-link.server";
import { buildExpenseApprovalRoute } from "./expense-approval-routing";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import type { ReimbursementMember } from "./reimbursement-domain";

const repository = vi.hoisted(() => ({ lookup: vi.fn(), commit: vi.fn() }));
vi.mock("./expense-authorization", () => ({ expenseDb: () => {
  const query = { schema: () => query, from: () => query, select: () => query, eq: () => query, in: repository.lookup };
  return query;
} }));
vi.mock("./expense-resolution-repository", () => ({ commitExpenseCommand: repository.commit }));

const member = (name: string, permissions: ReimbursementMember["permissions"]): ReimbursementMember => ({
  user_id: `${name}-account`, organization_id: "org", display_name: name, active: true, permissions,
});
const author = member("오학동", ["ADMIN"]);
const reviewer = member("장현제", ["APPROVE"]);
const chair = member("안동연", ["APPROVE"]);
const accounts = [author, reviewer, chair];

function bankDraft() {
  const policy = createExpenseApprovalPolicy("CURRENT");
  const route = buildExpenseApprovalRoute("SECRETARY_CHAIR", policy.referenceDate);
  return expenseResolutionFixture({
    author: author.display_name, expenseKind: "BANK_POST_APPROVAL", approvalRoute: "SECRETARY_CHAIR", approvalPolicy: policy,
    approvalLine: route.approvalLine, approvalParticipants: route.participants,
    authorization: { author_user_id: author.user_id, steps: [], version: 4 },
  });
}

describe("automatic account linking for bank-backed expense drafts", () => {
  it("uses the logged-in author and saved version in the audited account-link command", async () => {
    const draft = bankDraft();
    const authorization = { author_user_id: author.user_id, steps: getAutomaticExpenseAccountLinks(draft, author, accounts)!.steps, version: 5 };
    repository.lookup.mockResolvedValueOnce({ data: accounts, error: null });
    repository.commit.mockResolvedValueOnce(authorization);

    await expect(autoLinkExpenseAccounts(draft, author)).resolves.toEqual(authorization);
    expect(repository.commit).toHaveBeenCalledWith("BIND", draft.id, draft, expect.objectContaining({
      author_user_id: author.user_id,
      expected_binding_version: 4,
      steps: [{ order: 1, approver_user_id: reviewer.user_id }, { order: 2, approver_user_id: chair.user_id }],
    }), expect.any(String), { actor: author, includeAuthorization: false });
  });

  it("finds the two eligible accounts and preserves a matching partial binding", () => {
    const draft = bankDraft();
    const found = getAutomaticExpenseAccountLinks(draft, author, accounts);
    expect(found?.steps.map(({ approver_user_id }) => approver_user_id)).toEqual([reviewer.user_id, chair.user_id]);
    expect(found?.complete).toBe(false);
    draft.authorization!.steps = [found!.steps[0]];
    expect(getAutomaticExpenseAccountLinks(draft, author, accounts)).toEqual(found);
    draft.authorization!.steps = found!.steps;
    expect(getAutomaticExpenseAccountLinks(draft, author, accounts)?.complete).toBe(true);
  });

  it("stops for an ambiguous, inactive or payment-only approver account", () => {
    const draft = bankDraft();
    expect(getAutomaticExpenseAccountLinks(draft, author, [...accounts, { ...reviewer, user_id: "duplicate" }])).toBeNull();
    expect(getAutomaticExpenseAccountLinks(draft, author, [author, { ...reviewer, active: false }, chair])).toBeNull();
    expect(getAutomaticExpenseAccountLinks(draft, author, [author, { ...reviewer, permissions: ["PAY"] }, chair])).toBeNull();
  });

  it("stops for a conflicting binding, a different author, or a completed document", () => {
    const draft = bankDraft();
    draft.authorization!.steps = [{ order: 1, approver_user_id: chair.user_id, legacy_step: { order: 1, approver: "장현제", role: "회계검토" } }];
    expect(getAutomaticExpenseAccountLinks(draft, author, accounts)).toBeNull();
    expect(getAutomaticExpenseAccountLinks(bankDraft(), { ...chair, permissions: ["ADMIN"] }, accounts)).toBeNull();
    expect(getAutomaticExpenseAccountLinks({ ...bankDraft(), approvalStatus: "승인완료" }, author, accounts)).toBeNull();
  });
});
