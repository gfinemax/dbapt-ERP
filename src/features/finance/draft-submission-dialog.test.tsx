import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ExpenseResolutionPage } from "./expense-resolution-page";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { parseExpenseResolutionListRequest } from "./expense-resolution-list";
import VoucherConfirmationDialog from "./voucher-confirmation-dialog";
import { DraftVendorForm } from "./draft-vendor-form";

const { preview, prepare, submit, refresh, cleanupDrafts, adjust } = vi.hoisted(() => ({
  preview: vi.fn(), prepare: vi.fn(), submit: vi.fn(), refresh: vi.fn(), cleanupDrafts: vi.fn(), adjust: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const classify = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-resolutions/vendor-actions", () => ({ classifyVendorDrafts: classify }));
const selectAll = vi.hoisted(() => vi.fn());
const supplement = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-resolutions/project-names", () => ({ listExpenseProjectNames: async () => ["주민 설명회"] }));
vi.mock("@/app/finance/expense-resolutions/draft-preview", () => ({ previewActionableDrafts: preview, selectMatchingBankDrafts: selectAll, prepareActionableDrafts: cleanupDrafts, supplementActionableDrafts: supplement }));
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare, createBankDraftBudgetAdjustmentAction: adjust }));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({ requestPreparedBankDraftApprovalsAction: submit }));
const voucherPreview = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-resolutions/voucher-preview", () => ({ previewExpenseVouchers: voucherPreview }));

const date = "2026-10-28";
const range = { from: date, through: date };
const viewer = { active: true, display_name: "오학동", organization_id: "org", user_id: "me", permissions: ["ACCOUNTING" as const] };
const page = { ...parseExpenseResolutionListRequest({ scope: "actionable", page: "2", q: "쿠팡", month: "2026-10" }), total: 60, totalPages: 3 };
const draft = expenseResolutionFixture({
  id: "current", resolutionNo: "지결-2", totalPaymentAmount: 1000, actualExpenseDate: date, expenseKind: "BANK_POST_APPROVAL",
  authorization: { author_user_id: "me", steps: [], version: 1 },
});
const august = expenseResolutionFixture({
  id: "aug", resolutionNo: "지결-0173", subject: "옛골식당", actualExpenseDate: date, expenseKind: "BANK_POST_APPROVAL",
  totalPaymentAmount: 379000, approvalStatus: "승인완료", paymentStatus: "지급완료", voucherStatus: "전표초안", voucherNo: "지출-AUTO-95",
});
const february = { ...august, id: "feb", resolutionNo: "지결-0034", totalPaymentAmount: 207000, voucherNo: "지출-AUTO-62" };
const first = { id: "current", number: "지결-2", version: 1, updatedAt: "v1", state: "PREPARE", amount: 1000, subject: "문구", date };
const another = { ...first, id: "another", number: "지결-3", state: "READY", amount: 2000 };
const except = { ...another, id: "except", number: "지결-4" };
function openList(name = viewer.display_name, rows = [first]) {
  render(<ExpenseResolutionPage viewer={{ ...viewer, display_name: name }} initialListPage={page}
    initialResolutions={[...rows.map(row => ({ ...draft, id: row.id, resolutionNo: row.number, totalPaymentAmount: row.amount })),
      { ...draft, id: "other", resolutionNo: "지결-1", authorization: null }]} />);
}
async function reviewPage(rows = [first]) {
  openList(viewer.display_name, rows);
  fireEvent.click(await screen.findByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByRole("button", { name: `${rows.length}건 상신 검토` }));
}
beforeEach(() => {
  vi.resetAllMocks();
  selectAll.mockResolvedValue([first, another, except, { id: "blocked", amount: 47000 }].map(row => ({ id: row.id, totalPaymentAmount: row.amount })));
  preview.mockResolvedValue({ completed: [], scopeAmount: 52000, scopeIds: ["current","another","except","blocked"], groups: [{ range, date, repairs: [], shortages: [], outside: [], rows: [first, another, except] }],
    skipped: [{ id: "blocked", amount: 47000, number: "지결-5", subject: "소모품", reason: "예산 조정 필요" }] });
  prepare.mockResolvedValue({ date, rows: [{ ...first, state: "READY", version: 2, updatedAt: "v2" }, another, except] });
});

it.each(["오학동","장현제"])("shows only draft submission actions to writer %s", async name => {
  render(<ExpenseResolutionPage viewer={{ ...viewer, display_name: name }} initialListPage={page} transitionDisbursement={vi.fn()}
    initialResolutions={[august, february, { ...draft, totalPaymentAmount: 448000 },
      { ...draft, id: "july", resolutionNo: "지결-0119", totalPaymentAmount: 438000 }]} />);
  expect(await screen.findByText("현재 페이지 상신 대기 2건 · 886,000원")).toBeVisible();
  expect(screen.queryByText(/전표 확정 대기/)).toBeNull();
  expect(screen.queryByLabelText(/전표 확정 선택/)).toBeNull();
  fireEvent.click(screen.getByLabelText("현재 페이지 선택"));
  expect(screen.getByRole("button", { name: "2건 상신 검토" })).toBeEnabled();
});

