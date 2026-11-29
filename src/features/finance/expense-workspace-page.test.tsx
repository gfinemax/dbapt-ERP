import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExpenseWorkspacePage,
  sortExpenseRecords,
} from "./expense-workspace-page";
import type {
  ExpenseWorkspace,
  ExpenseWorkspaceRecord,
} from "./expense-workspace-repository";
import type { OperatingExpenseDetail } from "./operating-budget-classification";
import { canPrepareBankDraftSubmissions } from "./bank-draft-submission";
const mocks = vi.hoisted(() => ({
  attach: vi.fn(),
  connect: vi.fn(),
  download: vi.fn(),
  ocr: vi.fn(),
  personalUpdate: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  review: vi.fn(),
  update: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }),
}));
vi.mock("@/app/finance/expenses/actions", () => ({
  attachQuickExpenseEvidenceAction: mocks.attach,
  connectExpenseOriginal: mocks.connect,
  reviewQuickExpenseEvidenceAction: mocks.review,
  updatePersonalReimbursementDetailsAction: mocks.personalUpdate,
  updateQuickExpenseDetailsAction: mocks.update,
}));
vi.mock("@/app/finance/expense-resolutions/actions", () => ({
  createExpenseEvidenceDownloadUrlAction: mocks.download,
  getExpenseEvidenceOcrJobAction: mocks.ocr,
}));
vi.mock("./reimbursement-evidence-preview", () => ({
  ReimbursementEvidencePreview: ({
    href,
    title,
  }: {
    href: string;
    title: string;
  }) => <div data-testid="personal-evidence-preview">{`${title}|${href}`}</div>,
}));
function fixture(): ExpenseWorkspace {
  const base: ExpenseWorkspaceRecord = {
    source_kind: "RESOLUTION",
    source_id: "text-id",
    number: "지결-2026-1",
    title: "사무용품",
    amount: 1000,
    created_at: "2026-09-01",
    used_at: "2026-03-01",
    accounting_date: "2026-03-01",
    budget_month: null,
    approval_status: "승인완료",
    payment_status: "지급완료",
    author_label: "담당자",
    counterparty: "거래처",
    transaction_id: null,
    can_connect: true,
    amounts: null,
    trust_items: [],
    vouchers: [],
  };
  return {
    viewer: { staff: true, permissions: ["ADMIN"] },
    records: [
      base,
      {
        ...base,
        source_kind: "QUICK",
        source_id: "same-text-id",
        number: null,
        title: "개인 사용",
        approval_status: "CONVERTED",
        payment_status: null,
        transaction_id: "connected",
        can_connect: false,
      },
    ],
  };
}
const expenseDetails: OperatingExpenseDetail[] = [
  {
    id: "detail-supplies",
    code: "GENERAL-SUPPLIES",
    groupName: "일반운영비",
    name: "사무용품비",
    budgetItem: "일반운영비>사무용품비",
    status: "CONFIRMED",
    quickExpenseEligible: true,
  },
];
beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.connect.mockResolvedValue({ id: "saved-tx" });
  mocks.update.mockResolvedValue({ id: "same-text-id" });
  mocks.personalUpdate.mockResolvedValue({
    ok: true,
    message: "거래처와 사용내용을 수정했고 변경 이력을 남겼어.",
  });
  mocks.attach.mockResolvedValue({ id: "same-text-id" });
  mocks.review.mockResolvedValue({ id: "same-text-id" });
  window.history.replaceState(null, "", "/finance/expenses?from=home");
});
describe("common original expense workspace", () => {
  it("shows the direct preparation link for the active author administrator", () => {
    const actor = { active: true, display_name: "오학동", permissions: ["ADMIN" as const] };
    const workspace = fixture();
    const { rerender } = render(<ExpenseWorkspacePage workspace={workspace} bankDraftPreparationAllowed={canPrepareBankDraftSubmissions(actor)} />);
    const navigation = within(screen.getByRole("navigation", { name: "지출 업무" }));
    expect(navigation.getByRole("link", { name: "통장 선출금 초안 상신 준비" })).toHaveAttribute("href", "/finance/expense-authorizations");
    rerender(<ExpenseWorkspacePage workspace={workspace} bankDraftPreparationAllowed={canPrepareBankDraftSubmissions({ ...actor, display_name: "장현제" })} />);
    expect(navigation.queryByRole("link", { name: "통장 선출금 초안 상신 준비" })).not.toBeInTheDocument();
    expect(canPrepareBankDraftSubmissions({ ...actor, permissions: ["APPROVE"] })).toBe(false);
    expect(canPrepareBankDraftSubmissions({ ...actor, active: false })).toBe(false);
  });

  it("uses server totals and requests the next page without loading every record", () => {
    const data = fixture();
    data.pagination = {
      totalCount: 120,
      filteredCount: 51,
      kindCounts: { ALL: 120, RESOLUTION: 30, SMALL: 20, QUICK: 20, PERSONAL: 50 },
      page: 1,
      pageSize: 50,
      pageCount: 2,
    };

    render(<ExpenseWorkspacePage workspace={data} />);

    expect(screen.getByText("전체 원본 120건 · 조회 결과 51건")).toBeInTheDocument();
    expect(screen.getByText("1 / 2페이지 · 1–50건 표시")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    expect(mocks.replace).toHaveBeenCalledWith(
      "/finance/expenses?from=home&page=2",
      { scroll: false },
    );
  });

  it("keeps an authorized deep-linked detail available when it is outside the current server page", () => {
    const data = fixture();
    data.pagination = {
      totalCount: 120,
      filteredCount: 120,
      kindCounts: { ALL: 120, RESOLUTION: 30, SMALL: 20, QUICK: 20, PERSONAL: 50 },
      page: 1,
      pageSize: 50,
      pageCount: 3,
    };
    data.selectedRecord = {
      ...data.records[0],
      source_id: "outside-page",
      title: "현재 페이지 밖 상세",
    };

    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="RESOLUTION"
        initialSourceId="outside-page"
      />,
    );

    expect(screen.getByRole("dialog", { name: "선택한 지출 원본 상세창" })).toHaveTextContent("현재 페이지 밖 상세");
  });

  it("shows actual-use dates and sorts them newest-first without substituting registration dates", () => {
    const data = fixture();
    data.records[0] = {
      ...data.records[0],
      title: "이전 사용",
      used_at: "2026-03-01",
      created_at: "2026-09-20",
    };
    data.records[1] = {
      ...data.records[1],
      title: "최근 사용",
      used_at: "2026-08-15",
      created_at: "2026-09-01",
    };
    data.records.push({
      ...data.records[0],
      source_id: "undated",
      title: "사용일 없는 결의",
      used_at: null,
      created_at: "2026-09-21",
    });

    render(<ExpenseWorkspacePage workspace={data} />);

    expect(
      screen.getByRole("columnheader", { name: "사용일" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("2026-08-15").length).toBeGreaterThan(0);
    expect(screen.getAllByText("사용일 미정").length).toBeGreaterThan(0);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("최근 사용");
    expect(rows[2]).toHaveTextContent("이전 사용");
    expect(rows[3]).toHaveTextContent("사용일 없는 결의");
  });
  it("supports registration-date, amount and action-required sorting without mutating records", () => {
    const records = fixture().records;
    records[0] = {
      ...records[0],
      amount: 1000,
      created_at: "2026-09-20",
      approval_status: "승인완료",
    };
    records[1] = {
      ...records[1],
      amount: 9000,
      created_at: "2026-09-01",
      approval_status: "SOURCE_PENDING",
    };
    const originalOrder = records.map((record) => record.source_id);

    expect(sortExpenseRecords(records, "CREATED_DESC")[0].source_id).toBe(
      "text-id",
    );
    expect(sortExpenseRecords(records, "AMOUNT_DESC")[0].source_id).toBe(
      "same-text-id",
    );
    expect(sortExpenseRecords(records, "ACTION_REQUIRED")[0].source_id).toBe(
      "same-text-id",
    );
    expect(records.map((record) => record.source_id)).toEqual(originalOrder);
  });
  it("changes the visible order and preserves the selected sort in the URL", () => {
    const data = fixture();
    data.records[0] = { ...data.records[0], amount: 1000, title: "낮은 금액" };
    data.records[1] = {
      ...data.records[1],
      amount: 9000,
      title: "높은 금액",
    };
    render(<ExpenseWorkspacePage workspace={data} />);

    fireEvent.change(screen.getByLabelText("정렬"), {
      target: { value: "AMOUNT_DESC" },
    });

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("높은 금액");
    expect(new URL(window.location.href).searchParams.get("sort")).toBe(
      "AMOUNT_DESC",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("renders large workspaces in 50-row pages without a server navigation", () => {
    const data = fixture();
    const base = data.records[0];
    data.records = Array.from({ length: 125 }, (_, index) => ({
      ...base,
      source_id: `expense-${String(index + 1).padStart(3, "0")}`,
      title: `지출 ${index + 1}`,
    }));

    render(<ExpenseWorkspacePage workspace={data} />);

    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(51);
    expect(screen.getByText("1 / 3페이지 · 1–50건 표시")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "지출 51" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));

    expect(screen.getByText("2 / 3페이지 · 51–100건 표시")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "지출 51" })).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("page")).toBe("2");
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("opens a deep-linked expense on its containing page and returns there", () => {
    const data = fixture();
    const base = data.records[0];
    data.records = Array.from({ length: 125 }, (_, index) => ({
      ...base,
      source_id: `expense-${String(index + 1).padStart(3, "0")}`,
      title: `지출 ${index + 1}`,
    }));

    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="RESOLUTION"
        initialSourceId="expense-075"
      />,
    );

    expect(screen.getByText("2 / 3페이지 · 51–100건 표시")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "지출 75" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "지출 상세 닫기" }));
    expect(screen.getByRole("button", { name: "지출 75" })).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("page")).toBe("2");
  });
  it("keeps drafting and status-filtered resolution management accessible from expenses", () => {
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialKind="RESOLUTION"
        initialStatus="승인완료"
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    expect(
      screen.getByRole("link", { name: "+ 지출결의 작성" }),
    ).toHaveAttribute("href", "/finance/expense-resolutions?start=advance");
    expect(screen.getByLabelText("결의 승인상태")).toHaveValue("승인완료");
    expect(
      screen.getByRole("link", { name: "결의서 상세 · 수정 · 출력" }),
    ).toHaveAttribute(
      "href",
      "/finance/expense-resolutions?resolutionId=text-id",
    );
    fireEvent.change(screen.getByLabelText("결의 승인상태"), {
      target: { value: "반려" },
    });
    expect(
      screen.getByText("전체 원본 2건 · 조회 결과 0건"),
    ).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("status")).toBe(
      "반려",
    );
  });
  it("links an eligible approver directly to the personal reimbursement review", () => {
    const data = fixture();
    data.viewer.permissions = ["APPROVE"];
    data.records[0] = {
      ...data.records[0],
      source_kind: "PERSONAL",
      source_id: "personal-review",
      budget_month: "2026-03-01",
      approval_status: "SUBMITTED",
      payment_status: null,
      personal_is_applicant: false,
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="PERSONAL"
        initialSourceId="personal-review"
      />,
    );
    expect(screen.getByText("승인 후 지급 연결")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "정산 승인 검토" }),
    ).toHaveAttribute(
      "href",
      "/finance/reimbursements?tab=requests&request=personal-review&month=2026-03&action=APPROVE#reimbursement-request-personal-review",
    );
  });
  it("does not offer an applicant approval of their own reimbursement", () => {
    const data = fixture();
    data.viewer.permissions = ["APPROVE"];
    data.records[0] = {
      ...data.records[0],
      source_kind: "PERSONAL",
      source_id: "own-request",
      budget_month: "2026-03-01",
      approval_status: "SUBMITTED",
      payment_status: null,
      personal_is_applicant: true,
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="PERSONAL"
        initialSourceId="own-request"
      />,
    );
    expect(
      screen.queryByRole("link", { name: "정산 승인 검토" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "개인 정산 신청 화면에서 확인" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("승인 담당자의 처리를 기다리고 있습니다."),
    ).toBeInTheDocument();
  });
  it("links an approved reimbursement to payment for a payment operator", () => {
    const data = fixture();
    data.viewer.permissions = ["PAY"];
    data.records[0] = {
      ...data.records[0],
      source_kind: "PERSONAL",
      source_id: "personal-payment",
      budget_month: "2026-03-01",
      approval_status: "APPROVED",
      payment_status: null,
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="PERSONAL"
        initialSourceId="personal-payment"
      />,
    );
    expect(screen.getByText("지급 거래 연결 대기")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "실제 출금 거래 연결" }),
    ).toHaveAttribute(
      "href",
      "/finance/reimbursements?tab=requests&request=personal-payment&month=2026-03&action=PAY#reimbursement-request-personal-payment",
    );
  });
  it("keeps the original reimbursement budget month when opening its existing page", () => {
    const data = fixture();
    data.records[0] = {
      ...data.records[0],
      source_kind: "PERSONAL",
      budget_month: "2026-03-01",
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="PERSONAL"
        initialSourceId="text-id"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    expect(
      screen.getByRole("link", { name: "기존 개인 대납 정산 화면에서 확인" }),
    ).toHaveAttribute("href", "/finance/reimbursements?month=2026-03");
  });
  it("filters original kind, connection and search with matching counts", () => {
    render(<ExpenseWorkspacePage workspace={fixture()} />);
    fireEvent.click(screen.getByRole("button", { name: "간편지출 1" }));
    expect(
      screen.getByText("전체 원본 2건 · 조회 결과 1건"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("table")).queryByText("사무용품"),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("업무흐름 연결"), {
      target: { value: "UNCONNECTED" },
    });
    expect(
      screen.getByText("전체 원본 2건 · 조회 결과 0건"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "전체 2" }));
    fireEvent.change(screen.getByLabelText("지출 검색"), {
      target: { value: "지결-2026-1" },
    });
    expect(
      screen.getByText("전체 원본 2건 · 조회 결과 1건"),
    ).toBeInTheDocument();
    const params = new URL(window.location.href).searchParams;
    expect(params.get("from")).toBe("home");
    expect(params.get("q")).toBe("지결-2026-1");
  });
  it("explains a pending card source without exposing the internal status code", () => {
    const data = fixture();
    data.records[1] = { ...data.records[1], approval_status: "SOURCE_PENDING" };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="QUICK"
        initialSourceId="same-text-id"
      />,
    );
    const table = within(screen.getByRole("table"));
    const detail = within(screen.getByRole("region", { name: "지출 상세" }));
    expect(table.getByText("카드내역 연결대기")).toBeInTheDocument();
    expect(
      table.queryByText("법인카드 승인내역이 들어오면 실제 거래와 연결해줘."),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText(/법인카드 승인내역이 들어오면 실제 거래와 연결해줘/),
    ).toHaveLength(2);
    expect(detail.getAllByText("카드내역 연결대기").length).toBeGreaterThan(0);
    expect(
      detail.getByText("법인카드 승인내역이 들어오면 실제 거래와 연결해줘."),
    ).toBeInTheDocument();
    expect(screen.queryByText("SOURCE_PENDING")).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "업무흐름 연결" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("업무흐름 연결됨")).toHaveLength(2);
  });
  it("opens its own ID-specific detail and preserves legacy completion without inventing paid amounts", () => {
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    const detail = within(screen.getByRole("region", { name: "지출 상세" }));
    expect(detail.getAllByText("지급완료")).toHaveLength(2);
    expect(detail.queryByText("미지정")).not.toBeInTheDocument();
    expect(detail.queryByText(/누적 실제 지급 0원/)).not.toBeInTheDocument();
    fireEvent.click(detail.getByRole("tab", { name: "연결 현황" }));
    expect(
      detail.getByRole("link", { name: "기존 지출결의 화면에서 확인" }),
    ).toHaveAttribute(
      "href",
      "/finance/expense-resolutions?resolutionId=text-id",
    );
    expect(
      detail.getByText(/선택한 유형의 원본 화면으로 이동/),
    ).toBeInTheDocument();
  });
  it("shows the original written content as a labeled readable section", () => {
    const data = fixture();
    data.records[0] = {
      ...data.records[0],
      usage_description: "조합 사무실에서 사용할 복사용지 구매",
      memo: "납품 확인 후 지급",
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    const detail = within(screen.getByRole("region", { name: "지출 상세" }));
    const written = within(detail.getByRole("region", { name: "작성 내용" }));
    expect(written.getByText("지출 사유")).toBeInTheDocument();
    expect(
      written.getByText("조합 사무실에서 사용할 복사용지 구매"),
    ).toBeInTheDocument();
    expect(written.getByText("메모")).toBeInTheDocument();
    expect(written.getByText("납품 확인 후 지급")).toBeInTheDocument();
  });
  it("opens an A4 preview from the floating detail without replacing the expense list", () => {
    const browserPrint = vi.spyOn(window, "print").mockImplementation(() => {});
    const data = fixture();
    data.records[0] = {
      ...data.records[0],
      usage_description: "조합 사무실에서 사용할 복사용지 구매",
      evidence_files: [
        {
          ocr_job_id: "ocr-1",
          file_name: "receipt.pdf",
          content_type: "application/pdf",
          storage_path: "expenses/receipt.pdf",
          evidence_type: "영수증",
          status: "COMPLETED",
          stage: "COMPLETED",
          progress: 100,
          result_data: {},
          error_message: null,
          created_at: "2026-09-01",
        },
      ],
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );

    fireEvent.click(
      within(screen.getByRole("region", { name: "지출 상세" })).getByRole(
        "button",
        { name: "인쇄" },
      ),
    );

    const preview = screen.getByRole("dialog", {
      name: "지출 A4 출력 미리보기",
    });
    expect(preview).toHaveTextContent("지출결의 원본 확인서 출력 미리보기");
    expect(preview).toHaveTextContent("조합 사무실에서 사용할 복사용지 구매");
    expect(preview).toHaveTextContent("receipt.pdf · 영수증 · OCR 완료");
    expect(
      within(preview).getByRole("link", { name: "정식 결의서 출력 화면" }),
    ).toHaveAttribute(
      "href",
      "/finance/expense-resolutions?resolutionId=text-id",
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    fireEvent.click(
      within(preview).getByRole("button", { name: "브라우저 인쇄" }),
    );
    expect(browserPrint).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(preview).getByRole("button", { name: "출력 미리보기 닫기" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "지출 A4 출력 미리보기" }),
    ).not.toBeInTheDocument();
    browserPrint.mockRestore();
  });
  it("uses the selected expense type and source route in the A4 preview", () => {
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="QUICK"
        initialSourceId="same-text-id"
      />,
    );

    fireEvent.click(
      within(screen.getByRole("region", { name: "지출 상세" })).getByRole(
        "button",
        { name: "인쇄" },
      ),
    );

    const preview = screen.getByRole("dialog", {
      name: "지출 A4 출력 미리보기",
    });
    expect(preview).toHaveTextContent("간편지출 기록서 출력 미리보기");
    expect(
      within(preview).getByRole("link", { name: "원본 화면 열기" }),
    ).toHaveAttribute("href", "/finance/quick-expenses");
  });
  it("labels a personal reimbursement purpose clearly instead of leaving it only in the title", () => {
    const data = fixture();
    data.records[0] = {
      ...data.records[0],
      source_kind: "PERSONAL",
      personal_purpose: "안내문 발송 우편요금",
      usage_description: "안내문 발송 우편요금",
    };
    render(
      <ExpenseWorkspacePage
        workspace={data}
        initialSourceKind="PERSONAL"
        initialSourceId="text-id"
      />,
    );
    const written = within(
      screen.getByRole("region", { name: "작성 내용" }),
    );
    expect(written.getByText("업무 목적")).toBeInTheDocument();
    expect(written.getByText("안내문 발송 우편요금")).toBeInTheDocument();
    const evidence = within(
      screen.getByRole("region", { name: "첨부 증빙" }),
    );
    expect(evidence.getByTestId("personal-evidence-preview")).toHaveTextContent(
      "거래처|/finance/reimbursements/evidence?id=text-id",
    );
    expect(
      evidence.getByRole("link", { name: "원본 새 창에서 열기" }),
    ).toHaveAttribute(
      "href",
      "/finance/reimbursements/evidence?id=text-id",
    );
    expect(
      screen.getAllByRole("region", { name: "첨부 증빙" }),
    ).toHaveLength(1);
  });
  it("connects the existing source once and reads back the saved transaction without duplicate original rows", async () => {
    const workspace = fixture();
    const rendered = render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    fireEvent.click(screen.getByRole("button", { name: "원본 연결" }));
    await waitFor(() => expect(mocks.connect).toHaveBeenCalledTimes(1));
    expect(mocks.connect).toHaveBeenCalledWith(
      "RESOLUTION",
      "text-id",
      expect.any(String),
    );
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    workspace.records[0] = {
      ...workspace.records[0],
      transaction_id: "saved-tx",
      can_connect: false,
      amounts: {
        amount: 1000,
        paid: null,
        known_new_paid: 0,
        remaining: null,
        balance: null,
        overpaid: null,
        requestable: null,
        pending: 0,
        approved: 0,
        approved_unpaid: 0,
        payment_review_required: true,
        legacy_payment_complete: true,
      },
    };
    rendered.rerender(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    expect(
      screen.queryByRole("button", { name: "원본 연결" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/누적 실제 지급 확인 필요/)).toBeInTheDocument();
    expect(
      screen.getByText("전체 원본 2건 · 조회 결과 2건"),
    ).toBeInTheDocument();
  });
  it("keeps selected original and retries the same key on failure", async () => {
    mocks.connect.mockRejectedValueOnce(new Error("일시적 연결 실패"));
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    fireEvent.click(screen.getByRole("button", { name: "원본 연결" }));
    await screen.findByText("일시적 연결 실패");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "원본 연결" }),
      ).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "원본 연결" }));
    await waitFor(() => expect(mocks.connect).toHaveBeenCalledTimes(2));
    expect(mocks.connect.mock.calls[0]).toEqual(mocks.connect.mock.calls[1]);
  });
  it("prevents a double click while the enrollment is unresolved", async () => {
    let resolve!: (value: { id: string }) => void;
    mocks.connect.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    const button = screen.getByRole("button", { name: "원본 연결" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ id: "saved" }));
  });
  it("keeps document links on supported query parameters and separates original usage from payment", () => {
    const workspace = fixture();
    workspace.records[0].vouchers = [
      {
        id: "voucher-1",
        voucher_no: "회계-1",
        status: "승인대기",
        source_kind: "RECOGNITION",
      },
    ];
    workspace.records[0].trust_items = [
      {
        id: "item",
        request_id: "request-1",
        request_no: "신탁-1",
        status: "PARTIAL",
        requested_amount: 1000,
        approved_amount: 500,
        paid_amount: 200,
        needs_review: true,
      },
    ];
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    expect(screen.getByRole("link", { name: "회계-1" })).toHaveAttribute(
      "href",
      "/finance?voucherId=voucher-1",
    );
    expect(screen.getByRole("link", { name: "신탁-1" })).toHaveAttribute(
      "href",
      "/finance/trust?request=request-1",
    );
    expect(screen.getByText("재검토 필요")).toBeInTheDocument();
  });
  it("starts from real existing forms and explicitly leaves unified advance settlement unfinished", () => {
    render(<ExpenseWorkspacePage workspace={fixture()} />);
    fireEvent.click(screen.getByRole("button", { name: "앞으로 지급할 거래" }));
    expect(
      screen.getByRole("link", { name: "사전 지출결의 작성" }),
    ).toHaveAttribute("href", "/finance/expense-resolutions?start=advance");
    fireEvent.click(
      screen.getByRole("button", { name: "이미 사용하거나 지급한 거래" }),
    );
    expect(
      screen.getByRole("link", { name: "결의 생략 근거가 있는 간편지출 등록" }),
    ).toHaveAttribute("href", "/finance/quick-expenses");
    fireEvent.click(
      screen.getByRole("button", { name: "먼저 지급한 돈의 정산" }),
    );
    expect(
      screen.getByText(
        /정산 확정·예산 반영·추가 지급 실행은 정책 확인 전까지 제한/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /저장/ }),
    ).not.toBeInTheDocument();
  });
  it("does not offer staff drafting and accounting links to ordinary applicants", () => {
    const workspace = fixture();
    workspace.viewer = { staff: false, permissions: [] };
    workspace.records = [
      {
        ...workspace.records[0],
        source_kind: "PERSONAL",
        source_id: "own",
        number: null,
      },
    ];
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="PERSONAL"
        initialSourceId="own"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "이미 사용하거나 지급한 거래" }),
    );
    expect(
      screen.getByRole("link", { name: "개인이 먼저 쓴 경비 정산 신청" }),
    ).toHaveAttribute("href", "/finance/reimbursements");
    expect(
      screen.queryByRole("link", { name: /간편지출 등록/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "연결 현황" }));
    expect(
      screen.queryByRole("link", { name: "제목으로 지급 목록 확인" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "원본 연결" }),
    ).toBeInTheDocument();
  });
  it("selects rows into the side panel and closes back to the selected row", async () => {
    render(<ExpenseWorkspacePage workspace={fixture()} />);
    const source = screen.getByRole("button", { name: "사무용품" });
    fireEvent.click(source);
    expect(source.closest("tr")).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("dialog", {
      name: "선택한 지출 원본 상세창",
    });
    expect(panel).toHaveFocus();
    expect(panel).toHaveAttribute("aria-modal", "false");
    expect(screen.getByRole("region", { name: "지출 원본 목록" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "상세 패널 배경 닫기" }),
    ).not.toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("source_kind")).toBe(
      "RESOLUTION",
    );
    fireEvent.click(screen.getByRole("button", { name: "지출 상세 닫기" }));
    await waitFor(() => expect(source).toHaveFocus());
    expect(source.closest("tr")).toHaveAttribute("aria-selected", "false");
    expect(window.location.pathname + window.location.search).toBe(
      "/finance/expenses?from=home",
    );
  });
  it("moves through the filtered list without closing the detail panel", () => {
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    expect(screen.getByRole("button", { name: "이전 지출" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "다음 지출" }));
    expect(
      screen.getByRole("heading", { name: "개인 사용" }),
    ).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("source_kind")).toBe(
      "QUICK",
    );
    fireEvent.keyDown(window, { altKey: true, key: "ArrowLeft" });
    expect(
      screen.getByRole("heading", { name: "사무용품" }),
    ).toBeInTheDocument();
  });
  it("hides the detail area initially and reveals it only after selecting an expense", () => {
    render(<ExpenseWorkspacePage workspace={fixture()} />);
    expect(
      screen.queryByRole("dialog", {
        name: "선택한 지출 원본 상세창",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "목록에서 원본을 선택하면 상세와 연결 현황을 확인할 수 있어.",
      ),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "사무용품" }));
    expect(
      screen.getByRole("dialog", { name: "선택한 지출 원본 상세창" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "개인 사용" }));
    expect(screen.getByRole("heading", { name: "개인 사용" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "선택한 지출 원본 상세창" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "상세창 왼쪽 배치" }));
    expect(screen.getByRole("dialog", { name: "선택한 지출 원본 상세창" })).toHaveAttribute("data-placement", "LEFT");
  });
  it("shows small expenses as a first-class source and opens their original detail", () => {
    const workspace = fixture();
    workspace.records.push({
      ...workspace.records[0],
      source_kind: "SMALL",
      source_id: "small-1",
      number: null,
      title: "복사용지",
      used_at: "2026-09-18",
      budget_month: "2026-09-01",
      approval_status: "PENDING",
      payment_status: null,
      can_connect: false,
    });
    render(<ExpenseWorkspacePage workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "소액지출 1" }));
    expect(
      screen.getByText("전체 원본 3건 · 조회 결과 1건"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "복사용지" }));
    expect(
      screen.getByRole("link", { name: "소액지출 상세 · 처리" }),
    ).toHaveAttribute(
      "href",
      "/finance/expenses/small?month=2026-09&id=small-1",
    );
  });
  it("closes the side panel with Escape", () => {
    render(
      <ExpenseWorkspacePage
        workspace={fixture()}
        initialSourceKind="RESOLUTION"
        initialSourceId="text-id"
      />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", {
        name: "선택한 지출 원본 상세창",
      }),
    ).not.toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe(
      "/finance/expenses?from=home",
    );
  });
  it("reviews saved receipt OCR before updating quick-expense text and preserves the original amount", async () => {
    const workspace = fixture();
    workspace.records[1] = {
      ...workspace.records[1],
      title: "사무용품",
      amount: 14000,
      counterparty: "다이소",
      updated_at: "2026-09-08T08:00:00Z",
      evidence_files: [
        {
          ocr_job_id: "job-1",
          file_name: "영수증.jpg",
          content_type: "image/jpeg",
          storage_path: "org/user/receipt.jpg",
          evidence_type: "영수증",
          status: "COMPLETED",
          stage: "COMPLETED",
          progress: 100,
          result_data: {
            issuer: "(주)아성다이소봉천본점",
            totalAmount: 15000,
            items: [{ itemName: "서류꽂이" }, { itemName: "건전지" }],
          },
          error_message: null,
          created_at: "2026-09-08",
        },
      ],
    };
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        expenseDetails={expenseDetails}
        initialSourceKind="QUICK"
        initialSourceId="same-text-id"
      />,
    );
    expect(
      screen.getByText(/원본 14,000원과 OCR 금액 15,000원이 달라/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "OCR 결과를 내용 수정에 반영" }),
    );
    expect(screen.getByLabelText("사용내용")).toHaveValue("서류꽂이, 건전지");
    expect(screen.getByLabelText("거래처")).toHaveValue(
      "(주)아성다이소봉천본점",
    );
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith({
        id: "same-text-id",
        usageDescription: "서류꽂이, 건전지",
        counterparty: "(주)아성다이소봉천본점",
        budgetItem: "일반운영비>사무용품비",
        expenseDetailId: "detail-supplies",
        expectedUpdatedAt: "2026-09-08T08:00:00Z",
        operationKey: expect.any(String),
      }),
    );
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty("amount");
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
  });
  it("records an explicit decision for alternative evidence", async () => {
    const workspace = fixture();
    workspace.records[1] = {
      ...workspace.records[1],
      evidence_review_status: "REVIEW_REQUIRED",
      missing_evidence_reason: "영수증 분실",
      evidence_files: [
        {
          ocr_job_id: "job-1",
          file_name: "주문내역.jpg",
          content_type: "image/jpeg",
          storage_path: "org/user/order.jpg",
          evidence_type: "주문내역",
          status: "COMPLETED",
          stage: "COMPLETED",
          progress: 100,
          result_data: {},
          error_message: null,
          created_at: "2026-09-08",
        },
      ],
    };
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="QUICK"
        initialSourceId="same-text-id"
      />,
    );
    fireEvent.change(screen.getByLabelText("증빙 처리 사유"), {
      target: { value: "카드 승인내역과 주문내역 확인" },
    });
    fireEvent.click(screen.getByRole("button", { name: "증빙 확인·완료" }));
    await waitFor(() =>
      expect(mocks.review).toHaveBeenCalledWith({
        id: "same-text-id",
        decision: "APPROVE_EVIDENCE",
        reason: "카드 승인내역과 주문내역 확인",
        operationKey: expect.any(String),
      }),
    );
  });
  it("edits an eligible personal source without changing protected amount and date fields", async () => {
    const workspace = fixture();
    workspace.records[0] = {
      ...workspace.records[0],
      source_kind: "PERSONAL",
      source_id: "personal",
      title: "기존 거래처 · 기존 내용",
      counterparty: "기존 거래처",
      approval_status: "SUBMITTED",
      personal_purpose: "기존 내용",
      personal_updated_at: "2026-09-18T00:00:00Z",
      personal_can_edit: true,
    };
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="PERSONAL"
        initialSourceId="personal"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "거래처·사용내용 수정" }),
    );
    fireEvent.change(screen.getByLabelText("거래처"), {
      target: { value: "새 거래처" },
    });
    fireEvent.change(screen.getByLabelText("사용내용"), {
      target: { value: "새 사용내용" },
    });
    fireEvent.change(screen.getByLabelText("수정 사유"), {
      target: { value: "상호 오기" },
    });
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    await waitFor(() =>
      expect(mocks.personalUpdate).toHaveBeenCalledWith({
        id: "personal",
        merchant: "새 거래처",
        purpose: "새 사용내용",
        reason: "상호 오기",
        expectedUpdatedAt: "2026-09-18T00:00:00Z",
      }),
    );
    expect(mocks.personalUpdate.mock.calls[0][0]).not.toHaveProperty("amount");
    expect(mocks.personalUpdate.mock.calls[0][0]).not.toHaveProperty("usedOn");
  });
  it("shows a safe personal edit error without refreshing stale data", async () => {
    mocks.personalUpdate.mockResolvedValue({
      ok: false,
      message: "변경된 거래처 또는 사용내용이 없습니다.",
    });
    const workspace = fixture();
    workspace.records[0] = {
      ...workspace.records[0],
      source_kind: "PERSONAL",
      source_id: "personal",
      counterparty: "기존 거래처",
      approval_status: "SUBMITTED",
      personal_purpose: "기존 내용",
      personal_updated_at: "2026-09-18T00:00:00Z",
      personal_can_edit: true,
    };
    render(
      <ExpenseWorkspacePage
        workspace={workspace}
        initialSourceKind="PERSONAL"
        initialSourceId="personal"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "거래처·사용내용 수정" }),
    );
    fireEvent.change(screen.getByLabelText("수정 사유"), {
      target: { value: "확인" },
    });
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    expect(
      await screen.findByText("변경된 거래처 또는 사용내용이 없습니다."),
    ).toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
