import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BankDraftSubmissionPreparation, type BankDraftPreparationRow } from "./bank-draft-submission-preparation";

const prepare = vi.hoisted(() => vi.fn());
const submit = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare }));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({ requestPreparedBankDraftApprovalsAction: submit }));
beforeEach(() => { prepare.mockReset(); submit.mockReset(); });

it("previews first and applies only the eligible drafts from the verified day and versions", async () => {
  const range = { from: "2026-01-01", through: "2026-10-31" };
  const eligible: BankDraftPreparationRow = { id: "draft", number: "지결-1", date: "2026-10-01", subject: "통신비", state: "PREPARE", version: 2, updatedAt: "2026-10-02T01:00:00Z" };
  const blocked: BankDraftPreparationRow = { ...eligible, id: "blocked", number: "지결-2", state: "BUDGET_REVIEW" };
  prepare.mockResolvedValueOnce({ date: "2026-11-29", rows: [eligible, blocked], prepared: 0 })
    .mockResolvedValueOnce({ date: "2026-11-29", rows: [{ ...eligible, state: "READY" }, blocked], prepared: 1 });
  render(<BankDraftSubmissionPreparation initialRange={range} />);

  expect(screen.queryByRole("button", { name: /결재선 적용/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "준비 대상 확인" }));
  fireEvent.click(await screen.findByRole("button", { name: "1건 결재선 적용" }));
  await waitFor(() => expect(prepare).toHaveBeenNthCalledWith(2, range, [{
    id: "draft", version: 2, updatedAt: eligible.updatedAt, referenceDate: "2026-11-29",
  }]));
  expect(await screen.findByRole("link", { name: "내 작성문서 열기" })).toHaveAttribute("href", "/finance/expense-resolutions?scope=mine");
  expect(screen.getByRole("status")).toHaveTextContent("확인 필요 1건");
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
  fireEvent.click(await screen.findByRole("button", { name: "6건 일괄 승인요청" }));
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
