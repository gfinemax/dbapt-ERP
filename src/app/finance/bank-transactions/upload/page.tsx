import { reimbursementLogout } from "@/app/finance/reimbursements/actions";
import { accountChoices } from "@/features/basic-info/reference-cache";
import { listBankAccountsFromSupabase } from "@/features/basic-info/bank-account-repository";
import { BankTransactionUploadPage } from "@/features/finance/bank-transaction-upload-page";
import { listBankTransactionSheetImportHistory } from "@/features/finance/bank-transaction-sheet-import-history";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { hasSupabaseSecretConfig } from "@/lib/supabase/config";
import {
  applyBankTransactionSheetEnrichmentAction,
  applyBankTransactionReplacementAction,
  createBankTransactionsAction,
  loadBankTransactionReplacementPreviewAction,
  previewBankTransactionSheetEnrichmentAction,
} from "../actions";

export default async function FinanceBankTransactionUploadRoute() {
  let actor: Awaited<ReturnType<typeof requireExpenseActor>> | null = null;
  let accessError: string | undefined;
  try {
    actor = await requireExpenseActor("READ");
  } catch (error) {
    accessError = error instanceof Error ? error.message : "은행거래 업로드 권한을 확인하지 못했어.";
  }

  const [bankAccounts, accountSubjects, sheetImportHistory] = actor ? await Promise.all([
    listBankAccountsFromSupabase(actor.organization_id, { excludeDeleted: true }),
    accountChoices(actor.organization_id),
    listBankTransactionSheetImportHistory(actor.organization_id).catch(() => []),
  ]) : [[], [], []];
  const canReplaceLedgerBank = actor?.permissions.some((permission) => ["ADMIN", "CLOSE"].includes(permission)) ?? false;
  const canSaveBankTransactions = actor?.permissions.some((permission) => ["ADMIN", "PAY"].includes(permission)) ?? false;

  return (
    <BankTransactionUploadPage
      accessError={accessError}
      bankAccountLoadError={bankAccounts === null ? "은행통장 목록을 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요." : undefined}
      applyBankTransactionSheetEnrichment={canReplaceLedgerBank && hasSupabaseSecretConfig() ? applyBankTransactionSheetEnrichmentAction : undefined}
      createBankTransactions={canSaveBankTransactions && hasSupabaseSecretConfig() ? createBankTransactionsAction : undefined}
      applyBankTransactionReplacement={canReplaceLedgerBank && hasSupabaseSecretConfig() ? applyBankTransactionReplacementAction : undefined}
      initialAccountSubjects={accountSubjects ?? []}
      initialBankAccounts={bankAccounts ?? []}
      initialSheetImportHistory={sheetImportHistory}
      loadBankTransactionReplacementPreview={canReplaceLedgerBank && hasSupabaseSecretConfig() ? loadBankTransactionReplacementPreviewAction : undefined}
      logoutAction={actor ? reimbursementLogout : undefined}
      previewBankTransactionSheetEnrichment={canReplaceLedgerBank && hasSupabaseSecretConfig() ? previewBankTransactionSheetEnrichmentAction : undefined}
      userLabel={actor?.display_name}
    />
  );
}