it("confirms only reviewed accounting rows and excludes missing evidence", async () => {
  const transition = vi.fn().mockResolvedValue({ ok: true, data: { ...august, voucherStatus: "전표확정" } });
  voucherPreview.mockResolvedValue([
    { id: "feb", amount: 207000, voucherNo: february.voucherNo, updatedAt: "v2", reason: "증빙 미첨부" },
    { id: "aug", amount: 379000, voucherNo: august.voucherNo, updatedAt: "v1" },
  ]);
  render(<VoucherConfirmationDialog actor="회계" rows={[august, february]} transition={transition} onClose={refresh} />);
  const dialog = within(await screen.findByRole("dialog", { name: "선택 전표 확정 검토" }));
  expect(await dialog.findByText("증빙 미첨부")).toBeVisible();
  expect(dialog.getByRole("link")).toHaveAttribute("href", "/finance/vat-review?q=" + encodeURIComponent("지결-0034"));
  expect(transition).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "결의서 1건 전표 확정" }));
  expect(await dialog.findByText("확정 완료 1건 · 확인 필요 1건")).toBeVisible();
  expect(transition).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    resolutionId: "aug", command: "VOUCHER_CONFIRM", expectedVoucherReview: { amount: 379000, voucherNo: august.voucherNo, updatedAt: "v1" },
  }));
  fireEvent.click(dialog.getByText("닫기"));
  expect(refresh).toHaveBeenCalledOnce();
  expect(preview).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it("lets accounting staff review vouchers independently of author-only submission rights and blocks stale previews", async () => {
  const transition = vi.fn();
  voucherPreview.mockResolvedValue([{ id: "aug", amount: 1, voucherNo: august.voucherNo, updatedAt: "v2" }]);
  render(<VoucherConfirmationDialog actor="회계" rows={[august]} transition={transition} onClose={refresh} />);
  expect(await screen.findByText(/문서가 변경됐습니다/)).toBeVisible();
  expect(screen.getByRole("button", { name: "결의서 0건 전표 확정" })).toBeDisabled();
  fireEvent.click(within(screen.getByRole("dialog")).getByText("닫기"));
  expect(transition).not.toHaveBeenCalled();
});

it("keeps an exceptional meeting meal out of bulk selection until the author checks that document", () => {
  const meal = { accountTitle: "복리후생비", budgetItem: "복리후생비", code: "WELFARE-MEAL", name: "식대·간식비", detailId: "meal", budgetId: "w" };
  const vendor = "옛골식당";
  const common = { account: "", vendor, referenceDate: date, reason: "사용 목적 확인 필요" };
  render(<DraftVendorForm year="2026" classification={{ choices: [meal], drafts: [
    { ...first, ...common, suggestion: meal, subject: "직원 식대" },
    { ...another, ...common, requiresReview: true, subject: "이사회 식대" },
  ] }} onSave={vi.fn()} />);
  const select = screen.getByLabelText("옛골식당 일괄 분류");
  const check = screen.getByLabelText("지결-3 분류 포함");
  expect(check).not.toBeChecked();
  fireEvent.click(check);
  expect(check).toBeChecked();
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.change(select, { target: { value: JSON.stringify(["복리후생비", "meal"]) } });
  expect(check).not.toBeChecked();
  expect(screen.getByLabelText("지결-2 분류 포함")).toBeChecked();
});

