import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ access: vi.fn(), actor: vi.fn(), accountSubjects: vi.fn(), commit: vi.fn(), commitBatch: vi.fn(), transition: vi.fn(), settings: vi.fn(), budgets: vi.fn(), bankSources: vi.fn(), prepare: vi.fn(), expenseDetails: vi.fn(), saveDraft: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseRecord: mocks.access, requireExpenseFact: mocks.access, requireExpenseActor: mocks.actor }));
vi.mock("@/features/basic-info/account-subject-repository", () => ({ listAccountSubjectsFromSupabase: mocks.accountSubjects }));
vi.mock("@/features/finance/expense-resolution-repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/finance/expense-resolution-repository")>(),
  commitExpenseCommand: mocks.commit,
  commitExpenseApprovalBatch: mocks.commitBatch,
  upsertExpenseResolutionInSupabase: mocks.saveDraft,
}));
vi.mock("@/features/finance/expense-approval-workflow", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/finance/expense-approval-workflow")>(),
  transitionExpenseApproval: mocks.transition,
}));
vi.mock("@/features/finance/expense-compliance-repository", () => ({ getExpenseComplianceSettings: mocks.settings }));
vi.mock("@/features/finance/expense-resolution-domain", () => ({ validateSavedExpenseResolution: vi.fn(() => ({ errors: [] })) }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: vi.fn(() => ({
  schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ is: () => ({ in: mocks.bankSources }) }) }) }) }),
})) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/features/finance/expense-evidence-ocr.server", () => ({ extractExpenseEvidenceFile: vi.fn() }));
vi.mock("@/features/finance/expense-evidence-openai.server", () => ({ extractExpenseEvidenceWithOpenAI: vi.fn() }));
vi.mock("@/features/finance/expense-evidence-compression.server", () => ({ compressExpenseEvidenceFile: vi.fn() }));
vi.mock("@/features/finance/budget-profile-repository", () => ({ listExpenseBudgetProfiles: mocks.budgets }));
vi.mock("@/features/finance/operating-budget-repository", () => ({ listOperatingExpenseDetails: mocks.expenseDetails }));
vi.mock("@/features/finance/vendor-context.server", () => ({ loadVendorContext: async () => undefined }));
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: mocks.prepare }));
import { createExpenseApprovalPolicy, seoulToday } from "@/features/approval/approval-effective-policy";
import { buildExpenseApprovalRoute } from "@/features/finance/expense-approval-routing";
import { expenseResolutionFixture, legacyPendingSecretaryExpenseFixture } from "@/features/finance/expense-resolution-test-fixture";
import { budgetProfilePeriodKey } from "@/features/finance/budget-profile-lookup";
import { loadExpenseAccountSubjectsAction, requestPreparedBankDraftApprovalsAction, transitionExpenseApprovalAction, transitionExpenseApprovalBatchAction, transitionExpenseApprovalResultAction, saveExpenseFactConfirmationAction, deleteExpenseFactConfirmationAction } from "./actions";
const request = { resolutionId: "r", actorLabel: "위조된 관리자", command: "APPROVE" as const, expectedStatus: "승인대기" as const, expectedCurrentApprover: "이전 이름 담당자", expectedAuthorizationVersion: 2 };
function fixture() { return { actor: { user_id: "actual-user", display_name: "실제 사용자", organization_id: "org", permissions: ["APPROVE"] },
  resolution: { id: "r", author: "작성자", approvalStatus: "승인대기", currentApprover: "이전 이름 담당자", history: [], approvalLine: [{ approver: "이전 이름", role: "담당자", status: "결재대기" }, { approver: "최종", role: "조합장", status: "대기" }] },
  binding: { author_user_id: "author", version: 2, steps: [{ order: 1, approver_user_id: "actual-user", legacy_step: { approver: "이전 이름", order: 1, role: "담당자" } }, { order: 2, approver_user_id: "final", legacy_step: { approver: "최종", order: 2, role: "조합장" } }] } }; }
