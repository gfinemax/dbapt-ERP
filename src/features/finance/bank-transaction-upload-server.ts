import { listAccountSubjectsFromSupabase } from "@/features/basic-info/account-subject-repository";
import { listBankAccountsFromSupabase } from "@/features/basic-info/bank-account-repository";
import {
  buildBankTransactionUploadPreview,
  formatBankUploadIssue,
  type BankTransactionUploadPreview,
  type BankTransactionUploadInput,
  type BankUploadResult,
} from "./bank-transaction-upload-input";
import { buildBankTransactionUid, type SupabaseBankTransactionRow } from "./bank-transaction-repository";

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

export function summarizeBankTransactionUpload(
  sourceRows: BankTransactionUploadPreview["rows"],
  insertedRows: SupabaseBankTransactionRow[],
): BankUploadResult {
  const insertedByUid = new Map(insertedRows.map((row) => [row.bank_transaction_uid, row]));
  const accounts = new Map<string, BankUploadResult["accounts"][number]>();

  for (const source of sourceRows) {
    let account = accounts.get(source.bankAccountId);
    if (!account) {
      account = { id: source.bankAccountId, label: source.bankAccountName, rows: [], savedDeposit: 0, savedWithdrawal: 0, importedCount: 0, duplicateCount: 0 };
      accounts.set(account.id, account);
    }
    const uid = buildBankTransactionUid(source);
    const inserted = insertedByUid.get(uid);
    if (inserted) {
      insertedByUid.delete(uid);
      account.importedCount += 1;
      account.savedDeposit += Number(inserted.deposit_amount);
      account.savedWithdrawal += Number(inserted.withdrawal_amount);
    } else {
      account.duplicateCount += 1;
    }
    account.rows.push({
      sourceLine: source.sourceLine,
      transactedAt: inserted?.transacted_at ?? source.transactedAt,
      description: inserted?.description ?? source.description,
      depositAmount: Number(inserted?.deposit_amount ?? source.depositAmount),
      withdrawalAmount: Number(inserted?.withdrawal_amount ?? source.withdrawalAmount),
      transactionId: inserted?.id ?? null,
      classification: inserted ? inserted.classification_status === "CONFIRMED" ? "확정"
        : inserted.classification_status === "RECOMMENDED" ? "추천" : "확인 필요" : undefined,
      accountTitle: inserted?.confirmed?.name ?? inserted?.recommended_account_subject_name ?? undefined,
      reason: inserted?.recommendation_reason ?? undefined,
    });
  }

  return { accounts: [...accounts.values()], importedCount: insertedRows.length, duplicateCount: sourceRows.length - insertedRows.length };
}