it("reviews three restaurant drafts, preserves unchecked rows, and recalculates a partial annual budget", async () => {
  const vendor = "옛골식당";
  const choice = { accountTitle: "복리후생비", detailId: "detail", budgetId: "w", name: "식대·간식비", budgetItem: "복리후생비", code: "WELFARE-MEAL" };
  const drafts = [first, another, except].map((row, i) => ({ ...row, amount: [165000,580000,520000][i], vendor,
    account: i === 0 ? "복리후생비(식대)" : "", suggestion: choice, referenceDate: date, reason: "작성 중 이력 · 확인 필요" }));
  const scopeIds = drafts.map(row => row.id);
  const base = { scopeIds, scopeAmount: 1265000, skipped: [], completed: [], canAdjust: true };
  const group = { range, date, repairs: [], rows: [], shortages: [], outside: ["other"] };
  const row = { ...first, budget: { id: "w", name: "복리후생비", month: "2026-10-01", remaining: -500 },
    state: "BUDGET_SHORTAGE", reviewDetail: { canExclude: true, amount: 165000, accountTitle: "복리후생비" } };
  preview.mockResolvedValueOnce({ ...base, groups: [{ ...group, classification: { choices: [choice], drafts, available: { w: 1000000 } } }] })
    .mockResolvedValueOnce({ ...base, groups: [{ ...group, budgetRows: [row], shortages: [
      { budgetId: "w", budgetName: "복리후생비", month: "2026-10-01", amount: 500, annualShortage: 500, additional: 165000, sources: [] },
    ] }] });
  classify.mockResolvedValue({ count: 2 });
  await reviewPage(drafts);
  expect(await screen.findByText("분류 선택 3건 · 1,265,000원")).toBeVisible();
  expect(screen.getByText("265,000원 부족")).toBeVisible();
  expect(classify).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("지결-4 분류 포함"));
  expect(screen.getByText("255,000원 남음")).toBeVisible();
  fireEvent.click(screen.getByLabelText(/조합 공통 규칙/));
  fireEvent.click(screen.getByText("분류 적용 및 예산 검증"));
  expect(await screen.findByText("연간 부족액 500원")).toBeVisible();
  expect(classify).toHaveBeenCalledExactlyOnceWith(range, drafts.slice(0,2).map(r => expect.objectContaining({
    id: r.id, version: r.version, remember: true, accountTitle: "복리후생비", detailId: "detail",
  })), ["other"]);
  fireEvent.click(screen.getByText(/연간 예산 부족/));
  fireEvent.click(screen.getByLabelText("지결-2 반영 제외"));
  await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selectedIds: scopeIds, deferredIds: [first.id] })));
  expect(adjust).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it("lists a vendor conflict by document, rechecks the same scope and lets the other document proceed", async () => {
  const choice = { accountTitle: "복리후생비", detailId: "meal", budgetId: "w", name: "식대·간식비", budgetItem: "복리후생비", code: "WELFARE-MEAL" };
  const drafts = [first, another].map(row => ({ ...row, vendor: "초록애", account: "", suggestion: choice,
    referenceDate: date, reason: "승인·전표확정 이력" }));
  const base = { scopeIds: drafts.map(row => row.id), scopeAmount: 3000, skipped: [], completed: [], canAdjust: true };
  const group = { range, date, repairs: [], rows: [], shortages: [], outside: [] };
  const next = { ...base, groups: [{ ...group, rows: [{ ...first, state: "READY" }], classification: { choices: [choice], drafts: drafts.slice(1) } }] };
  preview.mockResolvedValueOnce({ ...base, groups: [{ ...group, classification: { choices: [choice], drafts } }] })
    .mockResolvedValue(next);
  classify.mockResolvedValue({ count: 1, issues: [{ id: another.id, reason: "확정 계정 충돌" }], skippedRules: 1 });
  await reviewPage(drafts);
  fireEvent.click(await screen.findByText("분류 적용 및 예산 검증"));
  expect(await screen.findByRole("alert")).toHaveTextContent("지결-3 · 확정 계정 충돌");
  expect(screen.getByText(/공통 규칙 1건은 변경하지 않았습니다/)).toBeVisible();
  expect(screen.getByLabelText("지결-3 분류 포함")).toBeDisabled();
  expect(screen.getByRole("button", { name: "1건 상신 실행" })).toBeEnabled();
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selectedIds: base.scopeIds }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("다시 검증"));
  await waitFor(() => expect(screen.getByLabelText("지결-3 분류 포함")).toBeEnabled());
});

it("requires explicit confirmation and only previews checked drafts from the current page", async () => {
  preview.mockResolvedValueOnce({ completed: [], skipped: [], scopeIds: [first.id], scopeAmount: first.amount,
    groups: [{ range, date, repairs: [], shortages: [], outside: [], rows: [first] }] });
  openList();
  expect(await screen.findByRole("button", { name: "상신 검토" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "전체 상신" })).toBeNull();
  expect(screen.queryByText(/자동 분류·예산 검증/)).toBeNull();
  expect(screen.queryByLabelText("지결-1 상신 선택")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("현재 페이지 선택"));
  expect(screen.getByLabelText("지결-2 상신 선택")).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "1건 상신 검토" }));
  const dialog = await screen.findByRole("dialog", { name: "상신 전 검토" });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ selectedIds: ["current"] }));
  fireEvent.click(within(dialog).getByText("취소"));
  expect(prepare).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it("reviews 12 checked drafts once and submits only the 10 eligible drafts after confirmation", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    ...another, id: String(i), number: "지결-" + i, amount: i < 2 ? 47000 : 7380,
  }));
  const ready = rows.slice(2);
  const skipped = rows.slice(0, 2).map(row => ({ ...row, reason: "예산 조정 필요" }));
  preview.mockResolvedValueOnce({ completed: [], skipped, scopeIds: rows.map(row => row.id), scopeAmount: 167800,
    groups: [{ range, date, repairs: [], shortages: [], outside: [], rows: ready }] });
  submit.mockImplementation(async (_range, requests: { id: string }[]) => requests.map(({ id }) => ({ id, submitted: true })));
  render(<ExpenseResolutionPage viewer={viewer} initialListPage={{ ...page, page: 1, total: 12, totalPages: 1 }}
    initialResolutions={rows.map(row => ({ ...draft, id: row.id, resolutionNo: row.number, totalPaymentAmount: row.amount }))} />);
  const checkbox = await screen.findByLabelText("현재 페이지 선택");
  fireEvent.click(screen.getByLabelText("지결-0 상신 선택"));
  expect(checkbox).toBePartiallyChecked();
  expect(screen.getByText("12건 중 1건 선택 · 47,000원")).toBeVisible();
  fireEvent.click(screen.getByText("선택 해제"));
  expect(screen.getByRole("button", { name: "상신 검토" })).toBeDisabled();
  fireEvent.click(checkbox);
  expect(screen.getByText("전체 12건 선택 · 167,800원")).toBeVisible();
  expect(screen.queryByText("검색 결과 전체 선택")).toBeNull();
  expect(screen.queryByText(/선택 상신|전체 상신/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "12건 상신 검토" }));
  const dialog = within(await screen.findByRole("dialog", { name: "상신 전 검토" }));
  expect(await dialog.findByText("상신 가능 10건 · 73,800원")).toBeVisible();
  expect(dialog.getByText("보완 필요 2건")).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  expect(selectAll).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "10건 상신 실행" }));
  expect(await dialog.findByText("상신 완료 10건")).toBeVisible();
  expect(submit.mock.calls.flatMap(([, requests]) => requests.map(({ id }: { id: string }) => id))).toEqual(ready.map(r => r.id));
});