beforeEach(() => { vi.clearAllMocks(); mocks.budgets.mockResolvedValue({}); mocks.expenseDetails.mockResolvedValue([]); mocks.settings.mockResolvedValue(null); mocks.access.mockResolvedValue(fixture()); mocks.transition.mockReturnValue({ ...fixture().resolution, history: [{ actorName: "old" }] }); mocks.commit.mockResolvedValue({ id: "r" }); });
it("reads registered accounts only after checking the viewer's organization", async () => {
  mocks.actor.mockRejectedValueOnce(new Error("지출결의 업무 권한이 없습니다."));
  await expect(loadExpenseAccountSubjectsAction()).rejects.toThrow("지출결의 업무 권한");
  expect(mocks.accountSubjects).not.toHaveBeenCalled();

  const subject = { aliases: [], code: "EXPENSE", description: "", id: "account", isActive: false, name: "기존 지출", subjectType: "지출" };
  mocks.actor.mockResolvedValueOnce(fixture().actor);
  mocks.accountSubjects.mockResolvedValueOnce([{ ...subject, sortOrder: 1 }]);
  await expect(loadExpenseAccountSubjectsAction()).resolves.toEqual([subject]);
  expect(mocks.actor).toHaveBeenCalledWith("READ");
  expect(mocks.accountSubjects).toHaveBeenCalledWith("org");
});

it("ignores a forged actor label and records the verified identity", async () => {
  await transitionExpenseApprovalAction(request);
  expect(mocks.transition).toHaveBeenCalledWith(expect.objectContaining({ actorLabel: "이전 이름 담당자" }));
  expect(mocks.commit).toHaveBeenCalledWith("APPROVAL", "r", expect.any(Object), expect.objectContaining({ expected_binding_version: 2, after: expect.objectContaining({ history: [{ actorName: "실제 사용자", actorTitle: "" }] }) }), expect.any(String));
});
it("passes organization compliance settings into the approval workflow", async () => {
  const settings = { postApprovalMaxDays: undefined };
  mocks.settings.mockResolvedValue(settings);
  await transitionExpenseApprovalAction(request);
  expect(mocks.transition).toHaveBeenCalledWith(expect.objectContaining({ settings }));
});
it.each([
  { subject: "광고 용역비 사후결의", reason: "광고 용역비 지급", savedDecision: "REQUIRED", error: "승인된 기안을 연결해야 합니다. 계약 관련 지출입니다." },
  { subject: "축하화환 사후결의", reason: "토지용역사 관계자 결혼식 화환 전달", savedDecision: "REQUIRED", error: "저장된 기안 적용 기준이 변경됐습니다. 수정 화면에서 초안을 다시 저장한 뒤 승인요청해주세요." },
  { subject: "축하화환 사후결의", reason: "토지용역사 관계자 결혼식 화환 전달", savedDecision: "ALLOWED", error: undefined },
] as const)("checks approval for $subject with saved decision $savedDecision", async ({ subject, reason, savedDecision, error }) => {
  const access = fixture();
  const resolution = expenseResolutionFixture({
    id: "r",
    resolutionType: "BATCH",
    creationSource: "DIRECT",
    expenseKind: "BANK_POST_APPROVAL",
    subject,
    reason,
    directExpenseDecision: savedDecision,
    budgetItem: "업무추진비",
    approvalSkipReason: "승인 예산 내 일상 지출",
    actualExpenseDate: "2026-10-31",
    bankTransactionId: "bank-1",
    totalPaymentAmount: 130_000,
    approvalLine: access.resolution.approvalLine.map((step, index) => ({ ...step, order: index + 1, status: "대기" })),
  });
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  mocks.bankSources.mockResolvedValue({ data: [{
    id: "bank-1", raw_payload: { transaction_date: "2026-10-31" },
    withdrawal_amount: 130_000, deposit_amount: 0, transaction_kind: "출금",
  }] });

  const result = await transitionExpenseApprovalResultAction({
    ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined,
  });
  if (error) {
    expect(result).toEqual({ ok: false, error });
    expect(mocks.transition).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  } else {
    expect(result.ok).toBe(true);
    expect(mocks.commit).toHaveBeenCalledWith("APPROVAL", "r", resolution, expect.objectContaining({ command: "REQUEST" }), expect.any(String));
  }
});

it("logs unexpected approval errors and returns a safe message", async () => {
  const error = new Error("저장소 연결 세부정보");
  mocks.commit.mockRejectedValueOnce(error);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(transitionExpenseApprovalResultAction(request)).resolves.toEqual({
      ok: false, error: "결재 상태를 변경하지 못했습니다. 새로고침 후 다시 시도해주세요.",
    });
    expect(log).toHaveBeenCalledWith("[expense-approval] Server action failed", error);
  } finally {
    log.mockRestore();
  }
});
it("rejects a same-named actor whose UUID is not assigned", async () => {
  const access = fixture(); access.actor.user_id = "different-user"; access.actor.display_name = "이전 이름 담당자"; mocks.access.mockResolvedValue(access);
  await expect(transitionExpenseApprovalAction(request)).rejects.toThrow("현재 순서"); expect(mocks.commit).not.toHaveBeenCalled();
});

