import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ExpenseResolutionPage } from "./expense-resolution-page";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { parseExpenseResolutionListRequest } from "./expense-resolution-list";

const { preview, prepare, submit, refresh } = vi.hoisted(() => ({
  preview: vi.fn(), prepare: vi.fn(), submit: vi.fn(), refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/finance/expense-resolutions/draft-preview", () => ({ previewActionableDrafts: preview }));
vi.mock("@/app/finance/expense-authorizations/submission-preparation-actions", () => ({ prepareBankDraftSubmissionsAction: prepare }));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({ requestPreparedBankDraftApprovalsAction: submit }));

const date = "2026-10-28";
const range = { from: date, through: date };
const viewer = { active: true, display_name: "오학동", organization_id: "org", user_id: "me", permissions: ["ACCOUNTING" as const] };
const page = { ...parseExpenseResolutionListRequest({ scope: "actionable", page: "2", q: "쿠팡", month: "2026-10" }), total: 60, totalPages: 3 };
const draft = expenseResolutionFixture({
  id: "current", resolutionNo: "지결-2", actualExpenseDate: date, expenseKind: "BANK_POST_APPROVAL",
  authorization: { author_user_id: "me", steps: [], version: 1 },
});
const first = { id: "current", number: "지결-2", version: 1, updatedAt: "v1", state: "PREPARE", amount: 1000, subject: "문구", date };
const another = { ...first, id: "another", number: "지결-3", state: "READY", amount: 2000 };
const except = { ...another, id: "except", number: "지결-4" };
function openList(name = viewer.display_name) {
  render(<ExpenseResolutionPage viewer={{ ...viewer, display_name: name }} initialListPage={page}
    initialResolutions={[draft, { ...draft, id: "other", resolutionNo: "지결-1", authorization: null }]} />);
}
beforeEach(() => {
  vi.resetAllMocks();
  preview.mockResolvedValue({ groups: [{ range, date, rows: [first, another, except] }],
    skipped: [{ id: "blocked", number: "지결-5", subject: "소모품", reason: "예산 조정 필요" }] });
  prepare.mockResolvedValue({ date, rows: [{ ...first, state: "READY", version: 2, updatedAt: "v2" }, another, except] });
});

it("requires explicit confirmation and only previews checked drafts from the current page", async () => {
  openList();
  expect(screen.getByRole("button", { name: "선택 상신" })).toBeDisabled();
  expect(screen.queryByLabelText("지결-1 상신 선택")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("현재 페이지 선택"));
  expect(screen.getByLabelText("지결-2 상신 선택")).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "선택 상신 1건" }));
  const dialog = await screen.findByRole("dialog", { name: "선택 상신 확인" });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ selectedIds: ["current"] }));
  fireEvent.click(within(dialog).getByText("취소"));
  expect(prepare).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it("reviews all pages, prepares only confirmed IDs, and shows partial failures before refreshing", async () => {
  openList();
  submit.mockResolvedValue([{ id: first.id, submitted: true }, { id: another.id, submitted: false, message: "결재선 변경" }]);
  fireEvent.click(screen.getByRole("button", { name: "전체 상신" }));
  const dialog = within(await screen.findByRole("dialog", { name: "전체 상신 확인" }));
  fireEvent.click(await dialog.findByLabelText("지결-4 상신 포함"));
  expect(preview).toHaveBeenCalledExactlyOnceWith({ search: { month: "2026-10", query: "쿠팡", sort: "updated_desc" }, filters: {} });
  expect(dialog.getByText(/상신 대상 2건/)).toHaveTextContent("3,000원");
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

it("blocks repeat submission and shows uncertain outcomes if a request is interrupted", async () => {
  openList();
  submit.mockRejectedValue(new Error("timeout"));
  fireEvent.click(screen.getByRole("button", { name: "전체 상신" }));
  fireEvent.click(await screen.findByRole("button", { name: "3건 상신 실행" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("상신이 중단");
  expect(screen.getAllByText("결과 미확인")).toHaveLength(3);
  expect(screen.queryByRole("button", { name: /상신 실행/ })).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});

it("hides the batch controls from other accounting managers", () => {
  openList("다른 관리자");
  expect(screen.queryByRole("button", { name: "전체 상신" })).toBeNull();
  expect(screen.queryByLabelText("현재 페이지 선택")).toBeNull();
});

it("requires the displayed search to be applied and forwards detail filters even if this page is empty", async () => {
  openList();
  const search = screen.getByLabelText("지출결의서 검색");
  const all = screen.getByRole("button", { name: "전체 상신" });
  fireEvent.change(search, { target: { value: "새 검색" } });
  expect(all).toBeDisabled();
  fireEvent.change(search, { target: { value: "쿠팡" } });
  fireEvent.click(screen.getByLabelText("현재 페이지 선택"));
  fireEvent.click(screen.getByText("상세필터"));
  fireEvent.change(await screen.findByLabelText("거래처 필터"), { target: { value: "다른 페이지" } });
  expect(screen.getByRole("button", { name: "선택 상신" })).toBeDisabled();
  expect(all).toBeEnabled();
  fireEvent.click(all);
  await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.objectContaining({
    filters: { vendor: "다른 페이지" }, selectedIds: undefined,
  })));
  expect(submit).not.toHaveBeenCalled();
});