it("includes both paid 47,000 won drafts and shows the shared annual shortage once, separately from submission amount", async () => {
  const budget = { id: "business", name: "업무추진비", month: "2026-11-01", remaining: -1790590 };
  const rows = [another, except].map(row => ({ ...row, amount: 47000, budget, shortageSubmissionState: "READY" }));
  const shortage = { budgetId: budget.id, budgetName: budget.name, month: budget.month, amount: 1790590, additional: 0, annualShortage: 1790590, sources: [] };
  preview.mockResolvedValueOnce({ completed: [], skipped: [], scopeIds: rows.map(row => row.id), scopeAmount: 94000,
    groups: [{ date, range, repairs: [], outside: [], rows, shortages: [shortage, { ...shortage, month: "2026-12-01" }] }] });
  submit.mockResolvedValueOnce(rows.map(({ id }) => ({ id, submitted: true })));
  await reviewPage(rows);
  const dialog = within(await screen.findByRole("dialog", { name: "상신 전 검토" }));
  expect(await dialog.findByText("상신 가능 2건 · 94,000원")).toBeVisible();
  expect(dialog.getByText("예산 부족 · 2건 · 94,000원")).toBeVisible();
  expect(dialog.getByText(/연간 예산 부족 1,790,590원/)).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "2건 상신 실행" }));
  expect(await dialog.findByText("상신 완료 2건")).toBeVisible();
  expect(dialog.getByRole("link", { name: "예산변경 열기" })).toHaveAttribute("href", "/basic-info/approval#budget-adjustments");
  expect(adjust).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledOnce();
});

it("applies the active project to all-page draft selection and clears checks when switching projects", async () => {
  const project = "2026년 일반운영";
  render(<ExpenseResolutionPage viewer={viewer} initialListPage={{ ...page, project }}
    initialResolutions={[{ ...draft, projectName: project }]} />);
  fireEvent.click(await screen.findByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByRole("button", { name: "검색 결과 전체 선택" }));
  expect(await screen.findByRole("button", { name: "4건 상신 검토" })).toBeEnabled();
  expect(selectAll).toHaveBeenCalledWith(expect.objectContaining({ search: expect.objectContaining({ project }) }));
  fireEvent.change(screen.getByRole("combobox", { name: "프로젝트 필터" }), { target: { value: "" } });
  expect(screen.getByLabelText("현재 페이지 선택")).not.toBeChecked();
  expect(screen.getByRole("button", { name: "상신 검토" })).toBeDisabled();
});