it("blocks submitting a bank post-approval when the author UUID is also bound as an approver", async () => {
  const access = fixture();
  const resolution = { ...access.resolution, approvalStatus: "작성중", currentApprover: undefined, expenseKind: "BANK_POST_APPROVAL" };
  const actor = { ...access.actor, user_id: access.binding.author_user_id };
  const steps = access.binding.steps.map((step, index) => index === 0 ? { ...step, approver_user_id: actor.user_id } : step);
  mocks.access.mockResolvedValue({ ...access, actor, resolution, binding: { ...access.binding, steps } });
  await expect(transitionExpenseApprovalAction({
    ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined,
  })).rejects.toThrow("작성자 계정은 실제 결재 단계에 연결할 수 없습니다");
  expect(mocks.commit).not.toHaveBeenCalled();
});
it("rejects missing bindings and stale client versions before transitioning", async () => {
  await expect(transitionExpenseApprovalAction({ ...request, expectedAuthorizationVersion: 1 })).rejects.toThrow("다시 조회");
  mocks.access.mockResolvedValue({ ...fixture(), binding: null });
  await expect(transitionExpenseApprovalAction(request)).rejects.toThrow("계정 연결"); expect(mocks.transition).not.toHaveBeenCalled();
});
it("prepares an atomic batch with the verified approver and a separate business reference date", async () => {
  mocks.transition.mockImplementation(({ reason, resolution }) => ({ ...resolution, history: [{ actorName: "legacy", comment: reason }] }));
  mocks.commitBatch.mockImplementation(async (commands) => commands.map((command: { expected: unknown }) => command.expected));
  await transitionExpenseApprovalBatchAction({
    idempotencyKey: "batch-key",
    items: [{ expectedAuthorizationVersion: 2, expectedCurrentApprover: "이전 이름 담당자", expectedStatus: "승인대기", resolutionId: "r" }],
    reason: "2026년 1월 조합통장 출금분 일괄 사후승인(현금카드 포함)",
    referenceDate: "2026-02-01",
  });
  expect(mocks.transition).toHaveBeenCalledWith(expect.objectContaining({
    actorLabel: "이전 이름 담당자",
    command: "APPROVE",
    reason: expect.stringContaining("업무 기준일 2026-02-01"),
  }));
  expect(mocks.commitBatch).toHaveBeenCalledWith([
    expect.objectContaining({ id: "r", payload: expect.objectContaining({ expected_binding_version: 2, reason: expect.stringContaining("실제 승인시각 별도 기록") }) }),
  ], "batch-key");
});
it("requires rebinding when the saved approval route no longer matches the account binding", async () => {
  const access = fixture();
  access.binding.steps[0].legacy_step.approver = "과거 결재자";
  mocks.access.mockResolvedValue(access);
  await expect(transitionExpenseApprovalAction(request)).rejects.toThrow("계정 연결");
  expect(mocks.transition).not.toHaveBeenCalled();
});

