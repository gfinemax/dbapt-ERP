import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { registeredAccountSubjects } from "@/features/basic-info/account-subject-data";
import { BankTransactionUploadPage } from "./bank-transaction-upload-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const testBankAccounts = [
  {
    accountName: "국민은행 신탁계좌",
    accountNo: "123456-78-901234",
    accountType: "신탁계좌" as const,
    bankName: "KB국민은행",
    createdAt: "2026-06-01",
    id: "bank-001",
    lastSyncedAt: "2026-06-06 08:10",
    status: "정상" as const,
    unmatchedCount: 5,
    usageStatus: "사용" as const,
  },
  {
    accountName: "국민은행 운영계좌",
    accountNo: "987654-32-100000",
    accountType: "운영계좌" as const,
    bankName: "KB국민은행",
    createdAt: "2026-06-02",
    id: "bank-002",
    lastSyncedAt: "2026-06-06 08:08",
    status: "정상" as const,
    unmatchedCount: 3,
    usageStatus: "사용" as const,
  },
];

describe("BankTransactionUploadPage", () => {
  it("keeps the authenticated user identity in the header", () => {
    const logoutAction = vi.fn();
    render(
      <BankTransactionUploadPage
        initialBankAccounts={testBankAccounts}
        logoutAction={logoutAction}
        userLabel="오학동"
      />,
    );
    expect(screen.getByText("오학동")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "로그인 필요" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });

  it("shows a login handoff without sample bank data when access is unavailable", () => {
    render(<BankTransactionUploadPage accessError="정산 업무 로그인이 필요합니다." initialAccountSubjects={[]} initialBankAccounts={[]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("정산 업무 로그인이 필요합니다.");
    expect(screen.getByRole("link", { name: "정산 업무 로그인" })).toHaveAttribute("href", "/finance");
    expect(screen.queryByText("국민은행 운영계좌")).not.toBeInTheDocument();
  });

  it("previews pasted bank transactions and prioritizes uploaded 항 and 목 for account matching", async () => {
    render(<BankTransactionUploadPage initialAccountSubjects={registeredAccountSubjects} initialBankAccounts={testBankAccounts} />);

    expect(screen.getByRole("heading", { name: "은행 거래 업로드" })).toBeInTheDocument();
    const account = screen.getByLabelText("업로드 대상 계좌");
    expect(account).toHaveValue("");
    fireEvent.change(account, { target: { value: "bank-002" } });

    fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"), {
      target: {
        value:
          "항\t목\t거래일자\t거래시간\t거래종류\t적요\t입금\t출금\t잔액\t취급점\n운영비\t세무비\t2026/07/04\t10:31\t지급\t한빛세무회계\t\t3,300,000\t12,000,000\t우리은행\n분양제비용\tM/H 설치비\t2026/07/05\t11:00\t지급\t모델하우스 설치\t\t900,000\t11,100,000\t신한은행",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));

    expect(await screen.findByText("세무비")).toBeInTheDocument();
    expect(screen.getByText("업로드분류")).toBeInTheDocument();
    expect(screen.getByText("M/H 설치비")).toBeInTheDocument();
    expect(screen.getByText("신규후보")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "KB국민은행 · 국민은행 운영계좌 · 끝 0000" })).toBeInTheDocument();
    expect(screen.getByLabelText("계좌별 입출금 합계")).toHaveTextContent("출금 2건 4,200,000원");
  });

  it("allows xlsx files from the file picker", () => {
    render(<BankTransactionUploadPage initialBankAccounts={testBankAccounts} />);

    expect(screen.getByLabelText("CSV/TSV/엑셀 파일 선택")).toHaveAttribute("accept", ".csv,.tsv,.txt,.xlsx");
  });

  it("shows the audited sheet enrichment separately from the current empty preview", () => {
    render(
      <BankTransactionUploadPage
        initialBankAccounts={testBankAccounts}
        initialSheetImportHistory={[{
          actorLabel: "오학동",
          bankAccountId: "bank-001",
          batchId: "batch-76",
          currentTransactionCount: 76,
          erpOnlyCount: 0,
          fieldOverrideCount: 57,
          googleSheetSourceCount: 19,
          importedAt: "2026-11-08T01:00:38.67399+00:00",
          insertedCount: 19,
          ledgerSourceCount: 57,
          manualMatchCount: 2,
          matchedCount: 57,
          otherSourceCount: 0,
          sourceDepositTotal: 490965191,
          sourceDocumentId: "sheet-document-id",
          sourceRowCount: 76,
          sourceSheet: "시트1",
          sourceWithdrawalTotal: 489147570,
          skippedCount: 1,
        }]}
      />,
    );

    const historyControl = screen.getByText("최근 업로드·증분 반영 이력");
    const sheetControl = screen.getByText("Google 시트 보정·증분 반영");
    const input = screen.getByRole("region", { name: "거래내역 입력" });
    const preview = screen.getByRole("region", { name: "업로드 미리보기" });
    expect(input.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(preview.compareDocumentPosition(historyControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(preview.compareDocumentPosition(sheetControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(historyControl.closest("details")).not.toHaveAttribute("open");
    expect(sheetControl.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(historyControl);
    const history = screen.getByRole("region", { name: "최근 업로드·증분 반영 이력" });
    expect(within(history).getByText("국민은행 신탁계좌 · KB국민은행 (12345)")).toBeInTheDocument();
    expect(within(history).getByText("담당자 오학동 · 원본 시트1 76행")).toBeInTheDocument();
    expect(within(history).getByText("전체 ERP 거래")).toBeInTheDocument();
    expect(within(history).getByText("Ledger 원본 연계")).toBeInTheDocument();
    expect(within(history).getByText("Google 시트 신규")).toBeInTheDocument();
    expect(within(history).getByText("기타 원본")).toBeInTheDocument();
    expect(within(history).getByText("76건")).toBeInTheDocument();
    expect(within(history).getByText("57건")).toBeInTheDocument();
    expect(within(history).getByText("19건")).toBeInTheDocument();
    expect(within(history).getByText("0건")).toBeInTheDocument();
    expect(within(history).getByText("이번 반영: 기존 연결 57건 · 신규 추가 19건")).toBeInTheDocument();
    expect(within(history).getByRole("link", { name: "ERP 거래 보기" })).toHaveAttribute("href", "/finance/bank-transactions?accountId=bank-001");
    expect(within(history).getByRole("link", { name: "원본 시트" })).toHaveAttribute("href", "https://docs.google.com/spreadsheets/d/sheet-document-id/edit");
    expect(screen.getByText("미리보기 거래").parentElement).toHaveTextContent("0건");
  });

  it("highlights bank transaction upload in the integration settings detail menu", () => {
    render(<BankTransactionUploadPage />);

    const detailMenu = screen.getByRole("navigation", { name: "회계·자금 상세 메뉴" });
    expect(within(detailMenu).getByRole("link", { name: "은행 거래 업로드" })).toHaveAttribute("aria-current", "page");
    expect(within(detailMenu).getByRole("link", { name: "Ledger 원장 연동" })).toHaveAttribute("href", "/finance/bank-auto-matching");
  });

  it("sends preview rows to the save action without creating vouchers", async () => {
    const createBankTransactions = vi.fn().mockResolvedValue({ duplicateCount: 0, importedCount: 1, transactions: [{ id: "bank-transaction-1", isWithdrawal: true }] });
    render(<BankTransactionUploadPage createBankTransactions={createBankTransactions} initialAccountSubjects={registeredAccountSubjects} initialBankAccounts={testBankAccounts} />);

    fireEvent.change(screen.getByLabelText("업로드 대상 계좌"), { target: { value: "bank-002" } });
    const tableText = "항\t목\t거래일자\t거래시간\t거래종류\t적요\t입금\t출금\t잔액\t거래점\n운영비\t세무비\t2026/07/04\t10:31\t지급\t한빛세무회계\t\t3,300,000\t12,000,000\t우리은행";
    fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"), {
      target: { value: tableText },
    });
    fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
    fireEvent.click(screen.getByRole("button", { name: "거래내역 저장" }));

    expect(createBankTransactions).toHaveBeenCalledWith({ tableText, bankAccountId: "bank-002", accountMappings: {} });
    expect(await screen.findByText("신규 1건을 저장했고 중복 제외 0건을 기록했습니다. 지출결의 최종 승인 후 거래별 전표를 자동 생성하며 확인 필요 계정만 검토합니다.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "1번 출금거래 사후결의 초안 작성" })).toHaveAttribute("href", "/finance/exp?bankTransactionId=bank-transaction-1");
    expect(screen.getByRole("link", { name: "1번 출금거래 간편 등록" })).toHaveAttribute("href", "/finance/quick-expenses?method=bank-transfer&sourceId=bank-transaction-1");
  });

  it("previews and applies an audited Ledger replacement only after all guards pass", async () => {
    const loadReplacement = vi.fn().mockResolvedValue({
      blocker_count: 0,
      blockers: {},
      deposit_total: 260302774,
      first_transaction_at: "2020-05-02T00:00:00+09:00",
      last_transaction_at: "2023-03-18T00:00:00+09:00",
      ledger_account_ids: ["5"],
      ready: true,
      target_count: 133,
      withdrawal_total: 161042710,
    });
    const applyReplacement = vi.fn().mockResolvedValue({
      batch_id: "replacement-batch",
      replaced_count: 133,
      replacement_count: 1,
      replacement_deposit_total: 100,
      replacement_withdrawal_total: 0,
    });
    render(
      <BankTransactionUploadPage
        applyBankTransactionReplacement={applyReplacement}
        initialBankAccounts={testBankAccounts}
        loadBankTransactionReplacementPreview={loadReplacement}
      />,
    );

    fireEvent.change(screen.getByLabelText("업로드 대상 계좌"), { target: { value: "bank-002" } });
    fireEvent.change(screen.getByLabelText("업로드 방식"), { target: { value: "replace" } });
    expect(await screen.findByText("교체 대상 133건")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"), {
      target: {
        value: "거래고유번호\t거래일자\t거래시간\t거래구분\t적요\t입금액\t출금액\t거래후잔액\t항목구분\nW-1\t2026/09/08\t10:00\t입금\t새 원장\t100\t0\t100\t조합원 분담금 입금",
      },
    });
    fireEvent.change(screen.getByLabelText("원장 교체 사유"), {
      target: { value: "기존 Ledger 이관 오류 원장을 검증된 은행 원장으로 교체" },
    });
    fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
    fireEvent.click(screen.getByRole("button", { name: "오류 원장 교체 확정" }));

    expect(applyReplacement).toHaveBeenCalledWith(expect.objectContaining({
      bankAccountId: "bank-002",
      expectedOldCount: 133,
      reason: "기존 Ledger 이관 오류 원장을 검증된 은행 원장으로 교체",
      tableText: expect.stringContaining("새 원장\t100\t0\t100\t조합원 분담금 입금"),
    }));
    expect(await screen.findByText(/기존 오류 원장 133건을 사용 제외하고 새 원장 1건을 등록/)).toBeInTheDocument();
  });

});

it("does not fabricate account subjects when the internal master is empty", async () => {
  render(<BankTransactionUploadPage initialAccountSubjects={[]} initialBankAccounts={testBankAccounts} />);
  fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"), {
    target: { value: "거래일자\t출금\t적요\t목\n2026/09/08\t10000\t세무대리 수수료\t세무비" },
  });
  fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
  expect(await screen.findByText("신규후보")).toBeInTheDocument();
  expect(screen.queryByText("업로드분류")).not.toBeInTheDocument();
});

it("blocks ambiguous and misaligned rows with original line numbers", () => {
  const save = vi.fn();
  render(<BankTransactionUploadPage initialBankAccounts={testBankAccounts} createBankTransactions={save} />);
  fireEvent.change(screen.getByLabelText("업로드 대상 계좌"), { target: { value: "bank-002" } });
  fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"), { target: { value: [
    "거래일자,입금,출금,잔액,적요",
    "2026/12/26,0,94,000,499,000,거래처",
    "",
    "2026/12/25,100,100,100,모호거래",
  ].join("\n") } });
  fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
  expect(screen.getByRole("alert")).toHaveTextContent("2행 · 열 개수가 헤더와 다릅니다");
  expect(screen.getByRole("alert")).toHaveTextContent("4행 · 입금·출금 중 한쪽에만 양수 금액");
  expect(screen.getByRole("link", { name: "원본 입력으로 이동" })).toHaveAttribute("href", "#bank-upload-table");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  const saveButton = screen.getByRole("button", { name: "거래내역 저장" });
  expect(saveButton).toBeDisabled();
  fireEvent.click(saveButton);
  expect(save).not.toHaveBeenCalled();
});

