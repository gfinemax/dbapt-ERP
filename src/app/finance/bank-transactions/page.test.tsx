vi.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FinanceAccessError } from "@/features/finance/finance-access-error";
import Page from "./page";

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  activity: vi.fn(),
  actor: vi.fn(),
  breakdown: vi.fn(),
  filteredSummary: vi.fn(),
  ledger: vi.fn(),
  list: vi.fn(),
  login: vi.fn(),
  reconciliation: vi.fn(),
  rule: vi.fn(),
  status: vi.fn(),
  subjects: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/app/finance/reimbursements/actions", () => ({ reimbursementLogin: mocks.login, reimbursementLogout: vi.fn() }));
vi.mock("@/app/finance/bank-transactions/actions", () => ({ saveBankTransactionDetailOverridesAction: vi.fn(), saveBankTransactionReviewAction: vi.fn() }));
vi.mock("@/features/basic-info/account-subject-repository", () => ({ listAccountSubjectsFromSupabase: mocks.subjects }));
vi.mock("@/features/basic-info/bank-account-repository", () => ({ listBankAccountsFromSupabase: mocks.accounts }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: mocks.actor }));
vi.mock("@/features/finance/bank-transaction-list-page", () => ({
  BankTransactionListPage: ({ pageData }: { pageData: { totalCount: number } }) => <p>거래 {pageData.totalCount}건</p>,
}));
vi.mock("@/features/finance/bank-transaction-repository", () => ({
  countBankTransactionsByStatus: mocks.status,
  listBankTransactions: mocks.list,
  loadBankTransactionRulePreview: mocks.rule,
  loadBankTransactionSourceReconciliationSummary: mocks.reconciliation,
  loadExternalRecognitionBreakdown: mocks.breakdown,
  loadFilteredFinancialActivitySummary: mocks.filteredSummary,
  loadFinancialActivitySummary: mocks.activity,
  loadLedgerBankSourceSummary: mocks.ledger,
}));

describe("전체 거래내역 route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.actor.mockResolvedValue({ active: true, organization_id: "org", permissions: ["EXPENSE_EDIT"], user_id: "user" });
    mocks.accounts.mockResolvedValue([]);
    mocks.subjects.mockResolvedValue([]);
    mocks.activity.mockResolvedValue(undefined);
    mocks.filteredSummary.mockResolvedValue(undefined);
    mocks.ledger.mockResolvedValue(undefined);
    mocks.rule.mockResolvedValue(undefined);
    mocks.breakdown.mockResolvedValue(undefined);
    mocks.status.mockResolvedValue({ ALL: 1, CONFIRMED: 0, DEFERRED: 0, EXCLUDED: 0, RECOMMENDED: 0, UNREVIEWED: 1 });
    mocks.list.mockResolvedValue({ page: 1, pageSize: 50, rows: [], totalCount: 1, totalPages: 1 });
    mocks.reconciliation.mockResolvedValue({ issues: [] });
  });

  it("세션이 없으면 빈 표 대신 로그인하고 같은 조회 조건으로 다시 연다", async () => {
    const params = { searchParams: Promise.resolve({ origin: "BANK_TRANSACTION", q: "통신비", from: "2026-12-01", page: "2" }) };
    mocks.actor.mockRejectedValueOnce(new FinanceAccessError("AUTH_REQUIRED", "정산 업무 로그인이 필요합니다."));
    mocks.login.mockResolvedValueOnce({ ok: true, message: "로그인했습니다." });
    const view = render(await Page(params));
    expect(screen.getByRole("heading", { name: "전체 거래내역" })).toBeInTheDocument();
    expect(screen.queryByText("거래 0건")).not.toBeInTheDocument();
    for (const read of [mocks.accounts, mocks.subjects, mocks.list, mocks.reconciliation, mocks.status, mocks.activity]) {
      expect(read).not.toHaveBeenCalled();
    }
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "test-only" } });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    expect(await screen.findByText("로그인했습니다.")).toBeInTheDocument();
    expect(mocks.login).toHaveBeenCalledOnce();
    view.rerender(await Page(params));
    expect(mocks.actor).toHaveBeenCalledWith("READ");
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith("org", 2, expect.objectContaining({
      originType: "BANK_TRANSACTION", query: "통신비", dateFrom: "2026-12-01",
    }), undefined);
    expect(screen.getByText("거래 1건")).toBeInTheDocument();
  });

  it("로그인된 계정에 권한이 없으면 로그인이나 0건 대신 권한 안내를 표시한다", async () => {
    mocks.actor.mockRejectedValueOnce(new FinanceAccessError("FORBIDDEN", "지출결의 업무 권한이 없습니다."));
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent("지출결의 업무 권한이 없습니다.");
    expect(screen.queryByRole("button", { name: "로그인" })).not.toBeInTheDocument();
    expect(screen.queryByText("거래 0건")).not.toBeInTheDocument();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("자료 조회 실패를 빈 거래 목록으로 바꾸지 않는다", async () => {
    mocks.list.mockRejectedValueOnce(new Error("private DB details"));
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("button", { name: "다시 조회" })).toBeInTheDocument();
    expect(screen.queryByText("거래 0건")).toBeNull();
    expect(screen.queryByText(/private DB details/)).toBeNull();
  });

  it("분류 집계 실패 시 건수만 미확인으로 둔다", async () => {
    mocks.status.mockRejectedValueOnce(new Error("timeout"));
    const result = await Page({ searchParams: Promise.resolve({}) });
    expect(result.props.statusCounts).toBeUndefined();
    expect(result.props.pageData.totalCount).toBe(1);
  });

  it("정상적으로 조회된 빈 결과는 0건으로 표시한다", async () => {
    mocks.list.mockResolvedValueOnce({ page: 1, pageSize: 50, rows: [], totalCount: 0, totalPages: 1 });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("거래 0건")).toBeInTheDocument();
  });

  it("원본 대조 요약을 기다리지 않고 독립 조회를 시작한다", async () => {
    let finishReconciliation: (value: { issues: never[] }) => void = () => undefined;
    mocks.reconciliation.mockReturnValue(new Promise((resolve) => { finishReconciliation = resolve; }));

    const route = Page({ searchParams: Promise.resolve({}) });
    await vi.waitFor(() => expect(mocks.list).toHaveBeenCalledWith("org", 1, expect.any(Object), undefined));
    expect(mocks.reconciliation).toHaveBeenCalled();

    finishReconciliation({ issues: [] });
    render(await route);
    expect(screen.getByText("거래 1건")).toBeInTheDocument();
  });
});
