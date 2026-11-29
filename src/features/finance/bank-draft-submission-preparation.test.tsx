import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BankDraftSubmissionPreparation, type BankDraftPreparationRow } from "./bank-draft-submission-preparation";

const prepare = vi.hoisted(() => vi.fn());
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare }));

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
});