it("keeps the page selection when all-page matches are stale", async () => {
  openList();
  selectAll.mockResolvedValueOnce([{ id: "unrelated", totalPaymentAmount: 47000 }]);
  fireEvent.click(await screen.findByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByRole("button", { name: "검색 결과 전체 선택" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("전체 선택을 완료하지 못했습니다");
  expect(screen.getByRole("button", { name: "1건 상신 검토" })).toBeEnabled();
  expect(preview).not.toHaveBeenCalled();
});

it("reviews all pages, prepares only confirmed IDs, and shows partial failures before refreshing", async () => {
  openList();
  submit.mockResolvedValue([{ id: first.id, submitted: true }, { id: another.id, submitted: false, message: "결재선 변경" }]);
  fireEvent.click(await screen.findByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByRole("button", { name: "검색 결과 전체 선택" }));
  fireEvent.click(await screen.findByRole("button", { name: "4건 상신 검토" }));
  const dialog = within(await screen.findByRole("dialog", { name: "상신 전 검토" }));
  fireEvent.click(await dialog.findByLabelText("지결-4 상신 포함"));
  expect(preview).toHaveBeenCalledExactlyOnceWith({ search: { month: "2026-10", query: "쿠팡", sort: "updated_desc" }, filters: {}, selectedIds: ["current","another","except","blocked"] });
  expect(dialog.getByText("검토 대상 4건 · 52,000원")).toBeVisible();
  expect(dialog.getByText("보완 필요 1건")).toBeVisible();
  expect(dialog.getByText("제외 1건")).toBeVisible();
  expect(dialog.getByText(/상신 가능 2건/)).toHaveTextContent("3,000원");
  expect(dialog.getByText("예산 조정 필요")).toBeInTheDocument();
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "2건 상신 실행" }));
  expect(await dialog.findByText("상신 완료 1건")).toBeInTheDocument();
  expect(dialog.getByText("실패 1건")).toBeInTheDocument();
  expect(dialog.getByText("결재선 변경")).toBeInTheDocument();
  expect(prepare).toHaveBeenCalledExactlyOnceWith(range, [{ id: first.id, version: 1, updatedAt: "v1", referenceDate: date }]);
  expect(submit).toHaveBeenCalledExactlyOnceWith(range, [
    { id: first.id, version: 2, updatedAt: "v2", referenceDate: date },
    { id: another.id, version: 1, updatedAt: "v1", referenceDate: date },
  ]);
  fireEvent.click(dialog.getByRole("button", { name: "목록으로" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
});

it("prefills only the reviewed salary drafts and rechecks edits without submitting", async () => {
  const salary = { hasSkip: false, hasPost: false };
  const rows = [another, except].map(row => ({ ...row, salary, referenceDate: date }));
  const group = { range, date, repairs: [], shortages: [], outside: [], rows: [] };
  const base = { completed: [], scopeIds: [another.id, except.id, first.id], scopeAmount: 5000, skipped: [] };
  preview.mockResolvedValueOnce({ ...base, groups: [{ ...group, supplements: [...rows, { ...first, referenceDate: date }] }] })
    .mockResolvedValueOnce({ ...base, groups: [{ ...group, rows: [another, except], supplements: [{ ...first, referenceDate: date }] }] });
  supplement.mockResolvedValueOnce(2);
  await reviewPage([another, except, first]);
  const payroll = within((await screen.findByText("급여 사유 자동 입력 · 2건")).closest("details")!);
  expect(payroll.getByLabelText("급여 보완 대상 전체 선택")).toBeChecked();
  expect(screen.getByLabelText("지결-2 보완 선택")).not.toBeChecked();
  expect(payroll.getByLabelText("프로젝트/사업과제")).toHaveAttribute("readonly");
  expect(payroll.getByLabelText("기안 생략 사유")).toHaveValue("정기·반복 지출");
  expect(payroll.getByLabelText<HTMLTextAreaElement>("사후결의 사유").value).toContain("급여");
  expect(payroll.getByLabelText<HTMLTextAreaElement>("증빙 미첨부 사유").value).toContain("통장 출금내역");
  expect(supplement).not.toHaveBeenCalled();
  fireEvent.change(payroll.getByLabelText("사후결의 사유"), { target: { value: "정기 급여 이체 후 결의" } });
  fireEvent.click(payroll.getByRole("button", { name: "보완 저장 및 재검증" }));
  expect(await screen.findByRole("button", { name: "2건 상신 실행" })).toBeEnabled();
  expect(supplement).toHaveBeenCalledExactlyOnceWith(range, rows.map(({ id, version, updatedAt, referenceDate }) => ({
    id, version, updatedAt, referenceDate,
  })), [], expect.objectContaining({ projectName: "2026년 일반운영", postApprovalReason: "정기 급여 이체 후 결의" }));
  expect(submit).not.toHaveBeenCalled();
});

it("respects disabled autofill and keeps previously entered payroll reasons", async () => {
  const supplements = [{ ...another, referenceDate: date, salary: { hasSkip: true, hasPost: true } }];
  preview.mockResolvedValueOnce({ completed: [], scopeIds: [another.id], scopeAmount: 2000, skipped: [],
    groups: [{ range, date, repairs: [], shortages: [], outside: [], rows: [], fillReasons: false, supplements }] });
  await reviewPage([another]);
  const all = await screen.findByLabelText("급여 보완 대상 전체 선택");
  expect(all).not.toBeChecked();
  fireEvent.click(all);
  expect(screen.getByText("기안 생략 사유 · 기존 입력 유지")).toBeVisible();
  expect(screen.getByText("사후결의 사유 · 기존 입력 유지")).toBeVisible();
  expect(screen.getByLabelText("증빙 미첨부 사유")).toHaveValue("");
  expect(screen.getByRole("button", { name: "보완 저장 및 재검증" })).toBeDisabled();
});

it("defaults the office and reason only for eligible routine drafts", async () => {
  const supplements = [another, except].map((row, index) => ({ ...row, referenceDate: date, office: index === 0 }));
  preview.mockResolvedValueOnce({ scopeIds: [another.id, except.id], scopeAmount: 4000, completed: [], skipped: [],
    groups: [{ range, date, repairs: [], shortages: [], outside: [], rows: [], supplements }] });
  await reviewPage([another, except]);
  fireEvent.click(await screen.findByLabelText("지결-3 보완 선택"));
  expect(screen.getByLabelText("프로젝트/사업과제")).toHaveValue("2026년 일반운영");
  expect(screen.getByLabelText("기안 생략 사유")).toHaveValue("승인 예산 내 일상 지출");
  expect(screen.getByLabelText("사후결의 사유")).toHaveValue("통장 출금내역을 확인하여 사후결의함.");
  expect(screen.getByLabelText("증빙 미첨부 사유")).toHaveValue("영수증 대신 연결된 통장 출금내역을 대체증빙으로 사용함.");
  expect(screen.getByRole("button", { name: "보완 저장 및 재검증" })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("사후결의 사유"), { target: { value: "통신비 자동이체 후 정산" } });
  fireEvent.click(screen.getByLabelText("지결-4 보완 선택"));
  expect(screen.getByLabelText("사후결의 사유")).toHaveValue("통신비 자동이체 후 정산");
  expect(screen.getByRole("button", { name: "보완 저장 및 재검증" })).toBeDisabled();
  expect(screen.getByLabelText("기안 생략 사유")).toHaveValue("");
  expect(screen.getByLabelText("프로젝트/사업과제")).toHaveValue("");
  expect(supplement).not.toHaveBeenCalled();
});

it("requires deliberate selection and four fields, then rechecks before offering a separate submit", async () => {
  const group = { range, date, repairs: [], shortages: [], outside: ["outside"], rows: [] };
  const base = { completed: [], scopeIds: [another.id, except.id], scopeAmount: 4000, skipped: [] };
  preview.mockResolvedValueOnce({ ...base, groups: [{ ...group, supplements: [another, except].map(row => ({ ...row, referenceDate: date })) }] })
    .mockResolvedValueOnce({ ...base, groups: [{ ...group, rows: [another] }] });
  supplement.mockResolvedValueOnce("AUTH_REQUIRED").mockResolvedValueOnce(1);
  await reviewPage([another, except]);
  const save = await screen.findByRole("button", { name: "보완 저장 및 재검증" });
  expect(save).toBeDisabled();
  expect(screen.queryByRole("button", { name: /상신 실행/ })).toBeNull();
  fireEvent.click(screen.getByLabelText("보완 대상 전체 선택"));
  fireEvent.click(screen.getByLabelText("지결-4 보완 선택"));
  const projects = screen.getByLabelText("프로젝트/사업과제");
  expect(await within(projects).findByRole("option", { name: "주민 설명회" })).toBeInTheDocument();
  fireEvent.change(projects, { target: { value: "2026년 임시총회" } });
  expect(projects).toHaveValue("2026년 임시총회");
  fireEvent.change(screen.getByLabelText("기안 생략 사유"), { target: { value: "정기·반복 지출" } });
  fireEvent.change(screen.getByLabelText("사후결의 사유"), { target: { value: "자동이체 후 확인" } });
  fireEvent.change(screen.getByLabelText("증빙 미첨부 사유"), { target: { value: "" } });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("증빙 미첨부 사유"), { target: { value: "영수증 분실" } });
  expect(save).toBeEnabled();
  const add = within(projects).getByRole("option", { name: /새 프로젝트 추가/ }) as HTMLOptionElement;
  fireEvent.change(projects, { target: { value: add.value } });
  const input = screen.getByLabelText("새 프로젝트명");
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: "  2027  주민설명회  " } });
  fireEvent.blur(input);
  expect(input).toHaveValue("2027 주민설명회");
  fireEvent.click(save);
  const login = await screen.findByRole("link", { name: "새 탭에서 다시 로그인" });
  expect(login).toHaveAttribute("target", "_blank");
  expect(login).toHaveAttribute("href", "/finance/expense-resolutions");
  expect(screen.getByLabelText("새 프로젝트명")).toHaveValue("2027 주민설명회");
  expect(screen.getByLabelText("지결-3 보완 선택")).toBeChecked();
  expect(screen.getByLabelText("지결-4 보완 선택")).not.toBeChecked();
  expect(preview).toHaveBeenCalledTimes(1);
  expect(supplement).toHaveBeenCalledTimes(1);
  fireEvent.click(save);
  expect(await screen.findByRole("button", { name: "1건 상신 실행" })).toBeEnabled();
  expect(supplement).toHaveBeenCalledTimes(2);
  expect(supplement).toHaveBeenLastCalledWith(range, [{ id: another.id, version: 1, updatedAt: "v1", referenceDate: date }],
    ["outside"], { projectName: "2027 주민설명회", approvalSkipReason: "정기·반복 지출", postApprovalReason: "자동이체 후 확인", missingEvidenceReason: "영수증 분실" });
  expect(submit).not.toHaveBeenCalled();
});