it("reports duplicate rows separately and only offers actions for newly saved withdrawals", async () => {
 const save = vi.fn().mockResolvedValue({duplicateCount:2,importedCount:0,transactions:[]});
 render(<BankTransactionUploadPage initialBankAccounts={testBankAccounts} createBankTransactions={save} />);
 fireEvent.change(screen.getByLabelText("업로드 대상 계좌"), { target: { value: "bank-002" } });
 fireEvent.change(screen.getByLabelText("거래내역 표 붙여넣기"),{target:{value:"거래일자\t출금\t적요\n2026/09/08\t100\t기존거래\n2026/09/08\t100\t기존거래"}});
 fireEvent.click(screen.getByRole("button",{name:"미리보기 생성"}));
 fireEvent.click(screen.getByRole("button",{name:"거래내역 저장"}));
 expect(await screen.findByText(/신규 0건을 저장했고 중복 제외 2건/)).toBeInTheDocument();
 expect(screen.queryByRole("link",{name:/사후결의 초안 작성/})).not.toBeInTheDocument();
});

it("previews quoted CSV, maps multiple accounts, and checks the original total before saving", async () => {
  const save = vi.fn().mockResolvedValue({ duplicateCount: 0, importedCount: 2, transactions: [] });
  render(<BankTransactionUploadPage initialBankAccounts={testBankAccounts} createBankTransactions={save} />);
  const text = [
    "거래일시,계좌번호,계좌구분,적요,입금액(원),출금액(원),잔액",
    '2026-12-26 12:36:46,123-45678901234,신탁,"납부, 확인",0,"94,000","499,000"',
    '2026-12-25 16:42:57,,운영비,"거래처 ""정산""\n둘째 줄","40,460",0,"593,000"',
    '합계,,,,"40,460","94,000",',
  ].join("\r\n");
  const table = screen.getByLabelText("거래내역 표 붙여넣기");
  fireEvent.change(table, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
  expect(screen.getByText("납부, 확인").closest("tr")).toHaveTextContent("94,000원");
  expect(screen.getByText(/거래처 "정산"/).closest("tr")).toHaveTextContent("40,460원");
  expect(screen.getByLabelText("원본 계좌 · 끝 1234")).toHaveValue("bank-001");
  const saveButton = screen.getByRole("button", { name: "거래내역 저장" });
  expect(saveButton).toBeDisabled();
  fireEvent.change(screen.getByLabelText("운영비"), { target: { value: "bank-002" } });
  expect(screen.getByText(/원본 합계 일치/)).toBeInTheDocument();
  expect(screen.getByLabelText("계좌별 입출금 합계")).toHaveTextContent("입금 1건 40,460원");
  fireEvent.click(saveButton);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    bankAccountId: "",
    accountMappings: { "number:12345678901234:": "bank-001", "label:운영비": "bank-002" },
  }));
  expect(await screen.findByText(/신규 2건을 저장/)).toBeInTheDocument();

  fireEvent.change(table, { target: { value: text.replace('"40,460","94,000",', '"40,460","94,001",') } });
  expect(saveButton).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "미리보기 생성" }));
  expect(screen.getByRole("alert")).toHaveTextContent("5행 · 원본 출금 합계와 거래 행의 합계가 일치하지 않습니다.");
  expect(saveButton).toBeDisabled();
});