it("requests only the selected, unchanged bank drafts that are ready and bound to the writer", async () => {
  const referenceDate = seoulToday();
  const range = { from: "2026-01-01", through: "2026-10-31" };
  const item = { id: "ready", version: 2, referenceDate, updatedAt: "2026-11-29T00:00:00+00:00" };
  const second = { ...item, id: "second-ready" };
  const actor = { ...fixture().actor, active: true, user_id: "author", display_name: "오학동", permissions: ["ADMIN"] };
  const route = buildExpenseApprovalRoute("SECRETARY_CHAIR", referenceDate);
  const resolution = expenseResolutionFixture({
    id: item.id, author: "오학동", approvalRoute: "SECRETARY_CHAIR", approvalPolicy: createExpenseApprovalPolicy(),
    approvalLine: route.approvalLine, approvalParticipants: route.participants, expenseKind: "BANK_POST_APPROVAL",
    resolutionType: "BATCH", bankTransactionId: "bank-1", actualExpenseDate: "2026-10-26", totalPaymentAmount: 50_000,
    creationSource: "DIRECT", directExpenseDecision: "ALLOWED",
    directExpenseReasons: ["총회 승인 운영비에 포함된 선출금 건"], approvalSkipReason: "BUDGET_APPROVED",
  });
  const binding = { author_user_id: actor.user_id, version: 2, steps: route.approvalLine.map((step, index) => ({
    order: step.order, approver_user_id: `reviewer-${index}`, legacy_step: step,
  })) };
  const access = { actor, resolution, binding, updatedAt: item.updatedAt };
  mocks.actor.mockResolvedValue(actor);
  mocks.prepare.mockResolvedValue({ date: referenceDate, rows: [
    { ...item, state: "READY" },
    { ...second, state: "READY" },
    { ...item, id: "edited", state: "READY" },
    { ...item, id: "other-writer", state: "READY" },
    { ...item, id: "missing-budget", state: "BUDGET_REVIEW" },
  ] });
  mocks.access.mockResolvedValueOnce(access)
    .mockResolvedValueOnce({ ...access, resolution: { ...resolution, id: second.id } })
    .mockResolvedValueOnce({ ...access, updatedAt: "2026-11-29T00:00:00.001+00:00" })
    .mockResolvedValueOnce({ ...access, binding: { ...binding, author_user_id: "someone-else" } });
  mocks.bankSources.mockResolvedValue({ data: [{
    id: "bank-1", raw_payload: { transaction_date: "2026-10-26" },
    withdrawal_amount: 50_000, deposit_amount: 0, transaction_kind: "출금",
  }] });
  mocks.transition.mockImplementation(({ resolution: saved }) => ({ ...saved, approvalStatus: "승인대기", history: [{ actorName: "legacy" }] }));
  mocks.commit.mockResolvedValue(resolution);
  const outcomes = await requestPreparedBankDraftApprovalsAction(range, [
    item, second, { ...item, id: "edited" }, { ...item, id: "other-writer" }, { ...item, id: "missing-budget" },
  ]);

  expect(outcomes).toMatchObject([
    { id: "ready", submitted: true }, { id: "second-ready", submitted: true }, { id: "edited", submitted: false },
    { id: "other-writer", submitted: false }, { id: "missing-budget", submitted: false },
  ]);
  expect(mocks.actor).toHaveBeenCalledWith("MANAGE");
  expect(mocks.access).toHaveBeenCalledTimes(4);
  expect(mocks.settings).toHaveBeenCalledExactlyOnceWith("org");
  expect(mocks.budgets.mock.calls).toEqual([["org", ["2026-07"]], ["org", ["2026-07"]]]);
  expect(mocks.transition).toHaveBeenCalledTimes(2);
  expect(mocks.transition).toHaveBeenCalledWith(expect.objectContaining({ command: "REQUEST", actorLabel: "오학동" }));
  expect(mocks.commit).toHaveBeenCalledTimes(2);
  expect(mocks.commit).toHaveBeenNthCalledWith(1, "APPROVAL", item.id, resolution, expect.objectContaining({
    command: "REQUEST", expected_binding_version: 2,
    after: expect.objectContaining({
      approvalStatus: "승인대기", directExpenseReasons: ["총회 승인 운영비에 포함된 선출금 건"],
      history: [expect.objectContaining({ actorName: "오학동" })],
    }),
  }), expect.any(String), { actor, includeAuthorization: false });
});

it("requires saving the new submission-date route before a legacy secretary draft can be requested", async () => {
  const oldRoute = buildExpenseApprovalRoute("SECRETARY_CHAIR", "2026-06-30");
  const resolution = expenseResolutionFixture({
    id: "r",
    author: "오학동 사무국장",
    actualExpenseDate: "2026-06-20",
    approvalLine: oldRoute.approvalLine,
    approvalParticipants: oldRoute.participants,
    approvalPolicy: createExpenseApprovalPolicy("CURRENT", "", "2026-06-30"),
  });
  const access = fixture();
  const draftRequest = { ...request, command: "REQUEST" as const, expectedStatus: "작성중" as const, expectedCurrentApprover: undefined };
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  await expect(transitionExpenseApprovalAction(draftRequest)).rejects.toThrow("초안을 다시 저장");

  const newRoute = buildExpenseApprovalRoute("SECRETARY_CHAIR", seoulToday());
  const saved = { ...resolution, approvalLine: newRoute.approvalLine, approvalParticipants: newRoute.participants, approvalPolicy: createExpenseApprovalPolicy() };
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution: saved });
  await expect(transitionExpenseApprovalAction(draftRequest)).rejects.toThrow("계정 연결");
  expect(mocks.transition).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
});