it("blocks repeat submission and shows uncertain outcomes if a request is interrupted", async () => {
  submit.mockRejectedValue(new Error("timeout"));
  await reviewPage([first, another, except, { ...except, id: "blocked", number: "지결-5", amount: 47000 }]);
  fireEvent.click(await screen.findByRole("button", { name: "3건 상신 실행" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("상신이 중단");
  expect(screen.getAllByText("결과 미확인")).toHaveLength(3);
  expect(screen.queryByRole("button", { name: /상신 실행/ })).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});

it("hides the batch controls from other accounting managers", () => {
  openList("다른 관리자");
  expect(screen.queryByRole("button", { name: "상신 검토" })).toBeNull();
  expect(screen.queryByLabelText("현재 페이지 선택")).toBeNull();
});

it("requires the displayed search to be applied and forwards detail filters even if this page is empty", async () => {
  openList();
  const search = screen.getByLabelText("지출결의서 검색");
  const review = await screen.findByRole("button", { name: "상신 검토" });
  fireEvent.change(search, { target: { value: "새 검색" } });
  expect(review).toBeDisabled();
  expect(screen.getByLabelText("현재 페이지 선택")).toBeDisabled();
  fireEvent.change(search, { target: { value: "쿠팡" } });
  fireEvent.click(screen.getByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByText("상세필터"));
  fireEvent.change(await screen.findByLabelText("거래처 필터"), { target: { value: "다른 페이지" } });
  expect(screen.getByRole("button", { name: "상신 검토" })).toBeDisabled();
  selectAll.mockResolvedValueOnce([{ id: "other-page", totalPaymentAmount: 3000 }]);
  fireEvent.click(screen.getByRole("button", { name: "검색 결과 전체 선택" }));
  fireEvent.click(await screen.findByRole("button", { name: "1건 상신 검토" }));
  await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.objectContaining({
    filters: { vendor: "다른 페이지" }, selectedIds: ["other-page"],
  })));
  expect(submit).not.toHaveBeenCalled();
});


it("cleans selected drafts, revalidates the same IDs, then waits for explicit submission", async () => {
  const plan = { id: "current", referenceDate: date, version: 1, updatedAt: "v1", repairRoute: true };
  const initial = { scopeIds: ["current","except"], scopeAmount: 3000, skipped: [], completed: [], groups: [{
    range, date, repairs: [{ ...first, plan }, { ...except, plan: { ...plan, id: "except" } }], rows: [], shortages: [], outside: [],
  }] };
  preview.mockResolvedValueOnce(initial).mockResolvedValueOnce({ ...initial,
    groups: [{ ...initial.groups[0], repairs: [], rows: [{ ...first, state: "READY" }] }] });
  cleanupDrafts.mockResolvedValue({ cleaned: 1, prepared: 1 });
  await reviewPage([first, except]);
  fireEvent.click(await screen.findByText("자동 정리 후보 2건"));
  fireEvent.click(screen.getByLabelText("지결-4 자동 정리 포함"));
  fireEvent.click(screen.getByRole("button", { name: "자동 정리 및 재검증 1건" }));
  expect(await screen.findByText(/아직 상신되지 않았습니다/)).toBeInTheDocument();
  expect(cleanupDrafts).toHaveBeenCalledExactlyOnceWith(range, [plan], [], []);
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selectedIds: initial.scopeIds }));
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "1건 상신 실행" })).toBeEnabled();
});

