import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AccountingWorkspacePage } from "./accounting-workspace-page";
import type { AccountingWorkspace } from "./accounting-workspace-repository";

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), correct: vi.fn(), createBankSubject: vi.fn(), save: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock("@/app/finance/accounting-actions", () => ({ confirmAccountingDraftBatch: mocks.confirm, correctAccountingAccounts: mocks.correct, createAccountingBankSubject: mocks.createBankSubject, saveAccountingDraft: mocks.save }));

function fixture(): AccountingWorkspace {
  return {
    viewer: { permissions: ["ADMIN"] }, policy: { confirmation_enabled: true },
    accounts: [{ id: "expense", code: "501", name: "운영비", subject_type: "지출", normal_balance: "차변", is_active: true },
      { id: "old", code: "102", name: "기존 예금", subject_type: "자산", normal_balance: "차변", is_active: false }],
    bank_accounts: [],
    sources: [{ kind: "RECOGNITION", id: "tx1", number: "지결-2026-15", title: "사무실 임차료", amount: 1000, occurred_at: "2026-03-15", signature: "source-v1", existing_voucher_id: "draft" },
      { kind: "PAYMENT", id: "payment1", number: "지급-8", title: "임차료 실제 지급", amount: 600, occurred_at: "2026-06-15", signature: "payment-v1", existing_voucher_id: null }],
    vouchers: [{ id: "legacy", voucher_no: "기존-2025-007", voucher_date: "2025-12-31", approval_status: "승인완료", memo: "이전 회계 기록", managed: false, lock_version: null, source_kind: null, source_id: null, source_stale: false,
      lines: [{ id: "old-line", account_subject_id: "old", description: "원본 적요 그대로", debit_amount: 1200, credit_amount: 0, sort_order: 1 }] },
      { id: "draft", voucher_no: "전표-2026-001", voucher_date: "2026-03-15", approval_status: "승인대기", memo: "계정 검토 중", managed: true, lock_version: 3, source_kind: "RECOGNITION", source_id: "tx1", source_stale: false,
        lines: [{ id: "line1", account_subject_id: null, description: "임차료 발생", debit_amount: 1000, credit_amount: 0, sort_order: 1 }, { id: "line2", account_subject_id: "old", description: "상대 계정 검토", debit_amount: 0, credit_amount: 600, sort_order: 2 }] }],
  };
}
function correctionFixture(linked: boolean) {
  const workspace = fixture();
  workspace.bank_accounts = [{ id: "bank", bank_name: "신협은행", account_name: "대방동지역주택조합", account_no_last4: "0467", account_type: "운영계좌", usage_status: "사용", account_purpose: "조합 운영비", opened_at: "2024-12-04", closed_at: null, linked_account_subject_id: linked ? "bank-subject" : null, linked_account_subject_name: linked ? "신협 보통예금(0467)" : null }];
  if (linked) workspace.accounts.push({ id: "bank-subject", code: "BANK-87F99370", name: "신협 보통예금(0467)", subject_type: "자산", normal_balance: "차변", is_active: true });
  workspace.vouchers[0] = { ...workspace.vouchers[0], expense_resolution_id: "resolution", bank_transaction_id: "transaction", bank_account_id: "bank", bank_account_label: "신협은행 · 대방동지역주택조합 · 끝 0467", bank_account_subject_id: linked ? "bank-subject" : null, suggested_debit_account_subject_id: "expense", lines: [
    { id: "legacy-debit", account_subject_id: null, description: "업무식대", debit_amount: 1200, credit_amount: 0, sort_order: 1 },
    { id: "legacy-credit", account_subject_id: null, description: "연결 통장 출금", debit_amount: 0, credit_amount: 1200, sort_order: 2 },
  ] };
  return workspace;
}
function openDraft() { fireEvent.click(screen.getByRole("button", { name: "연결 초안 수정" })); }
function openSources() { fireEvent.click(screen.getByRole("tab", { name: /원본 연결 대기/ })); }
function enterBatchMode() { fireEvent.click(screen.getByRole("button", { name: "일괄 선택" })); }
function submit() { fireEvent.submit(screen.getByRole("button", { name: "초안 저장" }).closest("form")!); }
beforeEach(() => { vi.resetAllMocks(); window.history.replaceState(null, "", "/finance"); mocks.save.mockResolvedValue({ id: "saved-id", lock_version: 4 }); mocks.confirm.mockResolvedValue({ confirmed_count: 1, confirmed_ids: ["draft"] }); mocks.createBankSubject.mockResolvedValue({ bank_account_id: "bank", account_subject_id: "bank-subject", account_subject_name: "신협 보통예금(0467)" }); mocks.correct.mockResolvedValue({ corrected_count: 1, corrected_ids: ["legacy"] }); });

