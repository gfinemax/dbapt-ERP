import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BankDraftSubmissionPreparation, type BankDraftPreparationRow } from "./bank-draft-submission-preparation";

const prepare = vi.hoisted(() => vi.fn());
const submit = vi.hoisted(() => vi.fn());
const createAdjustment = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare, createBankDraftBudgetAdjustmentAction: createAdjustment }));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({ requestPreparedBankDraftApprovalsAction: submit }));
beforeEach(() => { prepare.mockReset(); submit.mockReset(); createAdjustment.mockReset(); });

it("previews first and applies only the eligible drafts from the verified day and versions", async () => {
  const range = { from: "2026-01-01", through: "2026-10-31" };
  const eligible: BankDraftPreparationRow = { id: "draft", number: "지결-1", date: "2026-10-01", subject: "통신비", state: "PREPARE", version: 2, updatedAt: "2026-10-02T01:00:00Z" };
  const blocked: BankDraftPreparationRow = { ...eligible, id: "blocked", number: "지결-2", state: "BUDGET_REVIEW" };
  prepare.mockResolvedValueOnce({ date: "2026-11-29", rows: [eligible, blocked], prepared: 0 })
    .mockResolvedValueOnce({ date: "2026-11-29", rows: [{ ...eligible, state: "READY" }, blocked], prepared: 1 });
  render(<BankDraftSubmissionPreparation initialRange={range} />);

  expect(screen.queryByRole("button", { name: "선택 건 일괄 준비" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "준비 대상 확인" }));
  const applyRoute = await screen.findByRole("button", { name: "선택 건 일괄 준비" });
  await waitFor(() => expect(applyRoute).toBeEnabled());
  fireEvent.click(applyRoute);
  await waitFor(() => expect(prepare).toHaveBeenNthCalledWith(2, range, [{
    id: "draft", version: 2, updatedAt: eligible.updatedAt, referenceDate: "2026-11-29",
  }]));
  expect(await screen.findByRole("link", { name: "내 작성문서 열기" })).toHaveAttribute("href", "/finance/expense-resolutions?scope=mine");
  expect(screen.getByRole("status")).toHaveTextContent("확인 필요 1건");
  expect(submit).not.toHaveBeenCalled();
});