it("uses the reviewed annual shortage and requires authority to save an adjustment draft", async () => {
  const shortage = { budgetId: "b", budgetName: "통신비", month: "2026-10-01", amount: 500, annualShortage: 500,
    additional: 2500, sources: [{ id: "source", name: "예비비", annualAvailable: 900 }] };
  preview.mockResolvedValueOnce({ scopeIds: ["current"], scopeAmount: 1000, skipped: [], completed: [], canAdjust: true,
    groups: [{ range, date, repairs: [], rows: [], shortages: [shortage], outside: ["other"],
      budgetRows: [{ ...first, state: "BUDGET_SHORTAGE", budget: { id: "b", month: "2026-10-01", name: "통신비", remaining: -500 } }] }] });
  adjust.mockResolvedValue({ adjustmentNo: "예변-1" });
  await reviewPage();
  fireEvent.click(await screen.findByText(/연간 예산 부족/));
  fireEvent.click(screen.getByText("예산변경 초안 만들기"));
  fireEvent.change(screen.getByLabelText("차감 예산"), { target: { value: "source" } });
  fireEvent.change(screen.getByLabelText("승인 근거"), { target: { value: "근거 문서" } });
  fireEvent.click(screen.getByRole("button", { name: "예산변경 초안 저장" }));
  expect(await screen.findByText(/예변-1 저장 완료/)).toBeInTheDocument();
  expect(adjust).toHaveBeenCalledExactlyOnceWith(range, expect.objectContaining({ budgetId: "b", amount: 500, authority: "근거 문서" }), ["other"]);
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("닫기"));
  fireEvent.click(await screen.findByText("예산변경 후 다시 검증 1건"));
  await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selectedIds: ["current"], resume: true })));
  expect(submit).not.toHaveBeenCalled();
  sessionStorage.clear();
});