describe("accounting drafts and original records", () => {
  it("shows an invalid source for review without treating unknown amounts as zero or allowing draft creation", () => {
    const workspace = fixture();
    workspace.sources.push({ kind: "PAYMENT", id: "invalid", number: "지급-미확인", title: "원본 확인 대상", amount: null, occurred_at: null, signature: "invalid-v1", existing_voucher_id: null, blocked_reason: "실제 지급 금액과 원본 연결을 확인해줘." });
    render(<AccountingWorkspacePage workspace={workspace} />);
    openSources();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("실제 지급 금액과 원본 연결을 확인해줘.");
    expect(within(status.parentElement!).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "원본으로 전표 작성" }));
    expect(screen.queryByRole("option", { name: /원본 확인 대상/ })).not.toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("shows persisted legacy numbers, approval and exact lines without offering to rewrite legacy entries", () => {
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="legacy" />);
    const detail = screen.getByRole("region", { name: "전표 상세" });
    expect(within(detail).getByRole("heading", { name: "기존-2025-007" })).toBeInTheDocument();
    expect(within(detail).getByText("기존 예금")).toBeInTheDocument();
    expect(within(detail).getByText("원본 적요 그대로")).toBeInTheDocument();
    expect(within(detail).getAllByText("1,200원").length).toBeGreaterThan(0);
    expect(within(detail).getByText("계정과목 연결이 필요해")).toBeInTheDocument();
    expect(within(detail).getByText(/실제 출금계좌와 지출 성격을 확인/)).toBeInTheDocument();
    expect(within(detail).getByRole("link", { name: "계정과목 관리 열기" })).toHaveAttribute("href", "/basic-info?section=account-subjects");
    expect(screen.getByRole("button", { name: /기존-2025-007.*승인완료/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "연결 초안 수정" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("조회 구분"), { target: { value: "LEGACY" } });
    expect(screen.getByRole("heading", { name: "전표 1건" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /전표-2026-001/ })).not.toBeInTheDocument();
  });

  it("fits all journal columns in the selected voucher without a horizontal scroll container", () => {
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="draft" />);
    const detail = screen.getByRole("region", { name: "전표 상세" });
    const table = within(detail).getByRole("table");
    expect(table).toHaveClass("table-fixed");
    expect(table).not.toHaveClass("min-w-[520px]");
    expect(table.parentElement).not.toHaveClass("overflow-x-auto");
    expect(within(table).getByRole("columnheader", { name: "대변" })).toBeInTheDocument();
    expect(within(detail).getByText(/연결 초안 수정.*지출 성격에 맞는 계정/)).toBeInTheDocument();
  });

  it("keeps the selected voucher detail visible while the adjacent list scrolls", () => {
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="draft" />);
    const list = screen.getByRole("region", { name: "전표 목록" });
    const detail = screen.getByRole("region", { name: "전표 상세" });

    expect(list).toHaveClass("xl:max-h-[calc(100vh-10rem)]", "xl:overflow-y-auto");
    expect(detail.parentElement).toHaveClass("xl:sticky", "xl:top-36", "xl:self-start");
    expect(detail).toHaveClass("xl:max-h-[calc(100vh-10rem)]", "xl:overflow-y-auto");
    expect(detail).not.toHaveClass("xl:sticky");
  });

  it("creates a bank account subject from the registered bank account instead of guessing by name", async () => {
    render(<AccountingWorkspacePage workspace={correctionFixture(false)} initialVoucherId="legacy" />);
    const panel = within(screen.getByRole("region", { name: "전표 상세" })).getByLabelText("확정 전표 계정과목 연결");
    expect(within(panel).getByText(/신협은행 · 대방동지역주택조합 · 끝 0467/)).toBeInTheDocument();
    expect(within(panel).getByLabelText("생성할 계정과목 이름")).toHaveValue("신협 보통예금(0467)");
    fireEvent.click(within(panel).getByRole("button", { name: "계좌정보로 예금 계정 만들기" }));
    await waitFor(() => expect(mocks.createBankSubject).toHaveBeenCalledOnce());
    expect(mocks.createBankSubject.mock.calls[0].slice(0, 2)).toEqual(["bank", "신협 보통예금(0467)"]);
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("applies debit expense and actual bank account to the confirmed voucher with an audit reason", async () => {
    const workspace = correctionFixture(true);
    workspace.vouchers.push({ ...structuredClone(workspace.vouchers[0]), id: "legacy-2", voucher_no: "기존-2025-008" });
    mocks.correct.mockResolvedValueOnce({ corrected_count: 2, corrected_ids: ["legacy", "legacy-2"] });
    render(<AccountingWorkspacePage workspace={workspace} initialVoucherId="legacy" />);
    const panel = within(screen.getByRole("region", { name: "전표 상세" })).getByLabelText("확정 전표 계정과목 연결");
    expect(within(panel).getByLabelText("차변 · 지출 계정")).toHaveValue("expense");
    expect(within(panel).getByText("신협 보통예금(0467)")).toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText("정정 근거"), { target: { value: "법인카드 사용분 조합통장 결제 대조 완료" } });
    fireEvent.click(within(panel).getByRole("button", { name: "같은 지출결의 2건 계정 연결" }));
    await waitFor(() => expect(mocks.correct).toHaveBeenCalledOnce());
    expect(mocks.correct.mock.calls[0][0]).toEqual({ voucher_ids: ["legacy", "legacy-2"], bank_account_id: "bank", debit_account_subject_id: "expense", credit_account_subject_id: "bank-subject", reason: "법인카드 사용분 조합통장 결제 대조 완료" });
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("updates the adjacent detail panel and URL when another voucher is selected", () => {
    const workspace = fixture();
    render(<AccountingWorkspacePage workspace={workspace} initialVoucherId="legacy" />);
    const detail = screen.getByRole("region", { name: "전표 상세" });
    const list = screen.getByRole("region", { name: "전표 목록" });
    list.scrollTop = 480;
    expect(within(detail).getByRole("heading", { name: "기존-2025-007" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /전표-2026-001.*승인대기/ }));
    expect(within(screen.getByRole("region", { name: "전표 상세" })).getByRole("heading", { name: "전표-2026-001" })).toBeInTheDocument();
    expect(window.location.search).toBe("?voucherId=draft");
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "전표 목록" })).toHaveProperty("scrollTop", 480);
  });

  it("filters voucher counts by accounting month and keeps the month in the URL", () => {
    render(<AccountingWorkspacePage workspace={fixture()} />);
    fireEvent.change(screen.getByLabelText("전표 회계 귀속월"), { target: { value: "2026-03" } });
    expect(screen.getByRole("heading", { name: "전표 1건" })).toBeInTheDocument();
    expect(screen.getByText("2026년 3월 기준 1건", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /전표-2026-001.*승인대기/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /기존-2025-007.*승인완료/ })).not.toBeInTheDocument();
    expect(window.location.search).toBe("?voucherId=draft&month=2026-03");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("renders one page of voucher rows while searching the entire loaded list", () => {
    const workspace = fixture();
    workspace.vouchers.push(...Array.from({ length: 32 }, (_, index) => ({
      ...workspace.vouchers[0], id: `voucher-${index}`, voucher_no: `목록전표-${index}`,
    })));
    render(<AccountingWorkspacePage workspace={workspace} />);
    const list = within(screen.getByRole("region", { name: "전표 목록" }));
    expect(list.getByRole("heading", { name: "전표 34건" })).toBeInTheDocument();
    expect(list.queryByRole("button", { name: /목록전표-31/ })).not.toBeInTheDocument();
    fireEvent.click(list.getByRole("button", { name: "다음" }));
    expect(list.getByRole("button", { name: /목록전표-31/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "검색" }), { target: { value: "목록전표-0" } });
    expect(list.getByRole("heading", { name: "전표 1건" })).toBeInTheDocument();
    expect(list.getByRole("button", { name: /목록전표-0/ })).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("filters from the status summary and hides confirmed voucher checkboxes in batch mode", () => {
    render(<AccountingWorkspacePage workspace={fixture()} />);
    const summary = screen.getByRole("region", { name: "전표 현황" });
    fireEvent.click(within(summary).getByText("확정").closest("button")!);
    expect(screen.getByRole("heading", { name: "전표 1건" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /기존-2025-007.*승인완료/ })).toBeInTheDocument();
    fireEvent.click(within(summary).getByText("전체 전표").closest("button")!);
    enterBatchMode();
    expect(screen.queryByLabelText("기존-2025-007 일괄 확정 선택")).not.toBeInTheDocument();
    expect(screen.getByLabelText("전표-2026-001 일괄 확정 선택")).toBeDisabled();
  });

  it("preserves null accounts and inactive selected accounts, and calculates actual debit-credit differences", async () => {
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="draft" />); openDraft();
    expect(screen.getAllByLabelText("계정과목")[0]).toHaveValue("");
    expect(screen.getAllByLabelText("계정과목")[1]).toHaveValue("old");
    expect(screen.getByRole("option", { name: "기존 예금 · 사용 중지" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /102/ })).not.toBeInTheDocument();
    expect(screen.getByText("차변 1,000원 · 대변 600원 · 차이 400원")).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText("대변")[1], { target: { value: "1000" } });
    expect(screen.getByText("차변 1,000원 · 대변 1,000원 · 차이 0원")).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText("대변")[1], { target: { value: "600" } }); submit();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0].slice(0, 2)).toEqual(["DRAFT_SAVE", { id: "draft", lock_version: 3, source_signature: "source-v1", voucher_date: "2026-03-15", memo: "계정 검토 중", lines: [
      { account_subject_id: null, description: "임차료 발생", debit_amount: 1000, credit_amount: 0 },
      { account_subject_id: "old", description: "상대 계정 검토", debit_amount: 0, credit_amount: 600 },
    ] }]);
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(window.location.search).toBe("?voucherId=saved-id");
    expect(screen.queryByRole("region", { name: "전표 초안 작성" })).not.toBeInTheDocument();
  });

  it("opens the existing linked voucher and excludes its original from new draft selection", () => {
    render(<AccountingWorkspacePage workspace={fixture()} />);
    openSources();
    fireEvent.click(screen.getByRole("button", { name: "연결 전표 확인" }));
    expect(window.location.search).toBe("?voucherId=draft");
    expect(screen.getByRole("region", { name: "전표 상세" })).toHaveTextContent("전표-2026-001");
    fireEvent.click(screen.getByRole("button", { name: "원본으로 전표 작성" }));
    expect(screen.queryByRole("option", { name: /사무실 임차료/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /임차료 실제 지급.*600원/ })).toBeInTheDocument();
  });

  it("uses actual payment source and leaves dates and accounts for explicit review", async () => {
    render(<AccountingWorkspacePage workspace={fixture()} />);
    openSources();
    fireEvent.click(screen.getByRole("button", { name: "이 원본으로 초안 작성" }));
    expect(screen.getByLabelText("회계 귀속일")).toHaveValue("");
    expect(screen.getByText(/발생·지급일 2026-06-15/)).toHaveTextContent("600원");
    fireEvent.change(screen.getByLabelText("회계 귀속일"), { target: { value: "2026-06-15" } });
    fireEvent.change(screen.getByLabelText("검토 메모·처리 근거"), { target: { value: "지급 확인 후 계정 검토" } });
    fireEvent.click(screen.getByRole("button", { name: "분개 추가" }));
    expect(screen.getByLabelText("계정과목")).toHaveValue(""); submit();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    expect(mocks.save.mock.calls[0][0]).toBe("DRAFT_CREATE");
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ source_kind: "PAYMENT", source_id: "payment1", source_signature: "payment-v1", voucher_date: "2026-06-15", lines: [{ account_subject_id: null, description: "", debit_amount: 0, credit_amount: 0 }] });
  });

  it("keeps PAY viewers read-only and still lets them inspect real linked entries", () => {
    const workspace = fixture(); workspace.viewer.permissions = ["PAY"];
    render(<AccountingWorkspacePage workspace={workspace} initialVoucherId="draft" />);
    expect(screen.getByRole("region", { name: "전표 상세" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "연결 초안 수정" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "원본으로 전표 작성" })).not.toBeInTheDocument();
    openSources();
    expect(screen.getByRole("button", { name: "연결 전표 확인" })).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("retains failed form input and reuses its operation key for an unchanged retry", async () => {
    mocks.save.mockRejectedValueOnce(new Error("저장 응답 확인 실패"));
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="draft" />); openDraft();
    fireEvent.change(screen.getByLabelText("검토 메모·처리 근거"), { target: { value: "잃으면 안 되는 검토" } }); submit();
    await screen.findByText("저장 응답 확인 실패");
    expect(screen.getByLabelText("검토 메모·처리 근거")).toHaveValue("잃으면 안 되는 검토");
    expect(mocks.refresh).not.toHaveBeenCalled(); submit();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[0][2]).toBe(mocks.save.mock.calls[1][2]);
  });

  it("blocks simultaneous form submissions while a save is in flight", async () => {
    let finish!: (value: { id: string; lock_version: number }) => void;
    mocks.save.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<AccountingWorkspacePage workspace={fixture()} initialVoucherId="draft" />); openDraft(); submit(); submit();
    expect(mocks.save).toHaveBeenCalledOnce();
    await act(async () => { finish({ id: "draft", lock_version: 4 }); });
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it.each(["voucher", "source"] as const)("preserves dirty input and prevents stale %s form submissions until reopened", async change => {
    const workspace = fixture(); const view = render(<AccountingWorkspacePage workspace={workspace} initialVoucherId="draft" />); openDraft();
    fireEvent.change(screen.getByLabelText("검토 메모·처리 근거"), { target: { value: "편집 중 메모" } });
    const next = structuredClone(workspace);
    if (change === "voucher") next.vouchers[1].lock_version = 4; else next.sources[0].signature = "source-v2";
    view.rerender(<AccountingWorkspacePage workspace={next} initialVoucherId="draft" />);
    expect(screen.getByRole("alert")).toHaveTextContent("다른 변경이 저장됐어");
    expect(screen.getByLabelText("검토 메모·처리 근거")).toHaveValue("편집 중 메모");
    expect(screen.getByRole("button", { name: "초안 저장" })).toBeDisabled(); submit();
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "편집 닫기" })); openDraft(); submit();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    expect(mocks.save.mock.calls[0][1]).toMatchObject(change === "voucher" ? { lock_version: 4 } : { source_signature: "source-v2" });
  });

  it("batch-confirms only complete, balanced, source-current managed drafts", async () => {
    const workspace = fixture();
    workspace.accounts.push({ id: "cash", code: "101", name: "보통예금", subject_type: "자산", normal_balance: "차변", is_active: true });
    workspace.vouchers[1].lines = [
      { id: "line1", account_subject_id: "expense", description: "임차료 발생", debit_amount: 1000, credit_amount: 0, sort_order: 1 },
      { id: "line2", account_subject_id: "cash", description: "미지급금", debit_amount: 0, credit_amount: 1000, sort_order: 2 },
    ];
    render(<AccountingWorkspacePage workspace={workspace} />);
    enterBatchMode();
    fireEvent.click(screen.getByLabelText("전표-2026-001 일괄 확정 선택"));
    expect(screen.getByRole("button", { name: "선택 1건 전표 확정" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("일괄 확인 근거"), { target: { value: "9월 원본 대조 완료" } });
    fireEvent.click(screen.getByRole("button", { name: "선택 1건 전표 확정" }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(mocks.confirm.mock.calls[0][0]).toEqual({ items: [{ id: "draft", lock_version: 3 }], reason: "9월 원본 대조 완료" });
    expect(await screen.findByText("1건의 전표를 일괄 확인·확정했어.")).toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("excludes incomplete drafts from batch confirmation and explains why", () => {
    render(<AccountingWorkspacePage workspace={fixture()} />);
    enterBatchMode();
    expect(screen.getByLabelText("전표-2026-001 일괄 확정 선택")).toBeDisabled();
    expect(screen.getByText(/확정 제외 · 활성 계정과목이 지정되지 않은 분개/)).toBeInTheDocument();
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
