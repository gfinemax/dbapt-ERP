import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { reimbursementLogout } from "@/app/finance/reimbursements/actions";
import { confirmBankTransactionSubjectsAction } from "@/app/finance/bank-transactions/actions";
import { accountChoices } from "@/features/basic-info/reference-cache";
import { BankTransactionReviewPage } from "@/features/finance/bank-transaction-review-page";
import { listBankTransactionsForSubjectReview } from "@/features/finance/bank-transaction-repository";
import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { hasSupabaseSecretConfig } from "@/lib/supabase/config";

export default async function FinanceBankUnmatchedRoute({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const query = await searchParams;
  const parsedPage = Number.parseInt(query.page ?? "1", 10);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  let actor;
  try {
    actor = await requireExpenseActor("READ");
  } catch (error) {
    return <FinanceAccessPanel title="미매칭 거래 검토" workspace="거래·대사" error={error} />;
  }
  const result = await Promise.all([
    accountChoices(actor.organization_id),
    listBankTransactionsForSubjectReview(actor.organization_id, page),
  ]).catch(() => null);
  if (!result) return <FinanceAccessPanel title="미매칭 거래 검토" workspace="거래·대사" error={null} />;
  const [accountSubjects, review] = result;

  return (
    <BankTransactionReviewPage
      accountSubjects={accountSubjects ?? []}
      confirmAssignments={hasSupabaseSecretConfig() ? confirmBankTransactionSubjectsAction : undefined}
      initialTransactions={review.rows}
      logoutAction={reimbursementLogout}
      page={review.page}
      pageSize={review.pageSize}
      totalCount={review.totalCount}
      totalPages={review.totalPages}
      userLabel={actor.display_name}
    />
  );
}