it("reserves only the annual shortage against verified incidental funds with no operating donor", async () => {
  const documents = [{ id: first.id, number: first.number, version: 1, updatedAt: "v1", amount: 1000 }];
  const shortage = { budgetId: "b", budgetName: "통신비", month: "2026-10-01", amount: 500, annualShortage: 500,
    additional: 1000, sources: [], incidental: { documents, ceiling: 1_000_000_000, pending: 500, approved: 1000, external: 1000 } };
  preview.mockResolvedValueOnce({ scopeIds: ["current"], scopeAmount: 1000, skipped: [], completed: [], canAdjust: true,
    groups: [{ range, date, repairs: [], rows: [], shortages: [shortage], outside: ["other"] }] });
  adjust.mockResolvedValue({ adjustmentNo: "예변-2" });
  await reviewPage();
  fireEvent.click(await screen.findByText(/연간 예산 부족/));
  fireEvent.click(screen.getByText(/사업비 › 부대비용 사용 신청/));
  const save = screen.getByRole("button", { name: "부대비용 사용 초안 저장" });
  expect(save).toBeDisabled();
  const input = screen.getByLabelText("기존 배정·사용액 합계(원)");
  fireEvent.change(input, { target: { value: "999" } });
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: "999998001" } });
  expect(screen.getByText(/가용액이 부족합니다/)).toBeVisible();
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: "999998000" } });
  expect(screen.getByText("신청 후 예상 잔액 0원")).toBeVisible();
  fireEvent.click(save);
  expect(adjust).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("부대비용 사용 근거"), { target: { value: "사용 의결 근거" } });
  fireEvent.click(save);
  expect(await screen.findByText(/예변-2 저장 완료/)).toBeInTheDocument();
  expect(adjust).toHaveBeenCalledExactlyOnceWith(range, expect.objectContaining({
    budgetId: "b", amount: 500, sourceId: "INCIDENTAL", authority: "사용 의결 근거", incidental: { external: 999998000, documents },
  }), ["other"]);
  expect(submit).not.toHaveBeenCalled();
});

it("edits a saved project for selected drafts and records the assembly budget reason", async () => {
  const group = { range, date, repairs: [], shortages: [], outside: [], rows: [],
    supplements: [another, except].map(row => ({ ...row, referenceDate: date })) };
  preview.mockResolvedValueOnce({ completed: [], scopeIds: [another.id, except.id], scopeAmount: 4000, skipped: [], groups: [group] });
  supplement.mockResolvedValueOnce(1);
  await reviewPage([another, except]);
  const select = await screen.findByLabelText("프로젝트/사업과제");
  await within(select).findByRole("option", { name: "주민 설명회" });
  fireEvent.change(select, { target: { value: "주민 설명회" } });
  fireEvent.click(screen.getByRole("button", { name: "프로젝트명 수정" }));
  expect(screen.getByLabelText("수정할 프로젝트명")).toHaveValue("주민 설명회");
  fireEvent.change(screen.getByLabelText("수정할 프로젝트명"), { target: { value: " 2026년  임시총회 " } });
  fireEvent.click(screen.getByLabelText("지결-3 보완 선택"));
  fireEvent.change(screen.getByLabelText("기안 생략 사유"), { target: { value: "2026년 정기총회 의결 사업비 예산 집행" } });
  fireEvent.change(screen.getByLabelText("사후결의 사유"), { target: { value: "우편 발송 후 정산" } });
  fireEvent.change(screen.getByLabelText("증빙 미첨부 사유"), { target: { value: "거래내역 대조" } });
  fireEvent.click(screen.getByRole("button", { name: "보완 저장 및 재검증" }));
  await waitFor(() => expect(supplement).toHaveBeenCalledExactlyOnceWith(range,
    [{ id: another.id, version: 1, updatedAt: "v1", referenceDate: date }], [], expect.objectContaining({
      projectName: "2026년 임시총회", approvalSkipReason: "2026년 정기총회 의결 사업비 예산 집행",
    })));
  expect(submit).not.toHaveBeenCalled();
});

it("preserves inputs on rejection and distinguishes a saved supplement from a failed refresh", async () => {
  const group = { range, date, repairs: [], shortages: [], outside: [], rows: [],
    supplements: [{ ...another, referenceDate: date }] };
  preview.mockResolvedValueOnce({ completed: [], scopeIds: [another.id], scopeAmount: 2000, skipped: [], groups: [group] })
    .mockRejectedValueOnce(new Error("refresh failed"));
  supplement.mockResolvedValueOnce({ error: "기안 생략 사유를 확인해 주세요." }).mockResolvedValueOnce(1);
  await reviewPage([another]);
  fireEvent.click(await screen.findByLabelText("보완 대상 전체 선택"));
  fireEvent.change(screen.getByLabelText("프로젝트/사업과제"), { target: { value: "2026년 임시총회" } });
  fireEvent.change(screen.getByLabelText("기안 생략 사유"), { target: { value: "2026년 정기총회 의결 사업비 예산 집행" } });
  fireEvent.change(screen.getByLabelText("사후결의 사유"), { target: { value: "발송 후 정산" } });
  fireEvent.change(screen.getByLabelText("증빙 미첨부 사유"), { target: { value: "거래내역 확인" } });
  const save = screen.getByRole("button", { name: "보완 저장 및 재검증" });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("기안 생략 사유를 확인해 주세요.");
  expect(preview).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("프로젝트/사업과제")).toHaveValue("2026년 임시총회");
  expect(screen.getByLabelText("보완 대상 전체 선택")).toBeChecked();
  fireEvent.click(save);
  expect(await screen.findByText(/1건을 저장했지만 상신 대상을 다시 조회하지 못했습니다/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "다시 검증" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(supplement).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
});