it("blocks single and batch final approval of an unsigned pending route missing accounting review", async () => {
  const resolution = legacyPendingSecretaryExpenseFixture({ id: "r" });
  const access = fixture();
  const binding = { ...access.binding, steps: [{ ...access.binding.steps[0], legacy_step: resolution.approvalLine[0] }] };
  const pendingRequest = { ...request, expectedCurrentApprover: resolution.currentApprover };
  mocks.access.mockResolvedValue({ ...access, binding, resolution });

  await expect(transitionExpenseApprovalAction(pendingRequest)).rejects.toThrow("수정 후 재요청");
  await expect(transitionExpenseApprovalBatchAction({
    idempotencyKey: "missing-accounting-review",
    items: [pendingRequest],
    reason: "최종 승인",
    referenceDate: seoulToday(),
  })).rejects.toThrow("수정 후 재요청");
  expect(mocks.transition).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(mocks.commitBatch).not.toHaveBeenCalled();
});

it("saves fact drafts atomically with the verified author and rejects signature input", async () => {
  const input = { resolutionId: "r", actualSpender: "지출자", actualExpenseDate: "2026-03-01", vendorName: "거래처", itemDescription: "우편", amount: 1000, businessPurpose: "안내문 발송", missingReceiptReason: "분실", paymentMethod: "현금", authorLabel: "위조 작성자", electronicConfirmation: {} };
  mocks.commit.mockResolvedValue({ id: "fact-id" });
  expect(await saveExpenseFactConfirmationAction(input)).toBe("fact-id");
  expect(mocks.commit).toHaveBeenCalledWith("FACT_SAVE", "r", fixture().resolution, expect.objectContaining({ expected_binding_version: 2, input: expect.objectContaining({ authorLabel: "실제 사용자" }) }), expect.any(String));
  expect(mocks.commit.mock.calls[0][3].input).not.toHaveProperty("electronicConfirmation");
  mocks.commit.mockClear();
  await expect(saveExpenseFactConfirmationAction({ ...input, confirmerLabel: "확인자" })).rejects.toThrow("계정 기반");
  expect(mocks.commit).not.toHaveBeenCalled();
});

it("deletes fact drafts through the same versioned command", async () => {
  await deleteExpenseFactConfirmationAction("fact-id", "r", "위조 작성자");
  expect(mocks.commit).toHaveBeenCalledWith("FACT_DELETE", "r", fixture().resolution, { input: { id: "fact-id", resolutionId: "r" }, expected_binding_version: 2 }, expect.any(String));
});

it("uses the live January budget for approval without overwriting the stored source snapshot", async () => {
  const access = fixture();
  const resolution = expenseResolutionFixture({
    id: "r", author: "author", approvalStatus: "작성중", currentApprover: undefined,
    budgetItem: "benefits", budgetId: "budget-jan", budgetMonth: "2026-01-01", totalPaymentAmount: 252000,
    approvalLine: access.resolution.approvalLine.map((step, index) => ({ ...step, order: index + 1, status: "대기" as const })),
  });
  resolution.budgetSnapshot = { ...resolution.budgetSnapshot, budgetPeriod: "2026-01", monthlyBudgetAmount: 0, currentAnnualBudgetAmount: 0 };
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  const profile = { budgetId: "budget-jan", budgetPeriod: "2026-01", calculationBasis: "approved budget", currentAnnualBudgetAmount: 7800000, monthlyBudgetAmount: 650000, usedAmount: 0, reservedAmount: 0, paymentWaitingAmount: 0, pendingApprovalAmount: 252000, previousAnnualBudgetAmount: 0 };
  const key = budgetProfilePeriodKey("benefits", "2026-01");
  mocks.budgets.mockResolvedValueOnce({ [key]: profile }).mockResolvedValueOnce({ [key]: { ...profile, pendingApprovalAmount: 335000 } });
  mocks.transition.mockImplementation(({ resolution: current }) => ({ ...current, approvalStatus: "승인대기", history: [...current.history, { actorName: "old" }] }));
  mocks.commit.mockImplementation(async (_command, _id, _expected, payload) => payload.after);
  const result = await transitionExpenseApprovalAction({ ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined });
  expect(mocks.budgets).toHaveBeenNthCalledWith(1, "org", ["2026-01"]);
  expect(mocks.commit.mock.calls[0][3].after.budgetSnapshot.monthlyBudgetAmount).toBe(0);
  expect(mocks.commit.mock.calls[0][3].after.history.at(-1).budgetDecision).toMatchObject({ lookupStatus: "LINKED", monthlyBudgetAmount: 650000, remainingBudgetAmount: 398000, source: "OFFICIAL_BUDGET" });
  expect(result.budgetSnapshot).toMatchObject({ budgetPeriod: "2026-01", monthlyBudgetAmount: 650000, currentAnnualBudgetAmount: 7800000, expectedUsedAmount: 335000, remainingBudgetAmount: 315000 });
  mocks.budgets.mockResolvedValueOnce({ [key]: profile }).mockRejectedValueOnce(new Error("temporary read failure"));
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const fallback = await transitionExpenseApprovalAction({ ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined });
    expect(fallback.budgetSnapshot.monthlyBudgetAmount).toBe(650000);
    expect(warning).toHaveBeenCalledOnce();
  } finally {
    warning.mockRestore();
  }
});

