import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { expenseResolutionFixture } from "@/features/finance/expense-resolution-test-fixture";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { prepareActionableDrafts, previewActionableDrafts, selectMatchingBankDrafts, supplementActionableDrafts } from "./draft-preview";

const { prepare, db, actor, rpc } = vi.hoisted(() => ({ prepare: vi.fn(), db: vi.fn(), actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/features/finance/expense-payment-review.server", () => ({
  draftAutomation: async () => ({ group_recurring: true, fill_reasons: true, suggest_vendor: true }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/finance/expense-compliance-repository", () => ({
  getExpenseComplianceSettings: async () => ({ postApprovalMaxDays: undefined, allowDirectExpense: true, directExpenseLimit: 5000000 }),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: db }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: actor, expenseDb: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("../expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare }));

const viewer = { active: true, display_name: "오학동", organization_id: "org", user_id: "author", permissions: ["ADMIN"] };
const search = { sort: "expense_date_asc" as const, month: "2025-10", query: "쿠팡", attention: "evidence" as const, project: "2025년 일반운영" };
const date = "2025-10-28";
const updatedAt = "2025-10-29T00:00:00+00:00";
const binding = { author_user_id: "author", version: 3, steps: [] };
const drafts = Array.from({ length: 53 }, (_, i) => ({
  ...expenseResolutionFixture({ id: String(i), resolutionNo: "지결-" + i, actualExpenseDate: date,
    projectName: "사무국 운영관리", creationSource: "DIRECT", approvalSkipReason: "정기·반복 지출",
    bankTransactionId: "bank-" + i, plannedPaymentDate: date, reason: "운영비", postApprovalReason: "계좌 출금 후 확인",
    expenseTiming: "REIMBURSEMENT", expenseBurdenType: "ORGANIZATION_PAID", evidenceKind: "BANK_TRANSFER",
    evidenceStatus: "ALTERNATIVE", missingEvidenceReason: "영수증 분실", evidenceFiles: [],
    singleItems: [{ id: "item", itemName: "커피", quantity: "1", unitPrice: "3000", supplyAmount: 3000, vatAmount: 0, totalAmount: 3000, memo: "" }],
    expenseKind: "BANK_POST_APPROVAL", vendorName: i === 1 ? "다른 거래처" : "쿠팡", totalPaymentAmount: 3000 }),
  updated_at: updatedAt, binding: i === 2 ? { ...binding, author_user_id: "other" } : binding,
}));
const calls: URL[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  actor.mockResolvedValue(viewer);
  rpc.mockResolvedValue({ data: [] });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "preview-test" },
    global: { fetch: async input => {
      const url = new URL(String(input));
      calls.push(url);
      const ids = url.searchParams.get("id")?.slice(4, -1).split(",");
      return Response.json(ids ? drafts.filter(row => ids.includes(row.id)).reverse() : drafts);
    } },
  }));
  prepare.mockResolvedValue({ date, prepared: 0, rows: [...drafts, { id: "unrelated" }].map(({ id }) => ({
    id, state: id === "3" ? "BUDGET_SHORTAGE" : "READY", version: 3, date, updatedAt: id === "4" ? "changed" : updatedAt,
  })) });
});

it("applies the actionable query across pages, then intersects the detail filters, ownership and verified versions", async () => {
  const result = await previewActionableDrafts({ search, filters: { vendor: "쿠팡" }, selectedIds: drafts.filter(row => row.vendorName === "쿠팡").map(row => row.id) });
  expect(actor).toHaveBeenCalledWith("MANAGE");
  const params = calls[0].searchParams;
  expect(params.get("own.author_user_id")).toBe("eq.author");
  expect(params.get("project_name")).toBeNull();
  expect(params.get("select")).toContain("projectName:resolution_data->projectName");
  expect(params.getAll("or").join()).toContain("쿠팡");
  expect(params.getAll("or").join()).toContain("evidenceAttached");
  expect(params.getAll("actual_expense_date")).toEqual(["gte.2025-10-01", "lt.2025-11-01"]);
  expect(calls.filter(url => url.searchParams.has("id"))).toHaveLength(2);
  expect(prepare).toHaveBeenCalledExactlyOnceWith({ from: date, through: date });
  expect(result.groups[0].rows.map(row => row.id)).toEqual(drafts.filter((_, i) => ![1, 2, 3, 4].includes(i)).map(row => row.id));
  expect(result.skipped.map(row => row.reason)).toEqual(["다른 작성자의 문서", "예산 조정 필요", "문서 변경 또는 연결 상태 확인 필요"]);
});

