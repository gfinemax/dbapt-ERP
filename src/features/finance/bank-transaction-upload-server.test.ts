import { beforeEach, describe, expect, it, vi } from "vitest";
import { registeredBankAccounts } from "@/features/basic-info/business-partner-data";
import { prepareBankTransactionUploadForSave } from "./bank-transaction-upload-server";

const mocks = vi.hoisted(() => ({ accounts: vi.fn(), subjects: vi.fn() }));
vi.mock("@/features/basic-info/bank-account-repository", () => ({ listBankAccountsFromSupabase: mocks.accounts }));
vi.mock("@/features/basic-info/account-subject-repository", () => ({ listAccountSubjectsFromSupabase: mocks.subjects }));

const accounts = [
  { ...registeredBankAccounts[0], id: "bank-a", accountNo: "123-456-789" },
  { ...registeredBankAccounts[0], id: "bank-b", accountNo: "111-222-333" },
];

describe("bank transaction upload server validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accounts.mockResolvedValue(accounts);
    mocks.subjects.mockResolvedValue([]);
  });

  it("reparses the original cells and verifies the confirmed account belongs to the current organization", async () => {
    const input = {
      bankAccountId: "",
      accountMappings: { "number:123456789:": "bank-a" },
      tableText: '거래일자,계좌번호,입금액,출금액,적요\n2026/12/26,123456789,0,"94,000","거래처, 정산"',
    };
    await expect(prepareBankTransactionUploadForSave(input, "org-a")).resolves.toEqual([
      expect.objectContaining({ bankAccountId: "bank-a", description: "거래처, 정산", withdrawalAmount: 94000 }),
    ]);
    expect(mocks.accounts).toHaveBeenCalledWith("org-a", { excludeDeleted: true });
    await expect(prepareBankTransactionUploadForSave({
      ...input, accountMappings: { "number:123456789:": "other-org-bank" },
    }, "org-a")).rejects.toThrow("원본 계좌와 선택한 ERP 계좌가 일치하지 않습니다");
    await expect(prepareBankTransactionUploadForSave({
      ...input, accountMappings: { "number:123456789:": "bank-b" },
    }, "org-a")).rejects.toThrow("원본 계좌와 선택한 ERP 계좌가 일치하지 않습니다");
  });

  it.each([
    ["2026/12/26,0,94,000,업체", "열 개수가"],
    ["2026/12/26,100,100,업체", "한쪽에만 양수 금액"],
    ["2026/12/26,abc,100,업체", "원 단위 정수"],
    ["2026/02/30,0,100,업체", "거래일자 또는 시간"],
    ['2026/12/26,0,100,"업체', "따옴표가 닫히지"],
  ])("blocks saving malformed original rows such as %s", async (row, error) => {
    await expect(prepareBankTransactionUploadForSave({
      bankAccountId: "bank-a", accountMappings: {}, tableText: `거래일자,입금액,출금액,적요\n${row}`,
    }, "org-a")).rejects.toThrow(error);
  });
});
