import { describe, expect, it } from "vitest";
import { registeredAccountSubjects } from "@/features/basic-info/account-subject-data";
import {
  inferTransactionKind,
  detectBankTransactionColumns,
  parseBankTransactionRows,
  recommendAccountSubjectForTransaction,
  resolveBankTransactionColumns,
  validateBankTransactionReplacementHeaders,
  validateBankTransactionReplacementRows,
} from "./bank-transaction-import";

describe("bank transaction import", () => {
  it("keeps transaction counterparties separate from branches and never uses an expense keyword on incoming funds", () => {
    const [row] = parseBankTransactionRows({
      accountSubjects: registeredAccountSubjects,
      headers: ["거래일자", "적요", "입금액", "거래점", "거래처명"],
      rows: [["2026.12.26", "통신비", "100", "한빛은행", "한빛상사"]],
      selectedBankAccountId: "bank-1", selectedBankAccountName: "운영계좌",
    });
    expect(row).toMatchObject({ counterparty: "한빛상사", branchName: "한빛은행", recommendedAccountSubjectId: null });
  });

  it("keeps a separate memo without hiding duplicate columns or breaking memo-only statements", () => {
    expect(resolveBankTransactionColumns(["메모", "적요"])).toEqual({
      columns: { description: 1, memo: 0 }, duplicates: [],
    });
    expect(detectBankTransactionColumns(["메모"]).description).toBe(0);
    expect(resolveBankTransactionColumns(["적요", "거래내용", "메모", "메모", "출금", "출금액"]).duplicates)
      .toEqual(["거래내용", "메모", "출금액"]);

    const [row] = parseBankTransactionRows({
      accountSubjects: [],
      headers: ["거래일자", "적요", "출금액", "메모"],
      rows: [["2026.12.26", "문구점", "94,000", "회의 준비"]],
      selectedBankAccountId: "bank-1",
      selectedBankAccountName: "운영계좌",
    });
    expect(row.description).toBe("문구점");
    expect(row.raw["메모"]).toBe("회의 준비");
  });

  it("recognizes the exact post office withdrawal regardless of the uploaded label", () => {
    const input = { accountSubjects: registeredAccountSubjects, branchName: "", description: "우정사업본부 (우체국)",
      transactionKind: "출금" as const, uploadedAccountTitle: "지급수수료" };
    expect(recommendAccountSubjectForTransaction(input).recommendedAccountSubjectName).toBe("도서인쇄비");
    expect(recommendAccountSubjectForTransaction({ ...input, transactionKind: "입금" }).recommendedAccountSubjectName).toBe("지급수수료");
  });
  it("routes outgoing post to printing without reclassifying deposits or financial services", () => {
    const input = { accountSubjects: registeredAccountSubjects, branchName: "", description: "납입금 우편발송",
      transactionKind: "출금" as const, uploadedAccountTitle: "통신비" };
    expect(recommendAccountSubjectForTransaction(input).recommendedAccountSubjectName).toBe("도서인쇄비");
    expect(recommendAccountSubjectForTransaction({ ...input, transactionKind: "입금" }).recommendedAccountSubjectName).toBe("통신비");
    expect(recommendAccountSubjectForTransaction({ ...input, description: "우체국보험" }).recommendedAccountSubjectName).not.toBe("도서인쇄비");
  });
  it("detects flexible bank transaction column aliases including 항, 목, and 취급점", () => {
    expect(detectBankTransactionColumns(["항", "목", "거래일자", "거래시간", "거래종류", "적요", "입금", "출금", "잔액", "취급점"])).toEqual({
      balanceAmount: 8,
      branchName: 9,
      depositAmount: 6,
      description: 5,
      transactionDate: 2,
      transactionKind: 4,
      transactionTime: 3,
      uploadedAccountTitle: 1,
      uploadedMajorCategory: 0,
      withdrawalAmount: 7,
    });
  });

  it("uses uploaded 항 and 목 as the first account subject match when the subject exists", () => {
    const rows = parseBankTransactionRows({
      accountSubjects: registeredAccountSubjects,
      headers: ["항", "목", "거래일자", "거래시간", "거래종류", "적요", "입금", "출금", "잔액", "거래점"],
      rows: [["운영비", "세무비", "2026/07/04", "10:31", "지급", "한빛세무회계", "", "3,300,000", "12,000,000", "우리은행"]],
      selectedBankAccountId: "bank-operation",
      selectedBankAccountName: "국민은행 운영계좌",
    });

    expect(rows[0]).toMatchObject({
      bankAccountId: "bank-operation",
      matchStatus: "업로드분류",
      recommendedAccountSubjectName: "세무비",
      transactionKind: "출금",
      uploadedAccountTitle: "세무비",
      uploadedMajorCategory: "운영비",
      withdrawalAmount: 3300000,
    });
  });

  it("marks uploaded 항 and 목 as a new candidate when the subject is not registered", () => {
    const rows = parseBankTransactionRows({
      accountSubjects: registeredAccountSubjects,
      headers: ["항", "목", "거래일자", "적요", "입금", "출금", "잔액"],
      rows: [["분양제비용", "M/H 설치비", "2026/07/05", "모델하우스 설치", "", "900,000", "11,100,000"]],
      selectedBankAccountId: "bank-operation",
      selectedBankAccountName: "국민은행 운영계좌",
    });

    expect(rows[0]).toMatchObject({
      matchStatus: "신규후보",
      uploadedAccountTitle: "M/H 설치비",
      uploadedMajorCategory: "분양제비용",
    });
  });

  it("falls back to keyword recommendations when uploaded 항 and 목 are missing", () => {
    expect(
      recommendAccountSubjectForTransaction({
        accountSubjects: registeredAccountSubjects,
        branchName: "우리은행",
        description: "KT 인터넷 요금",
        transactionKind: "출금",
      }),
    ).toMatchObject({
      matchStatus: "자동추천",
      recommendedAccountSubjectName: "통신비",
    });
  });
});