it.each([
  { subject: "업무 주차비", autoLinked: true },
  { subject: "업무 주차비와 사무실 임대료", autoLinked: false },
])("checks automatic budget linkage for $subject before requesting approval", async ({ subject, autoLinked }) => {
  const access = fixture();
  const resolution = expenseResolutionFixture({
    id: "r",
    author: "author",
    expenseKind: "BANK_POST_APPROVAL",
    actualExpenseDate: "2026-10-30",
    bankTransactionId: "bank-1",
    subject,
    totalPaymentAmount: 4_000,
    approvalLine: access.resolution.approvalLine.map((step, index) => ({ ...step, order: index + 1, status: "대기" })),
  });
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  mocks.bankSources.mockResolvedValue({ data: [{
    id: "bank-1", raw_payload: { transaction_date: "2026-10-30" },
    withdrawal_amount: 4_000, deposit_amount: 0, transaction_kind: "출금",
  }] });
  mocks.expenseDetails.mockResolvedValue([{
    id: "travel-detail", budgetId: "budget-travel", code: "PUBLIC-TRAVEL",
    name: "여비·교통·주차비", budgetItem: "제세공과금>여비교통비", status: "CONFIRMED",
  }]);
  mocks.budgets.mockResolvedValue({
    [budgetProfilePeriodKey("제세공과금>여비교통비", "2026-10")]: {
      budgetId: "budget-travel", budgetPeriod: "2026-10", mappingStatus: "CONFIRMED",
      currentAnnualBudgetAmount: 1_200_000, monthlyBudgetAmount: 100_000, usedAmount: 20_000,
      reservedAmount: 0, pendingApprovalAmount: 0,
    },
  });
  mocks.saveDraft.mockImplementation(async (draft) => ({
    ...draft, authorization: { ...access.binding, version: 3 },
  }));
  mocks.transition.mockImplementation(({ resolution: current }) => ({
    ...current, approvalStatus: "승인대기", history: [...current.history, { actorName: "old" }],
  }));
  mocks.commit.mockImplementation(async (_command, _id, _expected, payload) => payload.after);
  const input = { ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined } as const;
  if (!autoLinked) {
    await expect(transitionExpenseApprovalAction(input)).rejects.toThrow("공식 예산 세부항목과 귀속월");
    expect(mocks.saveDraft).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    return;
  }

  await transitionExpenseApprovalAction(input);

  const link = { budgetId: "budget-travel", budgetMonth: "2026-10-01", expenseDetailId: "travel-detail" };
  expect(mocks.expenseDetails).toHaveBeenCalledWith("org", 2026);
  expect(mocks.saveDraft).toHaveBeenCalledWith(expect.objectContaining(link), resolution, expect.any(String));
  expect(mocks.commit).toHaveBeenCalledWith("APPROVAL", "r", expect.objectContaining(link), expect.objectContaining({
    expected_binding_version: 3,
    after: expect.objectContaining({
      ...link,
      history: [expect.objectContaining({ budgetDecision: expect.objectContaining({
        budgetPeriod: "2026-10", expectedUsedAmount: 24_000, lookupStatus: "LINKED",
      }) })],
    }),
  }), expect.any(String));
  expect(mocks.commit.mock.calls[0][3].after).not.toHaveProperty("authorization");
});

