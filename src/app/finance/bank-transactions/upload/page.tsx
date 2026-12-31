import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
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
  previewBankRegistrationAction,
  loadBankTransactionReplacementPreviewAction,
  previewBankTransactionSheetEnrichmentAction,
} from "../actions";

export default async function FinanceBankTransactionUploadRoute() {
  let actor;
  try {
    actor = await requireExpenseActor("READ");
  } catch (error) {
    return <FinanceAccessPanel title="은행 거래 업로드" workspace="연동·설정" error={error} />;
  }

  const result = await Promise.all([
    listBankAccountsFromSupabase(actor.organization_id, { excludeDeleted: true }),
    accountChoices(actor.organization_id),
    listBankTransactionSheetImportHistory(actor.organization_id).catch(() => null),
  ]).catch(() => null);
  if (!result) return <FinanceAccessPanel title="은행 거래 업로드" workspace="연동·설정" error={null} />;
  const [bankAccounts, accountSubjects, sheetImportHistory] = result;
  const canReplaceLedgerBank = actor.permissions.some((permission) => ["ADMIN", "CLOSE"].includes(permission));
  const canSaveBankTransactions = actor.permissions.some((permission) => ["ADMIN", "PAY"].includes(permission));

  return (
    <BankTransactionUploadPage
      bankAccountLoadError={bankAccounts === null ? "은행통장 목록을 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요." : undefined}
      applyBankTransactionSheetEnrichment={canReplaceLedgerBank && hasSupabaseSecretConfig() ? applyBankTransactionSheetEnrichmentAction : undefined}
      previewRegistration={canSaveBankTransactions && hasSupabaseSecretConfig() ? previewBankRegistrationAction : undefined}
      createBankTransactions={canSaveBankTransactions && hasSupabaseSecretConfig() ? createBankTransactionsAction : undefined}
      applyBankTransactionReplacement={canReplaceLedgerBank && hasSupabaseSecretConfig() ? applyBankTransactionReplacementAction : undefined}
      initialAccountSubjects={accountSubjects ?? []}
      initialBankAccounts={bankAccounts ?? []}
      initialSheetImportHistory={sheetImportHistory ?? []}
      historyUnavailable={sheetImportHistory === null}
      loadBankTransactionReplacementPreview={canReplaceLedgerBank && hasSupabaseSecretConfig() ? loadBankTransactionReplacementPreviewAction : undefined}
      logoutAction={reimbursementLogout}
      previewBankTransactionSheetEnrichment={canReplaceLedgerBank && hasSupabaseSecretConfig() ? previewBankTransactionSheetEnrichmentAction : undefined}
      userLabel={actor.display_name}
    />
  );
}
