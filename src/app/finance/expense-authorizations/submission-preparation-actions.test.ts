import { beforeEach, expect, it, vi } from "vitest";
import { createBankDraftBudgetAdjustmentAction, prepareBankDraftSubmissionsAction } from "./submission-preparation-actions";
import { businessBudgetOrganization } from "@/features/finance/incidental-funding";

const { rpc, actor } = vi.hoisted(() => ({ rpc: vi.fn(), actor: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: actor, expenseDb: () => ({ schema: () => ({ rpc }) }),
}));
vi.mock("@/features/finance/expense-subject-index", () => ({ loadExpenseReviewTitles: async () => new Map() }));

const member = { organization_id: businessBudgetOrganization, user_id: "writer", permissions: ["ADMIN"] };
const range = { from: "2026-07-01", through: "2026-12-20" };
const document = { id: "d", number: "지결-1", version: 4, updatedAt: "v4", amount: 3000 };
const shortage = { budgetId: "b", month: "2026-07-01", annualShortage: 1000, amount: 1000, additional: 3000 };
const funding = { external: 5000, documents: [document] };
const input = { ...shortage, sourceId: "INCIDENTAL", incidental: funding, reason: "지급", authority: "근거" };
const result = () => {
  const row = { ...document, state: "BUDGET_SHORTAGE", budget: { id: "b" }, reviewDetail: { amount: 3000 } };
  return { data: { shortages: [shortage], rows: [row, { ...row, id: "skip", state: "BUDGET_EXCLUDED" },
    { ...row, id: "other", budget: { id: "other" } }] } };
};

beforeEach(() => {
  rpc.mockReset();
  actor.mockReset().mockResolvedValue(member);
});

it("keeps the reviewed paid documents and exclusions bound to the selected budget", async () => {
  const summary = { ceiling: 1_000_000_000, approved: 40, pending: 30, external: null };
  rpc.mockResolvedValueOnce(result()).mockResolvedValueOnce({ data: summary }).mockResolvedValueOnce({ data: { adjustment_no: "예변-1" } });
  const preview = await prepareBankDraftSubmissionsAction(range, undefined, undefined, ["skip"]);
  expect(preview.shortages?.[0].incidental).toEqual({ ...summary, documents: [document] });
  expect(await createBankDraftBudgetAdjustmentAction(range, input, ["skip"])).toEqual({ adjustmentNo: "예변-1" });
  expect(actor).toHaveBeenLastCalledWith("ADMIN");
  expect(rpc).toHaveBeenLastCalledWith("create_bank_incidental_adjustment", {
    p_org: member.organization_id, p_actor: member.user_id, p_from: range.from, p_through: range.through,
    p_month: shortage.month, p_budget: "b", p_reason: "지급", p_authority: "근거", p_amount: 1000,
    p_documents: [document], p_external: 5000, p_excluded: ["skip"],
  });
});

it("withholds funding for other organizations and years, or when the source balance cannot be read", async () => {
  actor.mockResolvedValueOnce({ ...member, organization_id: "other" });
  rpc.mockResolvedValueOnce(result()).mockResolvedValueOnce(result()).mockResolvedValueOnce(result())
    .mockResolvedValueOnce({ error: { code: "PGRST202" } });
  expect((await prepareBankDraftSubmissionsAction(range)).shortages?.[0].incidental).toBeUndefined();
  expect((await prepareBankDraftSubmissionsAction({ ...range, from: "2025-12-31" })).shortages?.[0].incidental).toBeUndefined();
  expect((await prepareBankDraftSubmissionsAction(range)).shortages?.[0].incidental).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(4);
});

it("never substitutes a generic supplement if the funding request is invalid or stale", async () => {
  expect(await createBankDraftBudgetAdjustmentAction(range, { ...input, incidental: undefined })).toHaveProperty("error");
  expect(await createBankDraftBudgetAdjustmentAction(range, { ...input, incidental: { ...funding, external: -1 } })).toHaveProperty("error");
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "부족액 변경" } });
  expect(await createBankDraftBudgetAdjustmentAction(range, input)).toEqual({ error: "부족액 변경" });
  expect(rpc).toHaveBeenCalledTimes(1);
});


it("uses only server-verified paid shortage states during preparation and single-record rechecks", async () => {
  const row = { ...document, state: "BUDGET_SHORTAGE", budget: { id: "b", remaining: -1000 } };
  rpc.mockResolvedValueOnce({ data: { rows: [
    { ...row, shortageSubmissionState: "PREPARE" }, { ...row, id: "unverified" },
    { ...row, id: "closed", state: "MONTH_REVIEW", shortageSubmissionState: "READY" },
  ] } }).mockResolvedValueOnce({ data: { rows: [{ ...row, shortageSubmissionState: "READY" }] } });
  expect((await prepareBankDraftSubmissionsAction(range)).rows.map(r => r.state)).toEqual(["PREPARE","BUDGET_SHORTAGE","MONTH_REVIEW"]);
  const ready = await prepareBankDraftSubmissionsAction(range, undefined, document.id);
  expect(ready.rows[0]).toMatchObject({ state: "READY", shortageSubmissionState: "READY", budget: { remaining: -1000 } });
});
