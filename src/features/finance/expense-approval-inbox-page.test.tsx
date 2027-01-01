import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { linkExpenseDebit, loadBankVoucherReview, type BankVoucherReview } from "@/app/approval/inbox/voucher-review";
import { inboxPage } from "./expense-inbox-list";
import { transitionExpenseApproval } from "./expense-approval-workflow";
import { ExpenseApprovalInboxPage } from "./expense-approval-inbox-page";
import { createSingleExpenseItem, type ManagedExpenseResolution } from "./expense-resolution-page";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { reviewEntry } from "./expense-review-queue";
import { loadReviewDocument, loadReviewQueue } from "@/app/approval/inbox/expense-review";

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/approval/inbox/voucher-review", () => ({ loadBankVoucherReview: vi.fn(), linkExpenseDebit: vi.fn() }));
vi.mock("@/app/approval/inbox/expense-review", () => ({ loadReviewQueue: vi.fn(), loadReviewDocument: vi.fn() }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(), useRouter: () => navigation,
}));

async function openClassificationPicker() {
  const label = "계정과목 · 예산 · 세부항목";
  const trigger = await screen.findByLabelText(label, { selector: "button" });
  // jsdom does not yet implement the native modal dialog methods.
  const dialog = screen.getByLabelText(label, { selector: "dialog" }) as HTMLDialogElement;
  dialog.showModal ??= () => { dialog.open = true; };
  dialog.close ??= () => { dialog.open = false; };
  fireEvent.click(trigger);
  return within(screen.getByRole("dialog", { name: label }));
}