it.each([true, false])("rechecks annual welfare capacity before linking and submitting a legacy meal (enough=%s)", async enough => {
  const access = fixture();
  const accountTitle = "복리후생비(식대)";
  const budgetItem = "예산 미편성 > " + accountTitle;
  const resolution = expenseResolutionFixture({
    id: "r", author: "author", subject: "옛골식당", vendorName: "옛골식당", creationSource: "DIRECT",
    bankTransactionId: "bank", actualExpenseDate: "2026-07-31", expenseKind: "BANK_POST_APPROVAL",
    projectName: "사무국 운영관리", approvalSkipReason: "정기·반복 지출", postApprovalReason: "출금 후 확인",
    budgetItem, operationExpenseDetail: accountTitle, representativeAccountTitle: accountTitle, totalPaymentAmount: 448000,
    accountAllocations: [{ id: "a", accountTitle, budgetItem, amount: "448000", description: "옛골식당" }],
    approvalLine: access.resolution.approvalLine.map((step, index) => ({ ...step, order: index + 1, status: "대기" })),
  });
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  mocks.bankSources.mockResolvedValue({ data: [{ id: "bank", raw_payload: { transaction_date: "2026-07-31" },
    withdrawal_amount: 448000, deposit_amount: 0, transaction_kind: "출금" }] });
  mocks.expenseDetails.mockResolvedValue([{ id: "meal", budgetId: "welfare", name: "식대·간식비", code: "WELFARE-MEAL",
    budgetItem: "복리후생비", status: "CONFIRMED" }]);
  mocks.budgets.mockResolvedValue({ 복리후생비: { ...resolution.budgetSnapshot, budgetId: "welfare", mappingStatus: "CONFIRMED",
    currentAnnualBudgetAmount: 7800000, annualUsedAmount: enough ? 2768500 : 7600000, monthlyBudgetAmount: 650000 } });
  mocks.saveDraft.mockImplementation(async draft => ({ ...draft, authorization: { ...access.binding, version: 3 } }));
  mocks.transition.mockImplementation(({ resolution: current }) => ({ ...current, approvalStatus: "승인대기", history: [{}] }));
  mocks.commit.mockImplementation(async (_command, _id, _expected, payload) => payload.after);
  const result = transitionExpenseApprovalAction({ ...request, command: "REQUEST", expectedStatus: "작성중", expectedCurrentApprover: undefined });
  if (!enough) {
    await expect(result).rejects.toThrow("예상 잔액이 부족");
    expect(mocks.saveDraft).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    return;
  }
  await expect(result).resolves.toMatchObject({ approvalStatus: "승인대기", representativeAccountTitle: "복리후생비",
    expenseDetailId: "meal", budgetId: "welfare", budgetMonth: "2026-07-01" });
  expect(mocks.saveDraft).toHaveBeenCalledOnce();
  expect(mocks.commit).toHaveBeenCalledOnce();
});

it("blocks a new bank post-approval request when only a similar budget name exists", async () => {
  const access = fixture();
  const resolution = expenseResolutionFixture({
    id: "r",
    author: "author",
    approvalStatus: "작성중",
    currentApprover: undefined,
    budgetItem: "운영비 > 복리후생비(식대)",
    expenseKind: "BANK_POST_APPROVAL",
    totalPaymentAmount: 69_000,
    approvalLine: access.resolution.approvalLine.map((step, index) => ({ ...step, order: index + 1, status: "대기" as const })),
  });
  mocks.access.mockResolvedValue({ ...access, actor: { ...access.actor, user_id: "author" }, resolution });
  mocks.budgets.mockResolvedValue({ 복리후생비: {
    budgetId: "official-benefits",
    budgetPeriod: "2026-07",
    calculationBasis: "기존 편성예산",
    currentAnnualBudgetAmount: 7_800_000,
    monthlyBudgetAmount: 650_000,
    paymentWaitingAmount: 0,
    pendingApprovalAmount: 0,
    previousAnnualBudgetAmount: 0,
    reservedAmount: 0,
    usedAmount: 0,
  } });

  await expect(transitionExpenseApprovalAction({
    ...request,
    command: "REQUEST",
    expectedStatus: "작성중",
    expectedCurrentApprover: undefined,
  })).rejects.toThrow("공식 예산 세부항목과 귀속월");
  expect(mocks.transition).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
});