it("creates a grouped budget adjustment draft with the entered authority and refreshes its status", async () => {
  const range = { from: "2026-10-01", through: "2026-10-31" };
  const shortage = {
    budgetId: "telecom", budgetName: "통신비", month: "2026-10-01", monthlyLimit: 100_000, monthlyLoad: 183_900,
    additional: 32_370, amount: 116_270, monthlyShortage: 116_270, annualShortage: 0, draftCount: 1,
    sources: [{ id: "reserve", name: "예비비", type: "RESERVE_USE" as const, monthlyAvailable: 300_000, annualAvailable: 3_600_000 }],
  };
  const initialResult = { date: "2026-12-02", prepared: 0, rows: [], shortages: [shortage] };
  prepare.mockResolvedValueOnce({ ...initialResult, shortages: [{ ...shortage, adjustmentStatus: "DRAFT", adjustmentNumber: "예변-001" }] });
  createAdjustment.mockResolvedValueOnce({ adjustmentNo: "예변-001" });
  render(<BankDraftSubmissionPreparation initialRange={range} initialResult={initialResult} />);
  expect(screen.getByText(/통신비 · 2026-10 · 부족 116,270원/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("예산변경 초안 만들기"));
  fireEvent.change(screen.getByLabelText("차감 예산"), { target: { value: "reserve" } });
  fireEvent.change(screen.getByLabelText("승인 근거"), { target: { value: "운영비 예비비 의결 1호" } });
  fireEvent.click(screen.getByRole("button", { name: "예산변경 초안 저장" }));
  expect(await screen.findByRole("link", { name: "예변-001 열기" })).toHaveAttribute("href", "/basic-info/approval#budget-adjustments");
  expect(createAdjustment).toHaveBeenCalledExactlyOnceWith(range, {
    budgetId: "telecom", month: "2026-10-01", sourceId: "reserve", amount: 116_270,
    reason: "2026-10 통신비 부족분 보강", authority: "운영비 예비비 의결 1호",
  });
  expect(submit).not.toHaveBeenCalled();
});

it("submits only ready documents in bounded groups and reports the remaining validation failure", async () => {
  const range = { from: "2026-01-01", through: "2026-10-31" };
  const date = "2026-11-29";
  const ready: BankDraftPreparationRow[] = Array.from({ length: 6 }, (_, index) => ({
    id: `draft-${index}`, number: `지결-${index}`, date: "2026-10-01", subject: "통신비",
    state: "READY", version: 2, updatedAt: "2026-11-29T00:00:00+00:00",
  }));
  const blocked = { ...ready[0], id: "blocked", state: "BUDGET_REVIEW" };
  const { id, version, updatedAt } = ready[5];
  prepare.mockResolvedValueOnce({ date, rows: [...ready, blocked], prepared: 0 })
    .mockResolvedValueOnce({ date, rows: [ready[5], blocked], prepared: 0 });
  const firstOutcomes = ready.slice(0, 5).map(row => ({ id: row.id, submitted: true }));
  let finishFirstRequest!: (value: typeof firstOutcomes) => void;
  const firstRequest = new Promise<typeof firstOutcomes>(resolve => { finishFirstRequest = resolve; });
  submit.mockReturnValueOnce(firstRequest)
    .mockResolvedValueOnce([{ id, submitted: false, message: "통장 출금일을 확인해줘." }]);
  render(<BankDraftSubmissionPreparation initialRange={range} />);

  fireEvent.click(screen.getByRole("button", { name: "준비 대상 확인" }));
  fireEvent.click(await screen.findByText("문서별 준비 상태"));
  const submitSix = await screen.findByRole("button", { name: "6건 일괄 승인요청" });
  await waitFor(() => expect(submitSix).toBeEnabled());
  fireEvent.click(submitSix);
  expect(screen.getByRole("button", { name: "일괄 승인요청 처리 중…" })).toBeDisabled();
  const progress = screen.getByText("일괄 승인요청 처리 중 · 0/6건 확인");
  expect(progress.compareDocumentPosition(screen.getByText("문서별 준비 상태")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  finishFirstRequest(firstOutcomes);
  expect(await screen.findByText("미처리 문서 1건")).toBeInTheDocument();
  expect(submit).toHaveBeenNthCalledWith(1, range, ready.slice(0, 5).map(({ id, version, updatedAt }) => ({ id, version, updatedAt, referenceDate: date })));
  expect(submit).toHaveBeenNthCalledWith(2, range, [{ id, version, updatedAt, referenceDate: date }]);
  expect(await screen.findByRole("button", { name: "1건 일괄 승인요청" })).toBeEnabled();
  expect(screen.getByText(/상신 완료 5건 · 미처리 1건/)).toBeInTheDocument();
  expect(screen.getByText(/통장 출금일을 확인해줘/)).toBeInTheDocument();
});

it("links budget review rows to editing and limits one-click preparation and submission to the preview selection", async () => {
  const range = { from: "2026-01-01", through: "2026-10-31" };
  const date = "2026-11-29";
  const first: BankDraftPreparationRow = { id: "route", number: "지결-1", date: "2026-10-01", subject: "통신비", state: "PREPARE", version: 2, updatedAt: "2026-11-29T00:00:00+00:00" };
  const ready: BankDraftPreparationRow = { ...first, id: "ready", number: "지결-2", state: "READY" };
  const budget: BankDraftPreparationRow = { ...first, id: "budget", number: "지결-3", state: "BUDGET_REVIEW" };
  const edited = { ...first, state: "READY", version: 3, updatedAt: "2026-11-29T00:01:00+00:00" };
  const previewSelection = { id: first.id, version: first.version, updatedAt: first.updatedAt, referenceDate: date };
  prepare.mockResolvedValueOnce({ date, rows: [first, ready, budget], prepared: 0 })
    .mockResolvedValueOnce({ date, rows: [edited, { ...ready, version: 4 }, { ...budget, state: "READY" }], prepared: 1 })
    .mockResolvedValueOnce({ date, rows: [budget], prepared: 0 });
  submit.mockResolvedValueOnce([{ id: first.id, submitted: true }, { id: ready.id, submitted: false, message: "문서가 바뀌었어." }]);
  render(<BankDraftSubmissionPreparation initialRange={range} />);

  fireEvent.click(screen.getByRole("button", { name: "준비 대상 확인" }));
  fireEvent.click(await screen.findByText("문서별 준비 상태"));
  fireEvent.click(screen.getByRole("button", { name: "공식 예산 확인 필요 1건" }));
  expect(screen.getByRole("link", { name: "지결-3 공식 예산 수정 (새 탭)" })).toHaveAttribute("href", "/finance/expense-resolutions?resolutionId=budget&mode=edit");
  expect(screen.queryByRole("link", { name: "지결-1 통신비" })).not.toBeInTheDocument();

  const submitTwo = screen.getByRole("button", { name: "2건 일괄 승인요청" });
  await waitFor(() => expect(submitTwo).toBeEnabled());
  fireEvent.click(submitTwo);
  expect(await screen.findByText(/상신 완료 1건 · 미처리 1건/)).toBeInTheDocument();
  expect(prepare).toHaveBeenNthCalledWith(2, range, [previewSelection]);
  expect(submit).toHaveBeenCalledExactlyOnceWith(range, [
    { ...previewSelection, version: edited.version, updatedAt: edited.updatedAt },
    { ...previewSelection, id: ready.id },
  ]);
});
