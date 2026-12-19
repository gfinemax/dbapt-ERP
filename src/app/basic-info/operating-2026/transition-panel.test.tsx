import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { submitTransition } from "./actions";
import { TransitionPanel } from "./transition-panel";
import { groupChart, suggestedLine, type Overview, type Resolution } from "./model";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ submitTransition: vi.fn(async () => ({ error: null })) }));

const chart = [
  { pos: 14, section: "운영비", account: "소모품비", detail: "사무용품+소모품", amount: 2400000, code: "OPERATING-SUPPLIES", budget: "사무용품비", budgetId: "a" },
  { pos: 14, section: "운영비", account: "소모품비", detail: "사무용품+소모품", amount: 1200000, code: "OPERATING-CONSUMABLE", budget: "소모품비", budgetId: "b" },
];
const overview: Overview = {
  chart, total: 242254968, mismatch: false, meetingReached: true,
  decision: { status: "PENDING", activated_at: null, minutes_url: null, decision_no: null },
};
const row: Resolution = {
  id: "r1", number: "R-01", status: "승인완료", subject: "복사용지", amount: 33000, account: "소모품비",
  batch: false, blocked: null, suggestion: 14, stamp: "version", code: "OPERATING-CONSUMABLE",
  budget: "소모품비", budgetId: "b", banks: 1, vouchers: 1, debits: null, withdrawals: [],
};

describe("2026 operating transition", () => {
  it("combines the two budgets for display while keeping each source ID for posting", () => {
    expect(groupChart(chart)).toMatchObject([{ amount: 3600000, sources: ["사무용품비", "소모품비"] }]);
    expect(suggestedLine(row, chart)?.budgetId).toBe("b");
    expect(suggestedLine({ ...row, debits: "도서인쇄비" }, chart)).toBeUndefined();
    expect(suggestedLine({ ...row, blocked: "마감" }, chart)).toBeUndefined();
    expect(suggestedLine({ ...row, suggestion: null }, chart)).toBeUndefined();
  });
  it("never selects a meeting outcome or enables transfers for a pending plan", () => {
    render(<TransitionPanel overview={overview} rows={[row]} />);
    expect(screen.getByLabelText("의결 결과")).toHaveValue("");
    expect(screen.getByLabelText("의사록 링크")).toBeRequired();
    expect(screen.queryByText("선택 내역 최종 검토")).toBeNull();
    expect(submitTransition).not.toHaveBeenCalled();
  });
  it("keeps the decision form unavailable before the meeting date", () => {
    render(<TransitionPanel overview={{ ...overview, meetingReached: false }} rows={[]} />);
    expect(screen.queryByLabelText("의결 결과")).toBeNull();
    expect(screen.getByText(/자동으로 승인되지 않습니다/)).toBeInTheDocument();
  });
  it("shows the original split and requires separate selection", () => {
    const split = [{ id: "1", amount: 4000, budgetItem: "사무용품비", budgetId: "a" },
      { id: "2", amount: 1000, budgetItem: "소모품비", budgetId: "b" }];
    render(<TransitionPanel overview={{ ...overview, decision: { ...overview.decision, status: "APPROVED", activated_at: "2026-12-26" } }}
      rows={[{ ...row, amount: 5000, status: "승인대기", split, budgetId: null, suggestion: null }]} />);
    fireEvent.click(screen.getByText("조회된 추천 항목 선택"));
    expect(screen.getByText("선택 내역 최종 검토")).toBeDisabled();
    expect(screen.getByText("사무용품비 · 4,000원")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /배분 유지/ }));
    expect(screen.getByText("선택 내역 최종 검토")).toBeEnabled();
  });
  it("only sends reviewed changes, with the original stamp, after explicit confirmation", async () => {
    render(<TransitionPanel overview={{ ...overview, decision: { ...overview.decision, status: "APPROVED", activated_at: "2026-12-26" } }}
      rows={[row, { ...row, id: "r2", number: "R-02", blocked: "마감" }]} />);
    fireEvent.click(screen.getByText("조회된 추천 항목 선택"));
    fireEvent.click(screen.getByText("선택 내역 최종 검토"));
    expect(submitTransition).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("계정 전환 사유"), { target: { value: "계정 통합" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("선택한 1건 전환"));
    await waitFor(() => expect(submitTransition).toHaveBeenCalledWith({
      action: "TRANSFER", confirmed: true, reason: "계정 통합",
      changes: [{ id: "r1", budgetId: "b", stamp: "version", pos: 14 }],
    }));
  });
});