it("blocks the same missing budget link at final approval in the batch path", async () => {
  const access = fixture();
  const approvalLine = [{ approver: "이전 이름", role: "담당자", status: "결재대기" as const, order: 1 }];
  const resolution = expenseResolutionFixture({
    id: "r",
    resolutionNo: "지결-TEST",
    approvalStatus: "승인대기",
    currentApprover: "이전 이름 담당자",
    approvalLine,
    budgetItem: "운영비 > 복리후생비(식대)",
    expenseKind: "BANK_POST_APPROVAL",
    totalPaymentAmount: 69_000,
  });
  const binding = { ...access.binding, steps: [access.binding.steps[0]] };
  mocks.access.mockResolvedValue({ ...access, resolution, binding });

  await expect(transitionExpenseApprovalBatchAction({
    idempotencyKey: "missing-budget",
    items: [{ expectedAuthorizationVersion: 2, expectedCurrentApprover: "이전 이름 담당자", expectedStatus: "승인대기", resolutionId: "r" }],
    reason: "최종 승인",
    referenceDate: "2026-11-17",
  })).rejects.toThrow("지결-TEST: 공식 예산 세부항목과 귀속월");
  expect(mocks.commitBatch).not.toHaveBeenCalled();
});

it.each([69000, 69001])("checks the total against the actual withdrawal of %i before final approval", async amount => {
  const access = fixture();
  const resolution = expenseResolutionFixture({
    id: "r",
    approvalStatus: "승인대기",
    currentApprover: "이전 이름 담당자",
    approvalLine: [{ approver: "이전 이름", role: "담당자", status: "결재대기", order: 1 }],
    resolutionType: "BATCH",
    expenseKind: "BANK_POST_APPROVAL",
    bankTransactionId: "bank-1",
    actualExpenseDate: "2026-01-26",
    totalPaymentAmount: 69000,
  });
  mocks.access.mockResolvedValue({ ...access, resolution, binding: { ...access.binding, steps: [access.binding.steps[0]] } });
  mocks.bankSources.mockResolvedValue({ data: [{
    id: "bank-1", transacted_at: "2026-01-26T16:00:00Z", raw_payload: { transaction_date: "2026-01-26" },
    withdrawal_amount: amount, deposit_amount: 0, transaction_kind: "출금",
  }] });

  if (amount === 69000) {
    await transitionExpenseApprovalAction(request);
    expect(mocks.commit).toHaveBeenCalledOnce();
  } else {
    await expect(transitionExpenseApprovalAction(request)).rejects.toThrow("결의금액과 실제 출금일");
    expect(mocks.commit).not.toHaveBeenCalled();
  }
});

function beforeJulyDirectorAccess() {
  const access = fixture();
  const approvalLine = access.resolution.approvalLine.map((step, index) => index === 0 ? { ...step, approver: "장현제", role: "이사" } : step);
  const binding = { ...access.binding, steps: access.binding.steps.map((step, index) => index === 0 ? { ...step, legacy_step: { ...step.legacy_step, approver: "장현제", role: "이사" } } : step) };
  return { ...access, binding, resolution: { ...access.resolution, approvalLine, currentApprover: "장현제 이사", approvalPolicy: createExpenseApprovalPolicy("HISTORICAL", "2026-06-30", undefined, "원문 서명일") } };
}
it("blocks before-July director approval before committing a single document", async () => {
 mocks.access.mockResolvedValue(beforeJulyDirectorAccess());
 await expect(transitionExpenseApprovalAction({ ...request, expectedCurrentApprover: "장현제 이사" })).rejects.toThrow("2026-07-01");
 expect(mocks.commit).not.toHaveBeenCalled();
 expect(mocks.transition).not.toHaveBeenCalled();
});
it("blocks a before-July director step in the atomic batch path", async () => {
 const access = beforeJulyDirectorAccess(); mocks.access.mockResolvedValue(access); mocks.actor.mockResolvedValue(access.actor);
 await expect(transitionExpenseApprovalBatchAction({ idempotencyKey: "before-july", reason: "원문 확인", referenceDate: seoulToday(), items: [{ resolutionId: "r", expectedStatus: "승인대기", expectedCurrentApprover: "장현제 이사", expectedAuthorizationVersion: 2 }] })).rejects.toThrow("2026-07-01");
 expect(mocks.commitBatch).not.toHaveBeenCalled();
});