describe("audited bank ledger replacement", () => {
  it("accepts 항목구분 and requires the source statement columns", () => {
    expect(validateBankTransactionReplacementHeaders([
      "거래고유번호", "거래일자", "거래시간", "거래구분", "적요",
      "입금액", "출금액", "거래후잔액", "항목구분",
    ])).toEqual([]);
    expect(validateBankTransactionReplacementHeaders(["거래일자", "적요", "입금액"])).toEqual([
      "거래시간", "거래구분", "출금액", "거래후잔액", "항목구분",
    ]);
  });

  it("blocks duplicate source IDs and ambiguous amounts while preserving missing metadata", () => {
    const rows = parseBankTransactionRows({
      accountSubjects: registeredAccountSubjects,
      headers: ["거래고유번호", "거래일자", "거래시간", "거래구분", "적요", "입금액", "출금액", "거래후잔액", "항목구분"],
      rows: [
        ["W-1", "2026/09/08", "10:00", "입금", "정상", "100", "0", "100", "조합원 분담금 입금"],
        ["W-1", "2026/09/08", "10:01", "출금", "오류", "100", "100", "", ""],
      ],
      selectedBankAccountId: "bank",
      selectedBankAccountName: "우리(10055)",
    });
    expect(validateBankTransactionReplacementRows(rows)).toEqual(expect.arrayContaining([
      expect.stringContaining("거래고유번호 W-1가 중복"),
      expect.stringContaining("입금과 출금 중 한 금액만"),
    ]));
    expect(rows[1]).toMatchObject({ balanceAmount: null, uploadedMajorCategory: "" });
  });

  it("keeps supplied seconds and creates valid fallback times beyond row 59", () => {
    const rows = parseBankTransactionRows({
      accountSubjects: registeredAccountSubjects,
      headers: ["거래일자", "거래시간", "적요", "입금액", "출금액", "거래후잔액", "항목구분"],
      rows: Array.from({ length: 62 }, (_, index) => [
        "2026-09-08",
        index === 0 ? "14:35:59" : "",
        `거래 ${index + 1}`,
        "100",
        "0",
        "",
        "",
      ]),
      selectedBankAccountId: "bank",
      selectedBankAccountName: "우리(10055)",
    });
    expect(rows[0].transactedAt).toContain("T14:35:59.000+09:00");
    expect(rows[61].transactedAt).toContain("T00:01:01.000+09:00");
  });
});

describe("unknown historical bank direction", () => {
 it.each([[null,100,0,"입금"],[null,0,100,"출금"],[null,0,0,null],[null,100,100,null],["입금",0,100,null],["출금",0,0,null],[null,-100,0,null],[null,NaN,0,null]])("resolves %s and %s/%s only from unambiguous amounts", (kind,deposit,withdrawal,expected) => {expect(inferTransactionKind(kind as string|null,deposit as number,withdrawal as number)).toBe(expected);});
 it("keeps ambiguous uploaded facts and avoids automatic classification", () => {
  const [row] = parseBankTransactionRows({accountSubjects:registeredAccountSubjects,headers:["거래일자","거래종류","입금","출금","목"],rows:[["2026/09/08","출금","100","100","세무비"]],selectedBankAccountId:"bank",selectedBankAccountName:"계좌"});
  expect(row).toMatchObject({transactionKind:null,depositAmount:100,withdrawalAmount:100,uploadedAccountTitle:"세무비",matchStatus:"미분류",recommendedAccountSubjectId:null});expect(row.raw["거래종류"]).toBe("출금");
 });
});