const fields = { projectName: "사무국 운영관리", approvalSkipReason: "정기·반복 지출", postApprovalReason: "계좌 출금 후 확인", missingEvidenceReason: "영수증 분실" };
it("keeps incomplete READY documents out of submission and returns only blank withdrawal drafts for group edits", async () => {
  const original = drafts.slice(0, 2);
  drafts[0] = { ...drafts[0], projectName: "", approvalSkipReason: "", postApprovalReason: "", missingEvidenceReason: undefined, evidenceStatus: "GENERAL" };
  drafts[1] = { ...drafts[1], projectName: "" };
  try {
    const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0", "1", "5"] });
    expect(result.groups[0].rows.map(row => row.id)).toEqual(["5"]);
    expect(result.groups[0].supplements).toEqual([expect.objectContaining({ id: "0", version: 3, updatedAt })]);
    expect(result.skipped).toEqual([expect.objectContaining({ id: "1", reason: expect.stringContaining("프로젝트"), editDraft: true })]);
    expect(calls.find(url => url.searchParams.has("id"))?.searchParams.get("select")).toContain("postApprovalReason:resolution_data->postApprovalReason");
    expect(JSON.stringify(result)).not.toContain(fields.missingEvidenceReason);
    drafts[0] = { ...drafts[0], ...fields, evidenceStatus: "ALTERNATIVE" };
    const next = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0"] });
    expect(next.groups[0].rows.map(row => row.id)).toEqual(["0"]);
  } finally {
    drafts.splice(0, 2, ...original);
  }
});

it("offers payroll reasons for verified withdrawals with a saved project but keeps other blockers out", async () => {
  const original = drafts.slice(5, 12);
  const budget = { id: "pay", detailId: "detail", month: "2025-10", name: "인건비>급여>직원", remaining: 4800000 };
  const account = { id: "line", amount: "3000", description: "", accountTitle: "급여", salaryRecipientName: "홍길동", budgetItem: budget.name };
  const base = { projectName: "2025년 일반운영", subject: "홍길동 급여", budgetId: budget.id, expenseDetailId: budget.detailId,
    approvalSkipReason: "", postApprovalReason: "", missingEvidenceReason: undefined, evidenceStatus: "GENERAL" as const,
    representativeAccountTitle: "급여", budgetItem: budget.name, accountAllocations: [account] };
  const adjustments = [
    {}, { postApprovalReason: "기존 사유", approvalSkipReason: "정기·반복 지출" },
    { projectName: "2025년 정기총회" }, { accountAllocations: [{ ...account, salaryRecipientName: "" }] },
    { expenseDetailId: "other" }, { subject: "" }, { relatedMeeting: "의결 건" },
  ];
  const selectedIds = original.map(d => d.id);
  prepare.mockResolvedValue({ date, rows: selectedIds.map(id => ({ id, date, version: 3, updatedAt, budget, state: "READY" })) });
  try {
    original.forEach((draft, i) => { drafts[5 + i] = { ...draft, ...base, ...adjustments[i] }; });
    const result = await previewActionableDrafts({ search: { sort: search.sort, query: "", month: "" }, filters: {}, selectedIds });
    expect(result.groups[0].rows).toEqual([]);
    expect(result.groups[0].supplements).toMatchObject([
      { id: "5", salary: { hasSkip: false, hasPost: false } }, { id: "6", salary: { hasSkip: true, hasPost: true } },
    ]);
    expect(result.skipped.map(row => row.id)).toEqual(["7", "8", "9", "10", "11"]);
    expect(rpc.mock.calls.map(call => call[0])).not.toContain("supplement_bank_drafts");
  } finally {
    drafts.splice(5, original.length, ...original);
  }
});

it("distinguishes a missing session before sending any supplement to the database", async () => {
  actor.mockRejectedValueOnce(new FinanceAccessError("AUTH_REQUIRED", "로그인 필요"));
  expect(await supplementActionableDrafts(range, [route], [], fields)).toBe("AUTH_REQUIRED");
  expect(rpc).not.toHaveBeenCalled();
  actor.mockRejectedValueOnce(new FinanceAccessError("FORBIDDEN", "권한 없음"));
  await expect(supplementActionableDrafts(range, [route], [], fields)).rejects.toThrow("권한 없음");
  expect(rpc).not.toHaveBeenCalled();
});