describe("ExpenseApprovalInboxPage", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("open", vi.fn(() => null));
    vi.mocked(loadReviewQueue).mockReset().mockResolvedValue([]);
    vi.mocked(loadReviewDocument).mockReset();
    vi.mocked(linkExpenseDebit).mockReset().mockResolvedValue({ ok: true });
    vi.mocked(loadBankVoucherReview).mockReset().mockResolvedValue({ state: "unavailable" });
    const preferences = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: preferences.get.bind(preferences), setItem: preferences.set.bind(preferences) });
    navigation.replace.mockReset();
    navigation.push.mockReset();
    navigation.refresh.mockReset();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("keeps exceptions out of batch selection and records the post-payment request type", async () => {
    const rows = ["ok","bad","unknown"].map(id => expenseResolutionFixture({
      id, resolutionNo: id, totalPaymentAmount: 500, approvalStatus: "승인대기", expenseKind: "BANK_POST_APPROVAL",
      currentApprover: "안동연 최종결재", approvalLine: [{ order: 1, approver: "안동연", role: "최종결재", status: "결재대기" }],
      authorization: { author_user_id: "writer", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { order: 1, approver: "안동연", role: "최종결재" } },
      ] },
    }));
    const transition = vi.fn().mockResolvedValue({ ok: false, error: "검토 중" });
    render(<ExpenseApprovalInboxPage initialResolutions={rows} transitionApproval={transition}
      reviewPromise={Promise.resolve({ ok: { category: "정상 거래", reason: null, paid: true }, bad: { category: "소명 필요", reason: "원본 중복 연결", paid: false } })}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }}/>);
    fireEvent.click(await screen.findByRole("button", { name: "정상 거래 1건 선택" }));
    expect(screen.getByLabelText("ok 일괄 선택")).toBeChecked();
    expect(screen.getByLabelText("bad 일괄 선택")).toBeDisabled();
    expect(screen.getByLabelText("unknown 일괄 선택")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /소명 필요 1건/ }));
    expect(screen.queryByLabelText("ok 일괄 선택")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "보완 요청" }));
    fireEvent.click(screen.getByRole("button", { name: "부적정 검토" }));
    expect(screen.getByRole("button", { name: "요청 보내기" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("요청 사유"), { target: { value: "중복 확인" } });
    fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
    await waitFor(() => expect(transition).toHaveBeenCalledWith(expect.objectContaining({ resolutionId: "bad", command: "REJECT", reason: "[부적정 검토] 중복 확인" })));
  });

  it("shows the list before the official budget arrives and then opens the updated detail", async () => {
    const row = expenseResolutionFixture({ id: "pending-budget", approvalStatus: "승인대기",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    });
    let finish!: (value: Awaited<import("./expense-approval-review").InboxBudgets>) => void;
    const budgets: import("./expense-approval-review").InboxBudgets = new Promise(resolve => { finish = resolve; });
    await act(async () => {
      render(<ExpenseApprovalInboxPage initialResolutions={[row]} initialDetailId={row.id} budgets={budgets}
        viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }} />);
    });
    expect(screen.getByRole("table", { name: "결재함 목록" })).toBeVisible();
    expect(await screen.findByText("공식 예산을 확인하는 중…")).toBeVisible();
    await act(async () => {
      finish({ snapshots: { [row.id]: { ...row.budgetSnapshot, budgetCheckStatus: "주의" } } });
    });
    expect(await screen.findByRole("heading", { name: "지출결의서 상세" })).toBeVisible();
    expect(screen.getByText("예산 주의")).toBeVisible();
  });

  it("opens details from every data cell while leaving selection and rejection independent", async () => {
    const row = expenseResolutionFixture({
      id: "row-click", resolutionNo: "지결-2026-0029", approvalStatus: "승인대기",
      author: "작성자", vendorName: "거래처", actualExpenseDate: "2026-01-26", currentApprover: "조합장",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    });
    render(<ExpenseApprovalInboxPage initialResolutions={[row]}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }} />);
    const table = within(screen.getByRole("table", { name: "결재함 목록" }));
    const cells = table.getAllByRole("cell");
    expect(cells).toHaveLength(12);
    for (const cell of cells.slice(1, -1)) {
      const link = within(cell).getByRole("link");
      expect(link).toHaveAttribute("href", "/approval/inbox?type=expense&id=row-click");
      fireEvent.click(link.querySelector("span") ?? link);
      expect(await screen.findByRole("heading", { name: "지출결의서 상세" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "상세 닫기" }));
    }
    const checkbox = table.getByRole("checkbox");
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    fireEvent.click(table.getByRole("button", { name: "반려" }));
    expect(screen.getByRole("textbox", { name: "반려사유" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "지출결의서 상세" })).toBeNull();
  });

  it("restores the final viewed row after Escape and reload without adding it to batch approval", async () => {
    const rows = ["A", "B"].map(id => expenseResolutionFixture({
      id, resolutionNo: "DOC-" + id, approvalStatus: "승인대기",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    }));
    const viewer = { user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE" as const], active: true };
    const props = { initialResolutions: rows, viewer, pagination: inboxPage(rows, rows, {}) };
    window.history.replaceState(null, "", "/approval/inbox?type=expense&id=A&page=1");
    const view = render(<ExpenseApprovalInboxPage {...props} initialDetailId="A" />);
    fireEvent.click(await screen.findByRole("button", { name: "다음 결의서" }));
    const row = () => screen.getByLabelText("DOC-B 일괄 선택").closest("tr")!;
    const scroll = vi.fn();
    row().scrollIntoView = scroll;
    fireEvent.keyDown(window, { key: "Escape" });
    expect(window.location.search).toBe("?type=expense&page=1");
    expect(row()).toHaveAttribute("aria-current", "true");
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));
    expect(within(row()).getByRole("link", { name: "DOC-B" })).toHaveFocus();
    expect(screen.getByLabelText("DOC-B 일괄 선택")).not.toBeChecked();
    view.unmount();
    const restored = render(<ExpenseApprovalInboxPage {...props} />);
    await waitFor(() => expect(row()).toHaveAttribute("aria-current", "true"));
    restored.unmount();
    render(<ExpenseApprovalInboxPage {...props} viewer={{ ...viewer, organization_id: "other" }} />);
    await act(async () => { await new Promise(requestAnimationFrame); });
    expect(row()).not.toHaveAttribute("aria-current");
    window.history.replaceState(null, "", "/");
  });

  it.each([true, false])("keeps one decision bar, navigates and respects auto-advance=%s after successful approval", async (advance) => {
    const documents = ["A", "B"].map(id => expenseResolutionFixture({
      id, resolutionNo: "DOC-" + id, approvalStatus: "승인대기", evidenceFiles: [], currentApprover: "안동연 조합장",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    }));
    const transition = vi.fn().mockResolvedValueOnce({ ok: false, error: "저장 실패" })
      .mockResolvedValueOnce({ ok: true, data: transitionExpenseApproval({
        resolution: documents[0], command: "APPROVE", actorLabel: "안동연 조합장", transitionedAt: "2026-12-19 14:32",
      }) });
    render(<ExpenseApprovalInboxPage initialDetailId="A" initialResolutions={documents} transitionApproval={transition}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }} />);
    const detail = () => within(screen.getByRole("dialog", { name: "지출결의서 상세" }));
    await screen.findByRole("dialog", { name: "지출결의서 상세" });
    expect(detail().getByRole("progressbar")).toHaveAttribute("value", "1");
    expect(detail().getByRole("group", { name: "결재 처리" })).toHaveTextContent("증빙 미첨부");
    expect(detail().getByRole("button", { name: "이전 결의서" })).toBeDisabled();
    fireEvent.click(detail().getByRole("button", { name: "다음 결의서" }));
    expect(detail().getByText("DOC-B", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(detail().getByRole("button", { name: "이전 결의서" }));
    const toggle = detail().getByLabelText("승인 후 다음 문서 열기");
    expect(toggle).not.toBeChecked();
    if (advance) fireEvent.click(toggle);
    fireEvent.click(detail().getByRole("button", { name: "반려" }));
    fireEvent.click(screen.getByRole("button", { name: "증빙자료를 첨부해 주세요." }));
    expect(screen.getByLabelText("반려사유")).toHaveValue("증빙자료를 첨부해 주세요.");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    fireEvent.click(detail().getByRole("button", { name: "승인" }));
    expect(await detail().findByText("저장 실패")).toBeInTheDocument();
    expect(detail().getByText("DOC-A", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(detail().getByRole("button", { name: "승인" }));
    await waitFor(() => expect(detail().getByRole("status")).toBeInTheDocument());
    expect(detail().getByText(advance ? "DOC-B" : "DOC-A", { selector: "strong" })).toBeInTheDocument();
    if (!advance) {
      const receipt = within(detail().getByRole("group", { name: "승인 결과" }));
      expect(detail().getByText("최종 승인 완료")).toBeVisible();
      expect(receipt.getByText("안동연 조합장")).toBeVisible();
      expect(receipt.getByText("2026-12-19 14:32")).toBeVisible();
      expect(receipt.queryByText("다음 결재자")).toBeNull();
      expect(detail().queryByRole("button", { name: "승인" })).toBeNull();
      fireEvent.click(receipt.getByRole("button", { name: "다음 결의서 보기" }));
    }
    expect(detail().getByText("DOC-B", { selector: "strong" })).toBeVisible();
    expect(detail().queryByRole("group", { name: "승인 결과" })).toBeNull();
    expect(detail().getByRole("button", { name: "다음 결의서" })).toBeDisabled();
    fireEvent.click(detail().getByRole("button", { name: "상세 닫기" }));
    expect(screen.getByLabelText("DOC-B 일괄 선택").closest("tr")).toHaveAttribute("aria-current", "true");
    expect(transition).toHaveBeenCalledTimes(2);
    expect(transition).toHaveBeenLastCalledWith(expect.objectContaining({ resolutionId: "A" }));
  });

  it.each([true, false])("keeps the signed original and opens the next assignment across a page boundary (refreshed=%s)", async (refreshed) => {
    const review = { approver: "장현제", order: 1, role: "회계검토" };
    const final = { approver: "안동연", order: 2, role: "최종결재" };
    const rows = Array.from({ length: 31 }, (_, i) => expenseResolutionFixture({
      id: String(i), resolutionNo: "DOC-" + i, approvalStatus: "승인대기", currentApprover: "장현제 회계검토",
      approvalLine: [{ ...review, status: "결재대기" }, { ...final, status: "대기" }],
      approvalParticipants: [
        { name: "장현제", title: "이사", action: "회계검토", approvalOrder: 1 },
        { name: "오학동", title: "사무국장", action: "작성" },
        { name: "안동연", title: "조합장", action: "최종결재", approvalOrder: 2 },
      ],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "reviewer", legacy_step: review },
        { order: 2, approver_user_id: "chair", legacy_step: final },
      ] },
    }));
    const saved = transitionExpenseApproval({
      resolution: rows[29], command: "APPROVE", actorLabel: "장현제 회계검토", transitionedAt: "2026-12-19 14:32",
    });
    saved.history[0].actorTitle = "";
    const props = {
      viewer: { user_id: "reviewer", organization_id: "org", display_name: "장현제", permissions: ["APPROVE" as const], active: true },
      transitionApproval: vi.fn().mockResolvedValue({ ok: true, data: saved }),
      initialResolutions: rows.slice(0, 30), pagination: inboxPage(rows, rows, {}), initialDetailId: "29",
    };
    const { rerender } = render(<ExpenseApprovalInboxPage {...props} />);
    const detail = () => within(screen.getByRole("dialog", { name: "지출결의서 상세" }));
    fireEvent.click(await screen.findByRole("button", { name: "상세정보" }));
    fireEvent.click(detail().getByRole("button", { name: "승인" }));
    await screen.findByRole("group", { name: "승인 결과" });
    expect(navigation.replace).not.toHaveBeenCalled();
    if (refreshed) {
      const remaining = rows.filter(row => row.id !== "29");
      rerender(<ExpenseApprovalInboxPage {...props} initialResolutions={remaining} pagination={inboxPage(remaining, remaining, {})} />);
    }
    expect(detail().getByText("회계검토 완료")).toBeVisible();
    const receipt = within(detail().getByRole("group", { name: "승인 결과" }));
    expect(receipt.getByText("장현제 이사")).toBeVisible();
    expect(receipt.getByText("회계검토 승인")).toBeVisible();
    expect(receipt.getByText("안동연 조합장")).toBeVisible();
    expect(detail().getByText("2/3 단계 완료")).toBeVisible();
    expect(detail().getByRole("button", { name: "처리이력 1건" })).toBeVisible();
    const original = within(detail().getByRole("region", { name: "결의서 원본 보기" }));
    expect(original.getByText("장현제").closest("td")).toHaveTextContent("장현제승인회계검토12.19 14:32");
    expect(original.getByText("안동연").closest("td")).toHaveTextContent("서명란");
    fireEvent.click(receipt.getByRole("button", { name: "다음 결의서 보기" }));
    if (refreshed) {
      expect(detail().getByText("DOC-30", { selector: "strong" })).toBeVisible();
    } else {
      const target = new URL(navigation.replace.mock.calls[0][0], window.location.origin);
      expect(target.searchParams.get("page")).toBe("1");
      expect(target.searchParams.get("id")).toBe("30");
    }
  });

  it("remembers the opt-in only for the same organization and user", async () => {
    const row = expenseResolutionFixture({
      approvalStatus: "승인대기",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    });
    const viewer = { user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE" as const], active: true };
    const mount = (organization_id = "org") => render(<ExpenseApprovalInboxPage viewer={{ ...viewer, organization_id }}
      initialDetailId={row.id} initialResolutions={[row]} />);
    const toggle = () => screen.getByLabelText("승인 후 다음 문서 열기");
    const first = mount();
    fireEvent.click(await screen.findByLabelText("승인 후 다음 문서 열기"));
    first.unmount();
    const other = mount("other");
    expect(toggle()).not.toBeChecked();
    other.unmount();
    const second = mount();
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle());
    second.unmount();
    mount();
    expect(toggle()).not.toBeChecked();
  });

  it("shows linked withdrawals separately from receipts and puts approval first", async () => {
    const row = expenseResolutionFixture({
      id: "linked", approvalStatus: "승인대기", bankTransactionId: "bank-0",
      bankTransactions: Array.from({ length: 4 }, (_, i) => ({
        id: "bank-" + i, itemId: "item-" + i, amount: 1000, description: "식대", transactionDate: "2026-02-03",
      })),
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    });
    const props = { initialDetailId: row.id, viewer: { user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE" as const], active: true } };
    const { rerender } = render(<ExpenseApprovalInboxPage {...props} initialResolutions={[row]} />);
    const group = within(await screen.findByRole("group", { name: "결재 처리" }));
    expect(group.getAllByRole("button").map(button => button.textContent)).toEqual(["승인", "반려"]);
    expect(group.getByText("통장거래 4건 연결")).toBeInTheDocument();
    expect(group.getByText("영수증 미첨부")).toBeInTheDocument();
    expect(group.queryByText("증빙 미첨부")).toBeNull();
    const file = { contentType: "image/jpeg", evidenceType: "이체확인증", fileName: "transfer.jpg", fileSize: 100,
      id: "transfer", ocrData: {}, ocrStatus: "CONFIRMED" as const, storageBucket: "expense-evidence",
      storagePath: "org/transfer.jpg", uploadedAt: "2026-02-03", uploadedBy: "author" };
    rerender(<ExpenseApprovalInboxPage {...props} initialResolutions={[{ ...row, bankTransactions: [], evidenceFiles: [file] }]} />);
    expect(group.getByText("통장거래 1건 연결")).toBeInTheDocument();
    expect(group.getByText("영수증 미첨부")).toBeInTheDocument();
    expect(group.getByText("기타 증빙 1건 첨부")).toBeInTheDocument();
    rerender(<ExpenseApprovalInboxPage {...props} initialResolutions={[{ ...row, evidenceFiles: [
      { ...file, evidenceType: "영수증" }, { ...file, id: "second", ocrData: { normalizedEvidenceType: "현금영수증" } },
    ] }]} />);
    expect(group.getByText("영수증 2건 첨부")).toBeInTheDocument();
    expect(group.queryByText("영수증 미첨부")).toBeNull();
  });

  it("summarizes the budget and exposes lookup errors without a stale normal status", async () => {
    const base = expenseResolutionFixture();
    const row = { ...base, budgetSnapshot: { ...base.budgetSnapshot, currentAnnualBudgetAmount: 1200000,
      annualRemainingAmount: 322943, budgetCheckStatus: "정상" as const, budgetUsageRate: 73.1 },
      missingEvidenceReason: "첨부 대신 통장 거래 원본을 연결했습니다.",
      history: [...base.history, {
        id: "request-budget", actionAt: "2026-11-01T00:00:00Z", actionLabel: "승인요청", actionType: "REQUESTED_APPROVAL" as const,
        actorName: "작성자", actorTitle: "사무국", budgetDecision: {
          ...base.budgetSnapshot, source: "OFFICIAL_BUDGET" as const, lookupStatus: "LINKED" as const, checkedAt: "2026-11-01T00:00:00Z",
          budgetItem: "도서인쇄비", budgetPeriod: "2026-10", annualRemainingAmount: 400000,
        },
      }],
    };
    const props = { initialDetailId: row.id, initialResolutions: [row] };
    const { rerender } = render(<ExpenseApprovalInboxPage {...props} />);
    const heading = await screen.findByRole("heading", { name: "예산 판단" });
    const budget = heading.closest("details")!;
    expect(budget.open).toBe(false);
    expect(within(budget).getByText("322,943원")).toBeVisible();
    expect(within(budget).getByText("73.1%")).toBeVisible();
    fireEvent.click(heading.closest("summary")!);
    expect(within(budget).getByText("상신 당시 예산")).toBeVisible();
    expect(within(budget).getByText("2026-10 · 도서인쇄비 · 400,000원 잔액")).toBeVisible();
    const evidenceSummary = screen.getByText("지급 · 증빙");
    fireEvent.click(evidenceSummary);
    expect(within(evidenceSummary.closest("details")!).getByText("첨부 대신 통장 거래 원본을 연결했습니다.")).toBeVisible();
    expect(within(budget).getByText("연간 승인예산")).toBeVisible();
    rerender(<ExpenseApprovalInboxPage {...props} budgetDataError="조회 오류" />);
    expect(within(budget).getByText("조회 오류")).toBeVisible();
    expect(within(budget).queryByText("정상")).toBeNull();
  });

  it("limits selection to visible documents and preserves the global pending count", () => {
    const documents = Array.from({ length: 31 }, (_, i) => expenseResolutionFixture({
      id: "pending-" + i, resolutionNo: "R-" + i, approvalStatus: "승인대기",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    }));
    const pagination = inboxPage(documents, documents, { page: "2", id: documents[0].id });
    render(<ExpenseApprovalInboxPage pagination={pagination} initialResolutions={[documents[30], documents[0]]}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }}
      transitionBatchApproval={vi.fn()} />);
    expect(screen.getByText("31건")).toBeInTheDocument();
    expect(screen.queryByLabelText("R-0 일괄 선택")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이 페이지 내 결재대기 1건 선택" }));
    expect(screen.getByLabelText("R-30 일괄 선택")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "이전" }));
    expect(navigation.replace).toHaveBeenCalledWith(expect.stringContaining("page=1"), { scroll: false });
  });

  it("selects only a visible month, shows its amount and clears folded rows", () => {
    const documents = ["01", "02"].map(month => expenseResolutionFixture({
      id: month, resolutionNo: "R-" + month, approvalStatus: "승인대기", totalPaymentAmount: 3250,
      actualExpenseDate: "2026-" + month + "-01", budgetMonth: "2026-02-01",
      approvalLine: [{ order: 1, role: "조합장", approver: "안동연", status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } },
      ] },
    }));
    render(<ExpenseApprovalInboxPage embedded pagination={inboxPage(documents, documents, { view: "monthly" })} initialResolutions={documents}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }} />);
    expect(screen.getByText("예산 2026-02")).toBeVisible();
    expect(screen.queryByRole("group", { name: "일괄 결재" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "이 달 1건 선택" })[0]);
    expect(screen.getByLabelText("R-01 일괄 선택")).toBeChecked();
    expect(screen.getByLabelText("R-02 일괄 선택")).not.toBeChecked();
    expect(screen.getByRole("group", { name: "일괄 결재" })).toHaveTextContent("3,250원");
    fireEvent.click(screen.getByRole("button", { name: /2026-01 ·/ }));
    expect(screen.queryByRole("group", { name: "일괄 결재" })).toBeNull();
    expect(screen.queryByLabelText("R-01 일괄 선택")).toBeNull();
  });

  it("keeps the embedded inbox compact when only one page is available", () => {
    render(<ExpenseApprovalInboxPage embedded pagination={inboxPage([], [], {})} />);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("region", { name: "지출결의 현황" })).toBeInTheDocument();
    expect(screen.getByText("총 0건")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다음" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("해당 상태의 결의서가 없습니다.");
  });

  it("renders an empty approval inbox without sample resolutions", () => {
    render(<ExpenseApprovalInboxPage />);

    expect(screen.getByRole("heading", { name: "지출결의 승인" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "결재함 목록" })).toBeInTheDocument();
    expect(screen.queryByText(/지결-2026-01/)).not.toBeInTheDocument();
  });

  it("keeps the inbox available when the remote data source is unavailable", () => {
    render(<ExpenseApprovalInboxPage dataLoadError="지출결의 저장소에 연결하지 못했습니다." initialResolutions={[]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("지출결의 저장소에 연결하지 못했습니다.");
  });

  it("sorts by transaction date and created date while keeping missing dates last", () => {
    const resolutions = [
      expenseResolutionFixture({ id: "sort-a", resolutionNo: "지결-2026-0001", createdAt: "2026-01-02", actualExpenseDate: "2026-01-08" }),
      expenseResolutionFixture({ id: "sort-b", resolutionNo: "지결-2026-0002", createdAt: "2026-01-03", actualExpenseDate: "2026-01-05" }),
      expenseResolutionFixture({ id: "sort-c", resolutionNo: "지결-2026-0003", createdAt: "2026-01-01", actualExpenseDate: undefined }),
    ];
    render(<ExpenseApprovalInboxPage initialResolutions={resolutions} />);
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    const visibleResolutionNos = () => Array.from(screen.getByRole("table", { name: "결재함 목록" }).querySelectorAll("tbody tr"))
      .map((row) => within(row as HTMLElement).getByText(/지결-2026-/).textContent);

    expect(visibleResolutionNos()).toEqual(["지결-2026-0002", "지결-2026-0001", "지결-2026-0003"]);
    expect(screen.getByRole("columnheader", { name: /거래일/ })).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(screen.getByRole("button", { name: "거래일 정렬" }));
    expect(visibleResolutionNos()).toEqual(["지결-2026-0001", "지결-2026-0002", "지결-2026-0003"]);
    expect(screen.getByRole("columnheader", { name: /거래일/ })).toHaveAttribute("aria-sort", "descending");

    fireEvent.click(screen.getByRole("button", { name: "거래일 정렬" }));
    expect(visibleResolutionNos()).toEqual(["지결-2026-0002", "지결-2026-0001", "지결-2026-0003"]);

    fireEvent.click(screen.getByRole("button", { name: "작성일 정렬" }));
    expect(visibleResolutionNos()).toEqual(["지결-2026-0002", "지결-2026-0001", "지결-2026-0003"]);
    expect(screen.getByRole("columnheader", { name: /작성일/ })).toHaveAttribute("aria-sort", "descending");
  });

  it("opens the shared A4 preview from both print menu actions", async () => {
    await Promise.all([import("./expense-resolution-detail-modal"), import("./expense-resolution-print-preview")]);
    const resolution = expenseResolutionFixture({
      id: "print-test",
      resolutionNo: "지결-2026-0033",
      subject: "1월 업무식대",
      vendorName: "옛골식당",
    });
    render(<ExpenseApprovalInboxPage initialDetailId={resolution.id} initialResolutions={[resolution]} />);

    const paper = await screen.findByRole("region", { name: "결의서 원본 보기" });
    expect(within(paper).getByText("핵심 결의정보")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "확대" }));
    expect(screen.getByRole("button", { name: "너비 맞춤" })).toHaveTextContent("125%");
    fireEvent.click(screen.getByRole("button", { name: "전체보기" }));
    fireEvent.click(screen.getByRole("button", { name: "결재창 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "상세정보" }));
    expect(screen.queryByRole("region", { name: "결의서 원본 보기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "결의서 원본" }));
    fireEvent.click(screen.getByRole("button", { name: "인쇄하기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "A4 출력 미리보기" }));
    expect(await screen.findByRole("dialog", { name: "지출결의서 출력 미리보기" })).toBeInTheDocument();
    expect(screen.queryByText(/처리이력 · 지결-/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "출력 미리보기 닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "인쇄하기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "결의서 + 증빙 + 처리이력" }));
    expect(await screen.findByText("처리이력 · 지결-2026-0033")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "출력 미리보기 닫기" }));

    fireEvent.click(screen.getByRole("button", { name: "인쇄하기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "보관용 PDF 생성" }));
    expect(await screen.findByRole("dialog", { name: "지출결의서 출력 미리보기" })).toBeInTheDocument();
  });

  it("opens an editable draft in the shared resolution form for an administrator", async () => {
    const resolution = expenseResolutionFixture({ id: "editable-draft", resolutionNo: "지결-2026-0255" });
    render(<ExpenseApprovalInboxPage
      initialDetailId={resolution.id}
      initialResolutions={[resolution]}
      viewer={{ active: true, display_name: "관리자", organization_id: "org", permissions: ["ADMIN"], user_id: "admin" }}
    />);

    expect(await screen.findByRole("link", { name: "수정" })).toHaveAttribute(
      "href",
      "/finance/expense-resolutions?resolutionId=editable-draft&mode=edit",
    );
  });

  it.each([false, true])("separates review and full edit actions and confirms before navigating (mobile=%s)", async mobile => {
    vi.stubGlobal("matchMedia", () => ({ matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const row = expenseResolutionFixture({
      id: "review-158", resolutionNo: "지결-2026-0158", approvalStatus: "승인대기", currentApprover: "검토자 회계검토",
      approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "writer", version: 2, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
    });
    const amend = vi.fn();
    const transition = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]}
      amendAccountingReview={amend} transitionApproval={transition}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["ADMIN"], user_id: "검토자" }} />);
    const group = await screen.findByRole("group", { name: "결재 처리" });
    expect(within(group).getAllByRole("button").map(button => button.textContent)).toEqual(["결의서 보완", "승인", "반려"]);
    const inspector = screen.getByLabelText("결재 및 예산 판단");
    expect(inspector.contains(group)).toBe(!mobile);
    const edit = within(inspector).getByRole("button", { name: "전체 수정 후 재요청" });
    expect(within(inspector).getByText("연결정보").compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(edit);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/지결-2026-0158[\s\S]*저장하면.*초기화.*작성중/));
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.click(edit);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/finance/expense-resolutions?resolutionId=review-158&mode=edit");
    expect(amend).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  async function openReviewQueue(child?: Window, evidenceFiles?: ManagedExpenseResolution["evidenceFiles"]) {
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const rows = ["첫 거래처", "내용 확인됨", "페이지 밖"].map((vendorName, index) => expenseResolutionFixture({
      id: "row-" + index, resolutionNo: "지결-" + index, approvalStatus: "승인대기", actualExpenseDate: "2026-09-01",
      evidenceFiles: index === 0 ? evidenceFiles : [],
      vendorName, subject: index === 1 ? "직접 작성한 건명" : `2026-09-01 ${vendorName} 사후결의`,
      expenseKind: "BANK_POST_APPROVAL", currentApprover: "검토자 회계검토",
      approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "author", version: index + 1, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
    }));
    vi.mocked(loadReviewQueue).mockResolvedValue(rows.map(reviewEntry));
    vi.mocked(loadReviewDocument).mockImplementation(async id => rows.find(row => row.id === id)!);
    const amend = vi.fn().mockResolvedValue({ ...rows[0], subject: "서류 구입" });
    const transition = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={rows[0].id} initialResolutions={[rows[0]]}
      amendAccountingReview={amend} transitionApproval={transition}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["APPROVE"], user_id: "검토자" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "결의서 보완" }));
    const editor = within(within(child?.document.body ?? document.body).getByRole("dialog", { name: "지출결의서 보완" }));
    await editor.findByRole("button", { name: "검토 목록 열기" });
    return { editor, amend, transition };
  }

  it("keeps the original in the ERP and saves from a separate window without approving", async () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const popup = frame.contentWindow!;
    const focus = vi.spyOn(popup, "focus").mockImplementation(() => {});
    const close = vi.spyOn(popup, "close").mockImplementation(() => {});
    vi.mocked(window.open).mockReturnValueOnce(popup);
    try {
      const { editor, amend, transition } = await openReviewQueue(popup);
      expect(window.open).toHaveBeenCalledExactlyOnceWith("about:blank", "_blank", expect.stringContaining("popup,width=660,height=480,resizable=yes"));
      expect(screen.getByRole("dialog", { name: "결의서 원본" })).toHaveTextContent("지결-0");
      expect(screen.queryByRole("textbox", { name: "건명" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "보완 창 보기" }));
      expect(focus).toHaveBeenCalledTimes(2);
      fireEvent.click(editor.getByLabelText("저장 후 다음 건 열기"));
      fireEvent.change(editor.getByLabelText("건명"), { target: { value: "서류 구입" } });
      fireEvent.change(editor.getByLabelText("보완 사유"), { target: { value: "영수증 확인" } });
      fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
      fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
      await screen.findByRole("button", { name: "결의서 보완" });
      expect(close).toHaveBeenCalledOnce();
      expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "row-0", patch: { subject: "서류 구입" } }));
      expect(transition).not.toHaveBeenCalled();
    } finally {
      frame.remove();
    }
  });

  it("opens the receipt picker and saves the selected file only after confirmation", async () => {
    const { editor, amend, transition } = await openReviewQueue();
    const input = editor.getByLabelText("영수증 파일") as HTMLInputElement;
    const picker = vi.spyOn(input, "click");
    fireEvent.click(editor.getByRole("button", { name: "영수증 미첨부" }));
    expect(picker).toHaveBeenCalledOnce();
    const file = new File(["%PDF-1.7"], "영수증.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [new File(["text"], "test.txt", { type: "text/plain" })] } });
    expect(editor.getByRole("alert")).toHaveTextContent("PDF");
    fireEvent.change(editor.getByLabelText("영수증 미첨부 사유"), { target: { value: "통장 내역 대체" } });
    fireEvent.change(input, { target: { files: [file] } });
    expect(editor.getByText("첨부 예정 · 영수증.pdf")).toBeVisible();
    expect(editor.getByLabelText("영수증 미첨부 사유")).toBeDisabled();
    fireEvent.click(editor.getByRole("button", { name: "선택 취소" }));
    expect(editor.getByLabelText("영수증 미첨부 사유")).toHaveValue("통장 내역 대체");
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    expect(editor.getByText("영수증.pdf")).toBeVisible();
    expect(amend).not.toHaveBeenCalled();
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    await editor.findByDisplayValue("페이지 밖");
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: "row-0", reason: "영수증 첨부", patch: {},
    }));
    expect(amend.mock.calls[0][0].receipt.get("file").name).toBe("영수증.pdf");
    expect(editor.queryByText(/첨부 예정/)).toBeNull();
    expect(transition).not.toHaveBeenCalled();
  });

  it("removes only the selected review receipt after preview and allows undo", async () => {
    const file = { contentType: "image/jpeg", evidenceType: "영수증", fileName: "식대.jpg", fileSize: 100,
      id: "a".repeat(64), ocrData: {}, ocrStatus: "REVIEW_REQUIRED" as const, storageBucket: "expense-evidence",
      storagePath: "org/receipt.jpg", uploadedAt: "2026-09-01", uploadedBy: "검토자" };
    const { editor, amend, transition } = await openReviewQueue(undefined, [
      file, { ...file, id: "b".repeat(64), fileName: "커피.jpg" },
      { ...file, id: "original", fileName: "원본.jpg" },
      { ...file, id: "c".repeat(64), fileName: "이체.jpg", evidenceType: "이체확인증" },
    ]);
    expect(editor.queryByRole("button", { name: /원본.jpg|이체.jpg/ })).toBeNull();
    const remove = editor.getByRole("button", { name: "식대.jpg 삭제" });
    fireEvent.click(remove);
    expect(editor.getByLabelText("보완 사유")).toHaveValue("영수증 삭제");
    fireEvent.click(editor.getByRole("button", { name: "식대.jpg 삭제 취소" }));
    expect(editor.getByLabelText("보완 사유")).toHaveValue("");
    fireEvent.change(editor.getByLabelText("보완 사유"), { target: { value: "중복 첨부" } });
    fireEvent.click(remove);
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    expect(editor.getByText("결의서에서 삭제")).toBeVisible();
    expect(amend).not.toHaveBeenCalled();
    fireEvent.click(editor.getByRole("button", { name: "다시 수정" }));
    expect(editor.getByRole("button", { name: "식대.jpg 삭제 취소" })).toBeVisible();
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    await editor.findByDisplayValue("페이지 밖");
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: "row-0", reason: "중복 첨부", patch: { removeReceiptIds: [file.id] },
    }));
    expect(editor.getByLabelText("보완 사유")).toHaveValue("");
    expect(transition).not.toHaveBeenCalled();
  });

  it("previews and saves just the missing receipt reason without carrying it to the next document", async () => {
    const { editor, amend, transition } = await openReviewQueue();
    const field = editor.getByLabelText("영수증 미첨부 사유");
    const missingEvidenceReason = "영수증 분실로 계좌이체 내역 확인";
    fireEvent.change(field, { target: { value: " " + missingEvidenceReason + " " } });
    fireEvent.change(editor.getByLabelText("보완 사유"), { target: { value: "증빙 사유 추가" } });
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    expect(editor.getByText(missingEvidenceReason)).toBeVisible();
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    await editor.findByDisplayValue("페이지 밖");
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: "row-0", reason: "증빙 사유 추가", patch: { missingEvidenceReason },
    }));
    expect(editor.getByLabelText("영수증 미첨부 사유")).toHaveValue("");
    expect(transition).not.toHaveBeenCalled();
  });

  it("moves the review window within the viewport without losing edits or dragging toolbar buttons", async () => {
    const { editor, amend, transition } = await openReviewQueue();
    const dialog = screen.getByRole("dialog", { name: "지출결의서 보완" });
    const title = editor.getByRole("heading", { name: "지출결의서 보완" });
    const header = title.closest("header")!;
    header.setPointerCapture = vi.fn();
    dialog.getBoundingClientRect = () => new DOMRect(100, 80, 1000, 740);
    const width = vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1200);
    const height = vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(900);
    const pointer = { pointerId: 3, isPrimary: true, button: 0, clientX: 150, clientY: 100 };
    try {
      fireEvent.change(editor.getByLabelText("건명"), { target: { value: "보완 중인 건명" } });
      fireEvent.pointerDown(editor.getByRole("button", { name: "보완 닫기" }), pointer);
      expect(header.setPointerCapture).not.toHaveBeenCalled();
      fireEvent.pointerDown(title, pointer);
      expect(header.setPointerCapture).toHaveBeenCalledWith(3);
      fireEvent.pointerMove(header, { ...pointer, clientX: 200, clientY: 75 });
      expect(dialog.style.translate).toBe("50px -25px");
      fireEvent.pointerMove(header, { ...pointer, clientX: -100, clientY: 950 });
      expect(dialog.style.translate).toBe("-100px 80px");
      fireEvent.lostPointerCapture(header, pointer);
      fireEvent.pointerMove(header, pointer);
      expect(dialog.style.translate).toBe("-100px 80px");
      fireEvent.doubleClick(title);
      expect(dialog.style.translate).toBe("");
      fireEvent.keyDown(title, { key: "ArrowRight" });
      expect(dialog.style.translate).toBe("24px 0px");
      fireEvent.keyDown(title, { key: "Home" });
      expect(dialog.style.translate).toBe("");
      fireEvent.keyDown(title, { key: "ArrowDown" });
      fireEvent(window, new Event("resize"));
      expect(dialog.style.translate).toBe("");
      expect(editor.getByLabelText("건명")).toHaveValue("보완 중인 건명");
      expect(amend).not.toHaveBeenCalled();
      expect(transition).not.toHaveBeenCalled();
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it("filters the review queue across pages and protects an unsaved document", async () => {
    const { editor, amend } = await openReviewQueue();
    expect(editor.queryByRole("complementary", { name: "검토 대기 목록" })).toBeNull();
    fireEvent.change(editor.getByLabelText("건명"), { target: { value: "아직 수정 중" } });
    fireEvent.click(editor.getByRole("button", { name: "검토 목록 열기" }));
    expect(editor.queryByRole("button", { name: /내용 확인됨/ })).toBeNull();
    fireEvent.click(editor.getByRole("button", { name: "전체" }));
    expect(editor.getByRole("button", { name: /내용 확인됨/ })).toBeVisible();
    fireEvent.change(editor.getByLabelText("거래처 검색"), { target: { value: "페이지밖" } });
    expect(editor.queryByRole("button", { name: /첫 거래처/ })).toBeNull();
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirm);
    fireEvent.click(editor.getByRole("button", { name: /페이지 밖/ }));
    fireEvent.click(editor.getByRole("button", { name: "검토 목록 닫기" }));
    fireEvent.click(editor.getByRole("button", { name: "취소" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(loadReviewDocument).not.toHaveBeenCalled();
    expect(editor.getByLabelText("건명")).toHaveValue("아직 수정 중");
    confirm.mockReturnValue(true);
    fireEvent.click(editor.getByRole("button", { name: "검토 목록 열기" }));
    fireEvent.click(editor.getByRole("button", { name: /페이지 밖/ }));
    await editor.findByDisplayValue("페이지 밖");
    expect(amend).not.toHaveBeenCalled();
  });

  it("advances only after successful review save, without approving or carrying fields over", async () => {
    const { editor, amend, transition } = await openReviewQueue();
    amend.mockRejectedValueOnce(new Error("저장 실패"));
    fireEvent.change(editor.getByLabelText("건명"), { target: { value: "서류 구입" } });
    fireEvent.change(editor.getByLabelText("보완 사유"), { target: { value: "영수증 확인" } });
    fireEvent.click(editor.getByRole("button", { name: "거래 내용 확인 후 수정" }));
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    await editor.findByText("저장 실패");
    expect(loadReviewDocument).not.toHaveBeenCalled();
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    await editor.findByDisplayValue("페이지 밖");
    expect(amend).toHaveBeenLastCalledWith(expect.objectContaining({ id: "row-0", revision: 1,
      reason: "영수증 확인 · 거래 내용 확인 후 수정", patch: { subject: "서류 구입" } }));
    expect(loadReviewDocument).toHaveBeenCalledExactlyOnceWith("row-2");
    expect(editor.getByLabelText("보완 사유")).toHaveValue("");
    expect(transition).not.toHaveBeenCalled();
  });

  it.each([true, false])("does not replay a saved amendment when next is unavailable (advance=%s)", async advance => {
    const { editor, amend } = await openReviewQueue();
    vi.mocked(loadReviewDocument).mockRejectedValueOnce(new Error("권한 변경"));
    if (!advance) fireEvent.click(editor.getByLabelText("저장 후 다음 건 열기"));
    fireEvent.change(editor.getByLabelText("건명"), { target: { value: "서류 구입" } });
    fireEvent.click(editor.getByRole("button", { name: "거래 내용 확인 후 수정" }));
    fireEvent.click(editor.getByRole("button", { name: "변경 내용 확인" }));
    fireEvent.click(editor.getByRole("button", { name: "보완 저장" }));
    if (advance) {
      await editor.findByText(/저장은 완료됐지만 다음 결의서/);
      expect(editor.queryByRole("button", { name: "보완 저장" })).toBeNull();
      expect(editor.getByLabelText("건명")).toHaveValue("서류 구입");
    } else {
      await screen.findByRole("button", { name: "결의서 보완" });
      expect(loadReviewDocument).not.toHaveBeenCalled();
    }
    expect(amend).toHaveBeenCalledOnce();
  });

  it("shows only the merchant in the original, A4 preview and review form without saving it", async () => {
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const subject = "2026-09-01 지에스25 뉴대방등용 사후결의";
    const displayedSubject = "지에스25 뉴대방등용";
    const reason = "2026-09-01 조합 운영계좌에서 지급된 지에스25 뉴대방등용 거래를 개별 사후결의함.";
    const row = expenseResolutionFixture({
      id: "er_2026_0174", resolutionNo: "지결-2026-0174", vendorName: "지에스25 뉴대방등용",
      subject, reason, actualExpenseDate: "2026-09-01", totalPaymentAmount: 24000, paymentMethod: "계좌이체",
      budgetItem: "복리후생비", evidenceFiles: [],
      expenseKind: "BANK_POST_APPROVAL", resolutionType: "SINGLE", approvalStatus: "승인대기",
      accountAllocations: [{ id: "a", description: reason, amount: "24000", accountTitle: "복리후생비(식대)", budgetItem: "복리후생비" }],
      currentApprover: "검토자 회계검토", approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "writer", version: 2, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
    });
    const amend = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} amendAccountingReview={amend}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["ADMIN"], user_id: "검토자" }} />);
    const paper = await screen.findByRole("region", { name: "결의서 원본 보기" });
    expect(within(paper).getByText("건명").nextElementSibling?.textContent).toBe(displayedSubject);
    expect(paper).not.toHaveTextContent(subject);
    fireEvent.click(screen.getByRole("button", { name: "인쇄하기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "A4 출력 미리보기" }));
    const preview = await screen.findByRole("dialog", { name: "지출결의서 출력 미리보기" });
    expect(within(preview).getByText("건명").nextElementSibling?.textContent).toBe(displayedSubject);
    fireEvent.click(screen.getByRole("button", { name: "출력 미리보기 닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "결의서 보완" }));
    expect(screen.getByRole("textbox", { name: "건명" })).toHaveValue(displayedSubject);
    const source = screen.getByRole("region", { name: "출금 원본" });
    for (const value of ["24,000원", "2026-09-01", "지에스25 뉴대방등용", "계좌이체", "복리후생비(식대)", "영수증 미첨부"]) {
      expect(source).toHaveTextContent(value);
    }
    expect(within(source).queryByRole("textbox")).toBeNull();
    expect(within(screen.getByRole("region", { name: "보완 내용" })).getByLabelText("보완 사유")).toBeRequired();
    expect(screen.getByTitle(/저장된 건명은 자동 생성되었습니다/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("보완 사유"), { target: { value: "영수증 요청" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    expect(screen.getByText("변경된 항목이 없어.")).toBeVisible();
    expect(amend).not.toHaveBeenCalled();
    amend.mockResolvedValue({ ...row, memo: "증빙 요청" });
    fireEvent.change(screen.getByLabelText("내부메모"), { target: { value: "증빙 요청" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "보완 저장" })); });
    expect(amend.mock.calls[0][0].patch).toEqual({ memo: "증빙 요청" });
  });

  it("corrects the actual two-withdrawal postage document and prints the saved budget without approving", async () => {
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const banks = [
      { id: "first", itemId: "a", name: "통신비", amount: 63720, transactionDate: "2026-08-03", status: "CONFIRMED", stamp: "1" },
      { id: "second", itemId: "b", name: "통신비", amount: 7240, transactionDate: "2026-08-07", status: "CONFIRMED", stamp: "2" },
    ];
    const row = expenseResolutionFixture({
      approvalStatus: "승인대기", currentApprover: "검토자 회계검토", expenseKind: "BANK_POST_APPROVAL",
      approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "author", version: 2, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
      resolutionNo: "지결-2026-0115", operatingAccount: "도서인쇄비", vendorName: "우정사업본부(우체국)",
      subject: "2026년 8월 우체국 통신비 일괄 사후 지출결의", reason: "우정사업본부(우체국) 통신비 2건",
      operationExpenseDetail: "통신비", budgetItem: "제세공과금>통신비", totalPaymentAmount: 70960, resolutionType: "BATCH", representativeAccountTitle: "통신비",
      expenseItems: banks.map((bank, i) => ({ id: bank.itemId, itemNo: i + 1, itemTitle: bank.transactionDate + " 우정사업본부(우체국) 통신비",
        bankTransactionId: bank.id, totalAmount: bank.amount, accountTitle: "통신비", businessPurpose: "우체국 통신비",
        expenseDate: bank.transactionDate, vendorName: "우정사업본부(우체국)", budgetItem: "통신비", description: bank.transactionDate + " 통신비 원본 연결", memo: "",
        actualSpender: "", currentRequestAmount: bank.amount, supplyAmount: String(bank.amount), vatAmount: "0",
        allocatedBudget: 0, budgetStatus: "NORMAL", executedAmount: 0, remainingBudget: 0, overBudgetAmount: 0,
        overBudgetReason: "", evidenceFileName: "", evidenceKind: "NONE", evidenceStatus: "NONE", evidenceType: "",
        expenseType: "기타", paymentMethod: "계좌이체", paymentStatus: "지급전",
      })),
    });
    const classification = { accountId: "print", budgetId: "post", detailId: "mail" };
    const options = { banks, options: [{ ...classification, accountName: "도서인쇄비", budgetName: "일반운영비>도서인쇄비", detailName: "인쇄·우편비" }] };
    const amend = vi.fn(async ({ patch }) => ({
      ...row, operatingAccount: undefined, subject: patch.subject, reason: patch.reason,
      budgetItem: options.options[0].budgetName, expenseDetailId: classification.detailId,
      operationExpenseDetail: options.options[0].detailName, representativeAccountTitle: "도서인쇄비",
      expenseItems: row.expenseItems.map(item => ({ ...item, itemTitle: patch.itemNames[item.id],
        businessPurpose: patch.itemPurposes[item.id], description: item.expenseDate + " 우편발송비 원본 연결",
        budgetItem: options.options[0].budgetName, accountTitle: "도서인쇄비" })),
    }));
    const transition = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} amendAccountingReview={amend}
      transitionApproval={transition} loadAccountingReviewOptions={async () => options}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["ADMIN"], user_id: "검토자" }} />);
    expect(await screen.findByRole("region", { name: "결의서 원본 보기" })).toHaveTextContent("통신비");
    fireEvent.click(screen.getByRole("button", { name: "도서인쇄비로 보완" }));
    expect(await screen.findByText("2행 내역")).toBeVisible();
    expect(amend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "보완 저장" }));
    const paper = await screen.findByRole("region", { name: "결의서 원본 보기" });
    expect(paper).toHaveTextContent("도서인쇄비(인쇄·우편비)");
    expect(paper).toHaveTextContent("우편발송비 원본 연결");
    expect(paper).not.toHaveTextContent("통신비");
    expect(paper).toHaveTextContent("70,960");
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: 2, patch: {
      classification, banks, postage: true, subject: "2026년 8월 우체국 우편발송비 일괄 사후 지출결의",
      reason: "우정사업본부(우체국) 우편발송비 2건", itemPurposes: { a: "우체국 우편발송비", b: "우체국 우편발송비" },
      itemNames: { a: "2026-08-03 우정사업본부(우체국) 우편발송비", b: "2026-08-07 우정사업본부(우체국) 우편발송비" },
    } }));
    expect(transition).not.toHaveBeenCalled();
  });

  it("reviews all withdrawals together and sends the complete snapshot without approving", async () => {
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const banks = [
      { id: "first", itemId: "a", name: "통신비", amount: 63720, transactionDate: "2026-08-03", status: "CONFIRMED", stamp: "1" },
      { id: "second", itemId: "b", name: "통신비", amount: 7240, transactionDate: "2026-08-07", status: "CONFIRMED", stamp: "2" },
    ];
    const row = expenseResolutionFixture({
      approvalStatus: "승인대기", currentApprover: "검토자 회계검토", expenseKind: "BANK_POST_APPROVAL",
      approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "author", version: 2, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
      totalPaymentAmount: 70960, resolutionType: "BATCH", representativeAccountTitle: "통신비",
      expenseItems: banks.map((bank, i) => ({ id: bank.itemId, itemNo: i + 1, itemTitle: "우편 발송",
        bankTransactionId: bank.id, totalAmount: bank.amount, accountTitle: "통신비", businessPurpose: "우편 발송",
        expenseDate: bank.transactionDate, vendorName: "우체국", budgetItem: "통신비", description: "", memo: "",
        actualSpender: "", currentRequestAmount: bank.amount, supplyAmount: String(bank.amount), vatAmount: "0",
        allocatedBudget: 0, budgetStatus: "NORMAL", executedAmount: 0, remainingBudget: 0, overBudgetAmount: 0,
        overBudgetReason: "", evidenceFileName: "", evidenceKind: "NONE", evidenceStatus: "NONE", evidenceType: "",
        expenseType: "기타", paymentMethod: "계좌이체", paymentStatus: "지급전",
      })),
    });
    const classification = { accountId: "print", budgetId: "post", detailId: "mail" };
    const options = { banks, options: [{ ...classification, accountName: "도서인쇄비", budgetName: "운영비", detailName: "인쇄·우편비" }] };
    const amend = vi.fn().mockResolvedValue(row);
    const transition = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} amendAccountingReview={amend}
      transitionApproval={transition} loadAccountingReviewOptions={async () => options}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["ADMIN"], user_id: "검토자" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "결의서 보완" }));
    expect(await screen.findByText(/연결된 출금 2건 · 합계 70,960원/)).toBeVisible();
    fireEvent.click((await openClassificationPicker()).getByRole("button", { name: /도서인쇄비.*인쇄·우편비/ }));
    fireEvent.change(screen.getByLabelText("보완 사유"), { target: { value: "영수증 확인" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    expect(screen.getByText("출금 1 · 2026-08-03 · 63,720원")).toBeVisible();
    expect(screen.getByText("출금 2 · 2026-08-07 · 7,240원")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "보완 저장" }));
    expect(await screen.findByText(/연결된 출금 2건을 함께 저장/)).toBeVisible();
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: 2, patch: { classification, banks } }));
    expect(transition).not.toHaveBeenCalled();
  });

  it("previews a fuel classification on this withdrawal only and respects manual item names", async () => {
    const steps = [{ order: 1, role: "회계검토", approver: "검토자" }, { order: 2, role: "최종결재", approver: "최종" }];
    const row = expenseResolutionFixture({
      approvalStatus: "승인대기", currentApprover: "검토자 회계검토", expenseKind: "BANK_POST_APPROVAL",
      approvalLine: [{ ...steps[0], status: "결재대기" }, { ...steps[1], status: "대기" }],
      authorization: { author_user_id: "author", version: 2, steps: steps.map(step => ({
        order: step.order, approver_user_id: step.approver, legacy_step: step,
      })) },
      totalPaymentAmount: 70000, bankTransactionId: "tx", vendorName: "대청에너지", representativeAccountTitle: "수도광열비",
      singleItems: [createSingleExpenseItem({ id: "it", itemName: "여비교통비 / 대청에너지", unitPrice: "70000" })],
    });
    const bank = { id: "tx", name: "수도광열비", accountId: "utilities", amount: 70000, status: "CONFIRMED", stamp: "1" };
    const classification = { accountId: "fuel", budgetId: "travel", detailId: "transport" };
    const options = { bank, options: [{ ...classification, accountName: "여비교통비(주유)",
      budgetName: "제세공과금>여비교통비", detailName: "여비·교통·주차비" },
      { ...classification, accountId: "parent", accountName: "여비교통비", budgetName: "제세공과금>여비교통비", detailName: "여비·교통·주차비" }] };
    const amend = vi.fn().mockResolvedValue(row);
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} amendAccountingReview={amend}
      loadAccountingReviewOptions={async () => options}
      viewer={{ active: true, organization_id: "org", display_name: "검토자", permissions: ["ADMIN"], user_id: "검토자" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "결의서 보완" }));
    expect(await screen.findByText("분류 변경")).toBeVisible();
    const picker = await openClassificationPicker();
    expect(picker.getByRole("button", { name: /기존 분류 유지/, pressed: true })).toBeVisible();
    expect(picker.getByRole("button", { name: /^여비교통비 제세공과금/ })).toBeVisible();
    fireEvent.click(picker.getByRole("button", { name: /여비교통비\(주유\).*여비·교통·주차비/ }));
    expect(screen.queryByRole("dialog", { name: "계정과목 · 예산 · 세부항목" })).toBeNull();
    const name = screen.getByLabelText("1행 품목명");
    expect(name).toHaveValue("여비교통비(주유) / 대청에너지");
    expect(screen.getByText("변경 예정").parentElement).toHaveTextContent("여비교통비(주유)");
    expect(screen.getByText(/연결된 출금 1건만 반영/)).toHaveTextContent("70,000원");
    fireEvent.change(screen.getByLabelText("보완 사유"), { target: { value: "주유 영수증 확인" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    expect(screen.getByText("통장 계정 · 최종 승인 시 전표 차변")).toBeVisible();
    expect(amend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "다시 수정" }));
    const reopened = await openClassificationPicker();
    expect(reopened.getByRole("button", { name: /여비교통비\(주유\)/, pressed: true })).toBeVisible();
    fireEvent.click(reopened.getByRole("button", { name: "닫기" }));
    expect(name).toHaveValue("여비교통비(주유) / 대청에너지");
    fireEvent.click((await openClassificationPicker()).getByRole("button", { name: /기존 분류 유지/ }));
    expect(name).toHaveValue("여비교통비 / 대청에너지");
    fireEvent.change(name, { target: { value: "업무 차량 주유" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    expect(screen.getByText(/품목명을 바꿔도/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "다시 수정" }));
    fireEvent.click((await openClassificationPicker()).getByRole("button", { name: /여비교통비\(주유\)/ }));
    expect(name).toHaveValue("업무 차량 주유");
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "보완 저장" })); });
    expect(amend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      revision: 2, patch: { classification, bank, itemNames: { it: "업무 차량 주유" } },
    }));
    expect(linkExpenseDebit).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(2999); });
    expect(screen.getByText(/연결된 출금 1건을 함께 저장/)).toBeVisible();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByText(/연결된 출금 1건을 함께 저장/)).toBeNull();
    expect(screen.getByRole("button", { name: "결의서 보완" })).toBeVisible();
  });

  it("lets the current reviewer amend classification without advancing approval", async () => {
    const reviewStep = { approver: "장현제", order: 1, role: "회계검토" };
    const finalStep = { approver: "안동연", order: 2, role: "최종결재" };
    const authorization = { author_user_id: "author", version: 2, steps: [
      { order: 1, approver_user_id: "reviewer", legacy_step: reviewStep },
      { order: 2, approver_user_id: "final", legacy_step: finalStep },
    ] };
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인대기", currentApprover: "장현제 회계검토", authorization,
      approvalLine: [{ ...reviewStep, status: "결재대기" }, { ...finalStep, status: "대기" }],
    });
    const supplies = { accountId: "account", accountName: "소모품비", budgetId: "budget", budgetName: "운영비", detailId: "detail", detailName: "사무용품" };
    const other = { ...supplies, budgetId: "other", budgetName: "일반운영비>소모품비", detailId: "it", detailName: "전산사용료" };
    const options = { options: [other, other, supplies] };
    const loadOptions = vi.fn().mockResolvedValue(options);
    const amend = vi.fn().mockResolvedValue({ ...resolution, budgetId: "budget", authorization: { ...authorization, version: 3 } });
    const transition = vi.fn().mockResolvedValue({ ok: true, data: resolution });
    const reviewer = { active: true, organization_id: "org", display_name: "장현제", permissions: ["APPROVE" as const], user_id: "reviewer" };
    const props = { initialDetailId: resolution.id, initialResolutions: [resolution], amendAccountingReview: amend,
      loadAccountingReviewOptions: loadOptions, transitionApproval: transition };
    const { rerender } = render(<ExpenseApprovalInboxPage {...props} viewer={reviewer} />);
    fireEvent.click(await screen.findByRole("button", { name: "결의서 보완" }));
    expect(screen.queryByRole("button", { name: "전체 수정 후 재요청" })).toBeNull();
    const picker = await openClassificationPicker();
    expect(picker.getAllByRole("region", { name: "소모품비" })).toHaveLength(1);
    expect(picker.getAllByRole("button", { name: /전산사용료/ })).toHaveLength(1);
    fireEvent.click(picker.getByRole("button", { name: /소모품비.*운영비.*사무용품/ }));
    fireEvent.change(screen.getByLabelText("보완 사유"), { target: { value: "증빙 확인" } });
    fireEvent.click(screen.getByRole("button", { name: "변경 내용 확인" }));
    fireEvent.click(screen.getByRole("button", { name: "보완 저장" }));
    await waitFor(() => expect(amend).toHaveBeenCalledWith(expect.objectContaining({
      revision: 2, reason: "증빙 확인", patch: { classification: { accountId: "account", budgetId: "budget", detailId: "detail" } },
    })));
    expect(transition).not.toHaveBeenCalled();
    await screen.findByRole("button", { name: "결의서 보완" });
    fireEvent.click(within(screen.getByRole("table", { name: "결재함 목록" })).getByRole("button", { name: "승인" }));
    await waitFor(() => expect(transition).toHaveBeenCalledWith(expect.objectContaining({ expectedAuthorizationVersion: 3, expectedStatus: "승인대기" })));

    rerender(<ExpenseApprovalInboxPage {...props} viewer={{ ...reviewer, user_id: "final", permissions: ["ADMIN"] }} />);
    expect(screen.queryByRole("button", { name: "결의서 보완" })).not.toBeInTheDocument();
  });

  it("persists approval through the server transition with an optimistic state guard", async () => {
    const resolution = expenseResolutionFixture({
      id: "approval-test-1",
      resolutionNo: "지결-2026-0001",
      createdAt: "2026-07-12",
      actualExpenseDate: "2026-07-10",
      subject: "사무용품 구매",
      projectName: "사무국 비품 구입",
      resolutionType: "SINGLE" as const,
      representativeVendorName: "다이스",
      representativeAccountTitle: "소모품비",
      totalPaymentAmount: 11000,
      paymentStatus: "지급전" as const,
      evidenceAttached: true,
      history: [],
      expenseItems: [],
      settlementStatus: "정산없음" as const,
      paymentFlowType: "사전결의" as const,
      approvalLine: [
        { approver: "장현제", order: 1, processedAt: "2026-07-01 10:00", role: "담당자", status: "승인완료" as const },
        { approver: "오학동", order: 2, role: "사무국장", status: "결재대기" as const },
        { approver: "안동연", order: 3, role: "조합장", status: "대기" as const },
      ],
      approvalStatus: "승인대기" as const,
      currentApprover: "오학동 사무국장",
      authorization: { author_user_id: "author", version: 1, steps: [{ order: 2, approver_user_id: "reviewer", legacy_step: { approver: "오학동", role: "사무국장", order: 2 } }] },
    });
    const shortage = "연간 승인예산이 15,740원 부족합니다. 예산 조정 상태를 확인해주세요.";
    const transitionApproval = vi.fn().mockResolvedValueOnce({ ok: false, error: shortage }).mockResolvedValue({ ok: true, data: {
      ...resolution,
      approvalLine: resolution.approvalLine.map((step, index) => index === 1 ? { ...step, status: "승인완료" } : index === 2 ? { ...step, status: "결재대기" } : step),
      currentApprover: "안동연 조합장",
    } });
    render(<ExpenseApprovalInboxPage viewer={{ user_id: "reviewer", organization_id: "org", display_name: "오학동 사무국장", permissions: ["APPROVE"], active: true }} initialResolutions={[resolution]} transitionApproval={transitionApproval} />);
    expect(screen.getByRole("columnheader", { name: "거래일" })).toBeInTheDocument();
    expect(screen.getByText("2026-07-10")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    expect(await screen.findByText(shortage)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "승인 결과" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    await waitFor(() => expect(transitionApproval).toHaveBeenCalledWith(expect.objectContaining({
      actorLabel: "오학동 사무국장",
      command: "APPROVE",
      expectedCurrentApprover: "오학동 사무국장",
      expectedStatus: "승인대기",
      resolutionId: resolution.id,
    })));
    expect(await screen.findByText("승인이 완료되었습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다음 결의서 보기" })).toBeNull();
    expect(screen.getByRole("link", { name: "내 처리 이력 보기" })).toHaveAttribute("href", `/finance/expense-resolutions?scope=processed&resolutionId=${resolution.id}`);
    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect(await screen.findByText("안동연 조합장")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "지출결의 검색" }), { target: { value: "존재하지않는거래처" } });
    expect(screen.queryByText("지결-2026-0001")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "지출결의 검색" }), { target: { value: "다이스" } });
    expect(screen.getByText("지결-2026-0001")).toBeInTheDocument();
  });

  it.each(["approve", "reject", "batch", "network"])("handles a failed %s request without replaying the decision", async mode => {
    const step = { approver: "장현제", order: 1, role: "회계검토" };
    const row = expenseResolutionFixture({
      id: "review-149", resolutionNo: "지결-2026-0149", actualExpenseDate: "2026-08-03",
      approvalStatus: "승인대기", currentApprover: "장현제 회계검토",
      approvalLine: [{ ...step, status: "결재대기" }],
      authorization: { author_user_id: "writer", version: 1, steps: [{ order: 1, approver_user_id: "reviewer", legacy_step: step }] },
    });
    const failure = mode === "network" ? new TypeError("Failed to fetch") : new UnrecognizedActionError("old build");
    const transition = vi.fn().mockRejectedValue(failure);
    const pagination = inboxPage([row], [row], { period: "2026-08", q: "0149", sort: "createdAt.desc" });
    render(<ExpenseApprovalInboxPage initialResolutions={[row]} pagination={pagination}
      initialDetailId={mode === "batch" ? undefined : row.id}
      viewer={{ user_id: "reviewer", organization_id: "org", display_name: "장현제", permissions: ["APPROVE"], active: true }}
      transitionApproval={transition} transitionBatchApproval={transition} />);
    if (mode === "batch") {
      fireEvent.click(screen.getByLabelText("지결-2026-0149 일괄 선택"));
      fireEvent.click(screen.getByRole("button", { name: "선택 1건 일괄 승인" }));
      fireEvent.click(screen.getByRole("button", { name: "1건 승인" }));
    } else {
      const dialog = within(await screen.findByRole("dialog", { name: "지출결의서 상세" }));
      fireEvent.click(dialog.getByRole("button", { name: mode === "reject" ? "반려" : "승인" }));
      if (mode === "reject") {
        fireEvent.change(screen.getByLabelText("반려사유"), { target: { value: "증빙 확인" } });
        fireEvent.click(screen.getByRole("button", { name: "반려 처리" }));
      }
    }
    const alert = await screen.findByRole("alert");
    expect(transition).toHaveBeenCalledTimes(1);
    expect(navigation.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "승인 결과" })).toBeNull();
    if (mode === "network") {
      expect(alert).toHaveTextContent("처리이력을 확인");
      expect(within(alert).queryByRole("link")).toBeNull();
      return;
    }
    expect(alert).toHaveTextContent("화면이 업데이트");
    const link = within(alert).getByRole("link", { name: mode === "batch" ? "결재함 다시 열기" : "지결-2026-0149 다시 열기" });
    const target = new URL((link as HTMLAnchorElement).href);
    expect(target.pathname).toBe("/approval/inbox");
    expect(target.searchParams.get("id")).toBe(mode === "batch" ? null : row.id);
    expect(target.searchParams.get("period")).toBe("2026-08");
    expect(target.searchParams.get("sort")).toBe("createdAt.desc");
    expect(target.searchParams.get("q")).toBe("0149");
    if (mode === "reject") expect(screen.getByLabelText("반려사유")).toHaveValue("증빙 확인");
    const submit = mode === "batch" ? "1건 승인" : mode === "reject" ? "반려 처리" : "승인";
    expect(within(alert.closest('[role="dialog"]')!).getByRole("button", { name: submit })).toBeDisabled();
  });

  it("opens a rejected document from the pending list and keeps it available after refresh", async () => {
    const step = { approver: "장현제", order: 1, role: "회계검토" };
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인대기", currentApprover: "장현제 회계검토",
      approvalLine: [{ ...step, status: "결재대기" }],
      authorization: { author_user_id: "writer", version: 1, steps: [{ order: 1, approver_user_id: "reviewer", legacy_step: step }] },
    });
    const transitionApproval = vi.fn().mockResolvedValue({ ok: true, data: {
      ...resolution, approvalStatus: "반려", currentApprover: undefined,
      approvalLine: [{ ...step, status: "반려" }], rejectionReason: "증빙을 확인해줘.",
    } });
    const viewer = { user_id: "reviewer", organization_id: "org", display_name: "장현제", permissions: ["APPROVE" as const], active: true };
    const { rerender } = render(<ExpenseApprovalInboxPage viewer={viewer} initialResolutions={[resolution]} transitionApproval={transitionApproval} />);

    fireEvent.click(within(screen.getByRole("table", { name: "결재함 목록" })).getByRole("button", { name: "반려" }));
    fireEvent.change(screen.getByRole("textbox", { name: "반려사유" }), { target: { value: "증빙을 확인해줘." } });
    fireEvent.click(screen.getByRole("button", { name: "반려 처리" }));
    expect(await screen.findByText("반려했습니다.")).toBeInTheDocument();
    expect(transitionApproval).toHaveBeenCalledWith(expect.objectContaining({ command: "REJECT", reason: "증빙을 확인해줘." }));
    rerender(<ExpenseApprovalInboxPage viewer={viewer} initialResolutions={[]} transitionApproval={transitionApproval} />);
    expect(screen.getByRole("heading", { name: "지출결의서 상세" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "내 처리 이력 보기" })).toBeInTheDocument();
  });

  it("approves selected pending resolutions as one guarded batch with a separate business reference date", async () => {
    const base = expenseResolutionFixture({
      actualExpenseDate: "2026-01-20",
      approvalStatus: "승인대기",
      currentApprover: "안동연 조합장",
      paymentStatus: "지급완료",
    });
    const makeResolution = (id: string, resolutionNo: string) => ({
      ...base,
      id,
      resolutionNo,
      approvalLine: [{ approver: "안동연", order: 1, role: "조합장", status: "결재대기" as const }],
      authorization: { author_user_id: "author", version: 4, steps: [{ order: 1, approver_user_id: "chair", legacy_step: { approver: "안동연", role: "조합장", order: 1 } }] },
    }) as ManagedExpenseResolution;
    const resolutions = [makeResolution("batch-1", "지결-2026-0010"), makeResolution("batch-2", "지결-2026-0011")];
    const transitionBatchApproval = vi.fn().mockResolvedValue({ ok: true, data: resolutions.map((resolution) => ({ ...resolution, approvalStatus: "승인완료", currentApprover: undefined })) });
    render(<ExpenseApprovalInboxPage
      initialResolutions={resolutions}
      transitionBatchApproval={transitionBatchApproval}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연 조합장", permissions: ["APPROVE"], active: true }}
    />);

    fireEvent.click(screen.getByRole("button", { name: "내 결재대기 2건 선택" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 2건 일괄 승인" }));
    const dialog = screen.getByRole("dialog", { name: "일괄 승인 확인" });
    expect(within(dialog).getByLabelText("업무 기준일")).toHaveValue("2026-02-01");
    expect(within(dialog).getByLabelText("일괄 승인 사유")).toHaveValue("2026년 1월 조합통장 출금분 일괄 사후승인(현금카드 포함)");
    fireEvent.click(within(dialog).getByRole("button", { name: "2건 승인" }));
    await waitFor(() => expect(transitionBatchApproval).toHaveBeenCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ resolutionId: "batch-1", expectedAuthorizationVersion: 4 }), expect.objectContaining({ resolutionId: "batch-2" })]),
      reason: "2026년 1월 조합통장 출금분 일괄 사후승인(현금카드 포함)",
      referenceDate: "2026-02-01",
    })));
    expect(await screen.findByText(/^2건을 승인했어\./)).toBeInTheDocument();
  });

  function renderDebitReview(conflict: boolean) {
    const step = { order: 1, role: "최종결재", approver: "안동연" };
    const row = expenseResolutionFixture({
      id: "pending-36", resolutionNo: "DOC-36", bankTransactionId: "t", expenseKind: "BANK_POST_APPROVAL",
      totalPaymentAmount: 48000, approvalStatus: "승인대기", currentApprover: "안동연 최종결재",
      approvalLine: [{ ...step, status: "결재대기" }],
      authorization: { author_user_id: "author", version: 7, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: step },
      ] },
    });
    const candidates = [{ id: "meal", reason: "결의서 명칭 일치 · 통장 분류 일치" }];
    if (conflict) candidates.push({ id: "general", reason: "예산 연결" });
    vi.mocked(loadBankVoucherReview)
      .mockResolvedValueOnce({ state: "accounts", missingDebit: true, missingCredit: false, selection: {
        version: 7,
        accounts: [{ id: "meal", name: "복리후생비(식대)", code: "MEAL" }, { id: "general", name: "복리후생비", code: "GEN" }],
        withdrawals: [{ id: "t", description: "육전식당", amount: 48000, candidates }],
      } })
      .mockResolvedValueOnce({ state: "accounts", missingDebit: false, missingCredit: false, debitNames: ["복리후생비(식대)"] });
    const transition = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} transitionApproval={transition}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["ADMIN"], active: true }} />);
    return transition;
  }

  it("requires a choice when the budget and the withdrawal suggest different accounts, then reloads without approving", async () => {
    const transition = renderDebitReview(true);
    const save = await screen.findByRole("button", { name: "차변 연결" });
    expect(save).toBeDisabled();
    expect(screen.getByRole("radio", { name: /GEN.*예산 연결/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /MEAL.*통장 분류 일치/ }));
    expect(linkExpenseDebit).not.toHaveBeenCalled();
    fireEvent.click(save);
    expect(await screen.findByText("연결된 차변 계정 · 복리후생비(식대)")).toBeVisible();
    expect(linkExpenseDebit).toHaveBeenCalledWith({ resolutionId: "pending-36", transactionId: "t", amount: 48000, version: 7, accountId: "meal" });
    expect(screen.queryByText("차변 계정과목 미연결")).toBeNull();
    expect(transition).not.toHaveBeenCalled();
  });

  it("preselects a sole candidate, permits an override, and retries a failed save by reading only", async () => {
    const transition = renderDebitReview(false);
    vi.mocked(linkExpenseDebit).mockResolvedValueOnce({ ok: false, error: "통장거래가 변경되었습니다." });
    const radio = await screen.findByRole("radio", { name: /MEAL/ });
    expect(radio).toBeChecked();
    fireEvent.change(screen.getByLabelText("다른 차변 계정과목 선택"), { target: { value: "general" } });
    expect(radio).not.toBeChecked();
    expect(linkExpenseDebit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "차변 연결" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("통장거래가 변경되었습니다.");
    expect(linkExpenseDebit).toHaveBeenCalledWith(expect.objectContaining({ accountId: "general" }));
    fireEvent.click(screen.getByRole("button", { name: "다시 조회" }));
    expect(await screen.findByText("차변·대변 계정 연결 완료")).toBeVisible();
    expect(linkExpenseDebit).toHaveBeenCalledTimes(1);
    expect(transition).not.toHaveBeenCalled();
  });

  it("shows the linked deposit on the collapsed review and still requires VAT evidence", async () => {
    const row = expenseResolutionFixture({ expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인대기",
      totalPaymentAmount: 15800, supplyAmount: 15800, vat: 0,
      approvalLine: [{ order: 1, approver: "검토자", role: "회계검토", status: "결재대기" }] });
    vi.mocked(loadBankVoucherReview).mockResolvedValueOnce({ state: "accounts", missingDebit: false,
      missingCredit: false, debitNames: ["여비교통비"], creditNames: ["새마을금고 보통예금(0507)"], vatStatus: "증빙 미첨부" });
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} />);
    const credit = await screen.findByText("대변 · 새마을금고 보통예금(0507)");
    expect(credit).toBeVisible();
    fireEvent.click(credit.closest("summary")!);
    expect(screen.getByText("연결된 차변 계정 · 여비교통비")).toBeVisible();
    expect(screen.getByText("증빙 미첨부 · 회계 확인 예정")).toBeVisible();
    expect(screen.queryByText("대변 계정과목 미연결")).toBeNull();
  });

  it.each(["회계검토", "최종결재"])("keeps the normal debit preview collapsed during %s even if the receipt is missing", async role => {
    const row = expenseResolutionFixture({ expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인대기",
      approvalLine: [{ order: 1, approver: "검토자", role, status: "결재대기" }] });
    vi.mocked(loadBankVoucherReview).mockResolvedValueOnce({ state: "accounts", missingDebit: false,
      missingCredit: false, automatic: { name: "복리후생비(식대)", budget: "복리후생비" }, vatStatus: "증빙 미첨부" });
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} />);
    const summary = await screen.findByText("전표 정보", { selector: "summary" });
    expect(screen.queryByText("차변 자동 연결 예정")).toBeNull();
    expect(screen.getByText("전표 계정 미리보기")).not.toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByText("전표 계정 미리보기")).toBeVisible();
    expect(screen.getByText("예산 · 복리후생비")).toBeVisible();
  });

  it.each([false, true])("reads the bank voucher after final approval even if the response lacks its number (confirmed=%s)", async confirmed => {
    const step = { order: 1, role: "최종결재", approver: "안동연" };
    const rows = ["bank-a", "bank-b"].map(id => expenseResolutionFixture({
      id, resolutionNo: "DOC-" + id, bankTransactionId: id, expenseKind: "BANK_POST_APPROVAL",
      totalPaymentAmount: 2750, approvalStatus: "승인대기", currentApprover: "안동연 최종결재",
      approvalLine: [{ ...step, status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: step },
      ] },
    }));
    const saved = transitionExpenseApproval({ resolution: rows[0], command: "APPROVE", actorLabel: "안동연 최종결재" });
    expect(saved.voucherNo).toBeUndefined();
    const transition = vi.fn().mockResolvedValue({ ok: true, data: saved });
    const disbursement = vi.fn();
    const voucher = { id: "v-52", number: "지출-2026-AUTO-000052", amount: 2750, confirmed, missingDebit: !confirmed, missingCredit: false };
    vi.mocked(loadBankVoucherReview)
      .mockResolvedValueOnce({ state: "accounts", missingDebit: !confirmed, missingCredit: false })
      .mockResolvedValueOnce({ state: "vouchers", vouchers: [voucher] });
    render(<ExpenseApprovalInboxPage initialDetailId={rows[0].id} initialResolutions={rows}
      transitionDisbursement={disbursement} transitionApproval={transition}
      viewer={{ user_id: "chair", organization_id: "org", display_name: "안동연", permissions: ["APPROVE"], active: true }} />);
    if (confirmed) fireEvent.click(await screen.findByText("전표 정보", { selector: "summary" }));
    const accounts = await screen.findByRole("region", { name: "전표 계정 확인" });
    expect(accounts).toHaveTextContent(confirmed ? "차변·대변 계정 연결 완료" : "차변 계정과목 미연결");
    const detail = () => within(screen.getByRole("dialog", { name: "지출결의서 상세" }));
    fireEvent.click(detail().getByRole("button", { name: "적정 확인" }));
    if (!confirmed) {
      const summary = await screen.findByText("전표 정보", { selector: "summary" });
      expect(detail().getByRole("group", { name: "승인 결과" })).toBeVisible();
      expect(detail().getByText("전표초안 자동생성 완료")).not.toBeVisible();
      expect(detail().getByText("부가세 검토·보완")).not.toBeVisible();
      fireEvent.click(summary);
    }
    const panel = within(await screen.findByRole("region", { name: "전표 처리 결과" }));
    expect(panel.getByText(confirmed ? "전표 자동확정 완료" : "전표초안 자동생성 완료")).toBeVisible();
    expect(panel.getByText(voucher.number)).toBeVisible();
    expect(panel.getByText("2,750원")).toBeVisible();
    if (!confirmed) expect(panel.getByText("차변 계정과목 미연결")).toBeVisible();
    const link = panel.getByRole("link", { name: confirmed ? "전표 보기" : "전표초안 보기" });
    expect(link).toHaveAttribute("href", "/finance?voucherId=v-52");
    expect(link).toHaveAttribute("target", "_blank");
    if (!confirmed) {
      expect(panel.getByRole("link", { name: "부가세 검토·보완" })).toBeVisible();
      fireEvent.click(detail().getByText("전표 정보", { selector: "summary" }));
      expect(link).not.toBeVisible();
    }
    expect(detail().queryByRole("button", { name: /전표초안 생성|전표확정/ })).toBeNull();
    fireEvent.click(detail().getByRole("button", { name: "다음 결의서 보기" }));
    expect(detail().getByText("DOC-bank-b", { selector: "strong" })).toBeVisible();
    expect(detail().queryByText(voucher.number)).toBeNull();
    expect(transition).toHaveBeenCalledTimes(1);
    expect(disbursement).not.toHaveBeenCalled();
  });

  it("keeps a mismatched automatic draft visible without expanding voucher information", async () => {
    const row = expenseResolutionFixture({ expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인완료",
      paymentStatus: "지급완료", totalPaymentAmount: 5000 });
    vi.mocked(loadBankVoucherReview).mockResolvedValueOnce({ state: "vouchers", vouchers: [
      { id: "v", number: "지출-AUTO-1", amount: 2500, confirmed: false, missingDebit: false, missingCredit: false },
    ] });
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} />);
    expect(await screen.findByText("전표 합계 확인 필요")).toBeVisible();
  });

  it("retries only the ledger read and provides a separate link for every linked voucher", async () => {
    const row = expenseResolutionFixture({ expenseKind: "BANK_POST_APPROVAL", approvalStatus: "승인완료",
      paymentStatus: "지급완료", totalPaymentAmount: 5000 });
    const vouchers = [true, false].map((confirmed, i) => ({
      id: "v-" + i, number: "지출-AUTO-" + i, amount: 2500, confirmed, missingDebit: false, missingCredit: !confirmed,
    }));
    vi.mocked(loadBankVoucherReview).mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({ state: "vouchers", vouchers });
    const disbursement = vi.fn();
    render(<ExpenseApprovalInboxPage initialDetailId={row.id} initialResolutions={[row]} transitionDisbursement={disbursement} />);
    fireEvent.click(await screen.findByRole("button", { name: "다시 조회" }));
    expect(await screen.findByText("전표확정 1건 · 초안 1건")).toBeVisible();
    expect(screen.getByText("대변 계정과목 미연결")).toBeVisible();
    expect(screen.getByRole("link", { name: "전표 보기" })).toHaveAttribute("href", "/finance?voucherId=v-0");
    expect(screen.getByRole("link", { name: "전표초안 보기" })).toHaveAttribute("href", "/finance?voucherId=v-1");
    expect(disbursement).not.toHaveBeenCalled();
  });

  it("ignores a late voucher response after changing documents", async () => {
    const rows = ["bank", "another"].map(id => expenseResolutionFixture({
      id, resolutionNo: id, approvalStatus: "승인완료", expenseKind: "BANK_POST_APPROVAL", paymentStatus: "지급완료",
    }));
    let finish!: (data: BankVoucherReview) => void;
    vi.mocked(loadBankVoucherReview).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ state: "unlinked" });
    render(<ExpenseApprovalInboxPage initialResolutions={rows} pagination={inboxPage(rows, [], { filter: "전체" })} initialDetailId="bank" />);
    fireEvent.click(await screen.findByRole("button", { name: "다음 결의서" }));
    expect(await screen.findByText("연결된 전표가 없습니다")).toBeVisible();
    await act(async () => { finish({ state: "unavailable" }); });
    expect(screen.getByText("연결된 전표가 없습니다")).toBeVisible();
  });

  it.each([false, true])("keeps manual posting out of the approval inbox after approval (%s)", async (justApproved) => {
    const resolution = expenseResolutionFixture({
      approvalStatus: "승인완료",
      id: "voucher-test-1",
      paymentStatus: "지급완료",
      resolutionNo: "지결-2026-0033",
      voucherNo: undefined,
      voucherStatus: undefined,
    });
    const transitionDisbursement = vi.fn()
      .mockResolvedValueOnce({ data: { ...resolution, voucherNo: "지출-2026-0001", voucherStatus: "전표초안" }, ok: true })
      .mockResolvedValueOnce({ data: { ...resolution, voucherNo: "지출-2026-0001", voucherStatus: "전표확정" }, ok: true });
    const step = { order: 1, role: "조합장", approver: "안동연" };
    const pending = expenseResolutionFixture({
      id: resolution.id, approvalStatus: "승인대기", approvalLine: [{ ...step, status: "결재대기" }],
      authorization: { author_user_id: "author", version: 1, steps: [
        { order: 1, approver_user_id: "chair", legacy_step: step },
      ] },
    });
    const props = {
      initialDetailId: resolution.id, transitionDisbursement,
      transitionApproval: vi.fn().mockResolvedValue({ ok: true, data: resolution }),
      viewer: { user_id: "chair", organization_id: "org", display_name: "안동연 조합장", permissions: ["APPROVE" as const, "PAY" as const], active: true },
    };
    const { rerender } = render(<ExpenseApprovalInboxPage {...props} initialResolutions={[justApproved ? pending : resolution]} />);
    if (justApproved) {
      const dialog = await screen.findByRole("dialog", { name: "지출결의서 상세" });
      fireEvent.click(within(dialog).getByRole("button", { name: "승인" }));
      await screen.findByRole("group", { name: "승인 결과" });
      rerender(<ExpenseApprovalInboxPage {...props} initialResolutions={[]} />);
    }

    expect(await screen.findByRole("dialog", { name: "지출결의서 상세" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "전표초안 생성" })).toBeNull();
    expect(screen.queryByRole("button", { name: "전표확정" })).toBeNull();
    expect(transitionDisbursement).not.toHaveBeenCalled();
    if (justApproved) expect(screen.getByText("회계 확인 필요")).toBeVisible();
  });
});
