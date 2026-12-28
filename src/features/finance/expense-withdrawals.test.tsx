import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExpenseWithdrawals } from "./expense-withdrawals";
import { usePendingWithdrawals } from "./use-pending-withdrawals";

function Harness() {
  const pending = usePendingWithdrawals("api", [], true);
  return <ExpenseWithdrawals pending={pending} busy={false} onDraft={vi.fn()} onStart={vi.fn()} onSave={vi.fn()} onFinish={vi.fn()} />;
}

afterEach(() => vi.unstubAllGlobals());

it("keeps selections and edited subjects across server pages and empty searches", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url, options) => {
    const { page, query } = JSON.parse(options.body);
    return Response.json({ total: 26, page, filteredTotal: query ? 0 : 26, rows: query ? [] : [{
      id: String(page), description: "출금" + page, withdrawalAmount: page * 100, transactedAt: "2026-12-01T12:00:00Z",
    }] });
  }));
  render(<Harness />);
  fireEvent.click(await screen.findByLabelText("출금1 100원 출금 선택"));
  fireEvent.click(screen.getByText("다음"));
  fireEvent.click(await screen.findByLabelText("출금2 200원 출금 선택"));
  expect(screen.getByText("현재 페이지 밖 1건")).toBeInTheDocument();
  fireEvent.click(screen.getByText("선택 초안 자동작성"));
  fireEvent.change(screen.getByLabelText("초안 건명 1"), { target: { value: "수정한 내역" } });
  fireEvent.click(screen.getByText("선택 목록으로"));
  fireEvent.change(screen.getByLabelText("미결의 출금 검색"), { target: { value: "없음" } });
  expect(await screen.findByText("현재 페이지 밖 2건")).toBeInTheDocument();
  expect(screen.getByText("선택 2건 · 300원")).toBeInTheDocument();
  fireEvent.click(screen.getByText("선택 초안 자동작성"));
  expect(screen.getByLabelText("초안 건명 1")).toHaveValue("수정한 내역");
  fireEvent.click(screen.getByText("선택 목록으로"));
  fireEvent.click(screen.getByText("선택 해제"));
  expect(screen.queryByText("선택 초안 자동작성")).toBeNull();
});