it("validates supplement input and author before calling the versioned draft command", async () => {
  const expected = [{ id: "0", version: 3, updatedAt, referenceDate: date }];
  await expect(supplementActionableDrafts(range, expected, [], { ...fields, postApprovalReason: " " })).rejects.toThrow("필수");
  await expect(supplementActionableDrafts(range, [...expected, ...expected], [], fields)).rejects.toThrow("대상");
  actor.mockResolvedValueOnce({ ...viewer, display_name: "다른 관리자" });
  await expect(supplementActionableDrafts(range, expected, [], fields)).rejects.toThrow("권한");
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: 1 });
  expect(await supplementActionableDrafts(range, expected, ["other"], fields)).toBe(1);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("supplement_bank_drafts", {
    p_org: "org", p_actor: "author", p_from: date, p_through: date, p_expected: expected, p_excluded: ["other"],
    p_fields: { ...fields, projectName: "2025년 일반운영" },
  });
  await expect(supplementActionableDrafts(range, expected, [], fields)).rejects.toThrow("검증");
});

it("accepts new project names within the storage limit and rejects empty or invalid names", async () => {
  const expected = [{ id: "0", version: 3, updatedAt, referenceDate: date }];
  for (const projectName of ["  ", "가".repeat(101), "가\u0000나"]) {
    await expect(supplementActionableDrafts(range, expected, [], { ...fields, projectName })).rejects.toThrow("필수");
  }
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: 1 });
  await supplementActionableDrafts(range, expected, [], { ...fields, projectName: " 2027  임시총회  " });
  expect(rpc).toHaveBeenCalledWith("supplement_bank_drafts", expect.objectContaining({
    p_fields: { ...fields, projectName: "2025년 임시총회" },
  }));
});

it("freezes only matching own bank drafts across pages using lightweight rows", async () => {
  const matches = await selectMatchingBankDrafts({ search, filters: { vendor: "쿠팡" } });
  expect(calls[0].searchParams.get("project_name")).toBeNull();
  expect(calls[0].searchParams.get("select")).toContain("projectName:resolution_data->projectName");
  expect(matches).toEqual(drafts.filter((_, i) => i !== 1 && i !== 2)
    .map(({ id, totalPaymentAmount }) => ({ id, totalPaymentAmount })));
  expect(calls.filter(url => url.searchParams.has("id"))).toHaveLength(2);
  expect(calls.every(url => !url.searchParams.get("select")?.includes("evidenceFiles"))).toBe(true);
  expect(prepare).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("rejects an empty selection before resolving candidates", async () => {
  await expect(previewActionableDrafts({ search, filters: {}, selectedIds: [] })).rejects.toThrow("선택");
  expect(db).not.toHaveBeenCalled();
});

it("never widens a selected set, even if a selected item no longer matches", async () => {
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["52"] });
  expect(result.groups[0].rows.map(row => row.id)).toEqual(["52"]);
  expect(result.scopeAmount).toBe(3000);
  await expect(previewActionableDrafts({ search, filters: {}, selectedIds: ["missing"] })).rejects.toThrow("선택한 문서");
  expect(prepare).toHaveBeenCalledTimes(1);
});

it("prepares vendor choices only for unchanged, never submitted drafts in scope", async () => {
  const choice = { detailId: "daily", accountTitle: "복리후생비", budgetId: "w", name: "식대", budgetItem: "복리후생비" };
  rpc.mockResolvedValueOnce({ data: [{ id: "1", prior: true }] }).mockResolvedValueOnce({ data: {
    year: 2025, history: [{ vendor: "쿠팡", kind: "draft", accountTitle: choice.accountTitle }], choices: [choice],
  } });
  prepare.mockResolvedValue({ date, rows: ["0","1","2","4"].map(id => ({ id, date, updatedAt, state: "BUDGET_REVIEW", version: id === "4" ? 2 : 3 })) });
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0","1","2","4"] });
  expect(result.groups[0].classification?.drafts).toEqual([expect.objectContaining({ id: "0", suggestion: choice })]);
  expect(result.skipped).toHaveLength(3);
});

it("does not assign an unknown salary recipient by merchant or amount in bulk review", async () => {
  const original = drafts[0];
  drafts[0] = { ...original, budgetId: undefined, representativeAccountTitle: "급여",
    accountAllocations: [{ id:"a", accountTitle:"급여", amount:"3000", description:"", budgetItem:"" }] };
  try {
    const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0"] });
    expect(result.groups).toHaveLength(0);
    expect(result.skipped[0]).toMatchObject({ editDraft: true, reason: expect.stringContaining("급여 지급 대상자") });
    expect(prepare).not.toHaveBeenCalled();
  } finally { drafts[0] = original; }
});

it("rejects ineligible users before reading any documents", async () => {
  actor.mockResolvedValue({ ...viewer, display_name: "다른 관리자" });
  await expect(previewActionableDrafts({ search, filters: {}, selectedIds: ["0"] })).rejects.toThrow("상신 권한");
  expect(db).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});


