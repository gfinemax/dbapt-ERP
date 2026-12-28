import { listAccountSubjectsFromSupabase } from "@/features/basic-info/account-subject-repository";
import { listBankAccountsFromSupabase } from "@/features/basic-info/bank-account-repository";
import {
  buildBankTransactionUploadPreview,
  formatBankUploadIssue,
  type BankTransactionUploadInput,
} from "./bank-transaction-upload-input";

export async function prepareBankTransactionUploadForSave(
  input: BankTransactionUploadInput,
  organizationId: string,
  mode: "append" | "replace" = "append",
) {
  if (typeof input?.tableText !== "string" || typeof input.bankAccountId !== "string"
    || !input.accountMappings || typeof input.accountMappings !== "object" || Array.isArray(input.accountMappings)) {
    throw new Error("거래내역 원본과 대상 계좌를 다시 확인해 주세요.");
  }
  const [bankAccounts, accountSubjects] = await Promise.all([
    listBankAccountsFromSupabase(organizationId, { excludeDeleted: true }),
    listAccountSubjectsFromSupabase(organizationId),
  ]);
  if (!bankAccounts?.length) throw new Error("현재 조직에서 거래를 연결할 수 있는 은행통장을 찾지 못했습니다.");
  const preview = buildBankTransactionUploadPreview(input, bankAccounts, accountSubjects ?? [], mode);
  if (preview.issues.length) throw new Error(preview.issues.slice(0, 3).map(formatBankUploadIssue).join(" "));
  return preview.rows;
}