const route = { id: "0", version: 3, updatedAt, referenceDate: date, repairRoute: true, choice: null };
const range = { from: date, through: date };
it("separates repair candidates from prior approvals and annual budget adjustments", async () => {
  rpc.mockResolvedValue({ data: [route, { id: "1", prior: true }] });
  prepare.mockResolvedValue({ date, rows: [
    { id: "0", state: "RECORD_REVIEW", version: 3, updatedAt, date },
    { id: "1", state: "READY", version: 3, updatedAt, date },
    { id: "3", state: "BUDGET_SHORTAGE", budget: { id: "budget" }, version: 3, updatedAt, date },
  ], shortages: [{ budgetId: "budget" }, { budgetId: "unrelated" }] });
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0", "1", "3"] });
  expect(result.groups[0].repairs.map(row => row.plan)).toEqual([route]);
  expect(result.groups[0].rows).toHaveLength(0);
  expect(result.groups[0].shortages).toEqual([{ budgetId: "budget" }]);
  expect(result.skipped.map(row => row.reason)).toEqual(["기존 상신·결재 이력 확인 필요","예산 조정 필요"]);
  expect(rpc).toHaveBeenCalledWith("cleanup_bank_drafts", expect.objectContaining({ p_actor: viewer.user_id, p_org: viewer.organization_id, p_expected: null }));
});

it("prepares only a repaired draft at the exact returned version and never submits it", async () => {
  rpc.mockResolvedValue({ data: [{ id: "0", version: 4, updatedAt: "new" }] });
  prepare.mockResolvedValue({ date, rows: ["0","other"].map(id => ({ id, state: "PREPARE", version: 4, updatedAt: "new" })) });
  expect(await prepareActionableDrafts(range, [route], [], ["outside"])).toEqual({ cleaned: 1, prepared: 1 });
  expect(rpc).toHaveBeenCalledWith("cleanup_bank_drafts", expect.objectContaining({ p_expected: [route] }));
  expect(prepare).toHaveBeenLastCalledWith(range, [{ id: "0", version: 4, updatedAt: "new", referenceDate: date }], undefined, ["outside"]);
  rpc.mockResolvedValue({ data: [{ id: "0", version: 4, updatedAt: "stale" }] });
  expect(await prepareActionableDrafts(range, [route], [], [])).toEqual({ cleaned: 1, prepared: 0 });
  expect(prepare).toHaveBeenCalledTimes(3);
});

it("stops on a rejected repair without preparing further documents", async () => {
  rpc.mockResolvedValue({ error: { message: "stale" } });
  await expect(prepareActionableDrafts(range, [route], [], [])).rejects.toThrow("정리 대상");
  expect(prepare).not.toHaveBeenCalled();
});

it("returns safe messages for rejected supplements without claiming a transport error rolled back", async () => {
  const expected = [{ id: "0", version: 3, updatedAt, referenceDate: date }];
  const save = () => supplementActionableDrafts(range, expected, [], {
    ...fields, approvalSkipReason: "2026년 정기총회 의결 사업비 예산 집행",
  });
  rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "보완 대상과 필수 항목을 확인해 주세요." } })
    .mockResolvedValueOnce({ error: { code: "P0001", message: "보완 대상이 변경되었습니다. 다시 검증해 주세요." } })
    .mockResolvedValueOnce({ error: { code: "P0001", message: "private details" } })
    .mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ error: { code: "", message: "network error" } });
  expect(await save()).toMatchObject({ error: expect.stringContaining("기안 생략 사유") });
  expect(await save()).toMatchObject({ error: expect.stringContaining("보완 대상이 변경") });
  expect(await save()).toMatchObject({ error: expect.not.stringContaining("private details") });
  expect(await save()).toMatchObject({ error: expect.stringContaining("관리자") });
  await expect(save()).rejects.toThrow("다시 검증");
});


it("keeps the adjustment options for paid shortages and checks ownership and versions before submission", async () => {
  const budget = { id: "b", name: "업무추진비", month: "2025-10-01", remaining: -1000 };
  const shortage = { budgetId: "b", annualShortage: 1000 };
  prepare.mockResolvedValueOnce({ date, prepared: 0, shortages: [shortage], rows: ["0","2","4"].map(id => ({
    id, state: "PREPARE", shortageSubmissionState: "PREPARE", budget, version: 3, date, updatedAt: id === "4" ? "changed" : updatedAt,
  })) });
  const result = await previewActionableDrafts({ search, filters: {}, selectedIds: ["0","2","4"] });
  expect(result.groups[0].rows.map(row => row.id)).toEqual(["0"]);
  expect(result.groups[0].shortages).toEqual([shortage]);
  expect(result.skipped.map(row => row.id)).toEqual(["2","4"]);
});
