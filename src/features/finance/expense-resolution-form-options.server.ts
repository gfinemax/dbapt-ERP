import { seoulToday } from "@/features/approval/approval-effective-policy";
import { loadVendorContext } from "./vendor-context.server";
import { listApprovedApprovalDocumentCandidates } from "@/features/approval/approval-repository";
import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { getExpenseComplianceSettings, listUnresolvedWithdrawalTransactions } from "./expense-compliance-repository";
import { listUnresolvedCorporateCardTransactions } from "./corporate-card-transaction-repository";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { accountChoices, resolutionChoices } from "@/features/basic-info/reference-cache";
import { expenseDb, requireExpenseActor } from "./expense-authorization";
import { getNextExpenseResolutionNoFromSupabase } from "./expense-resolution-repository";
import { readPendingWithdrawals } from "./expense-pending-withdrawals";
import { listSalaryRecipients } from "./expense-salary.server";

async function recentClassifications(organizationId: string) {
  const { data } = await expenseDb().schema("finance").from("expense_resolutions")
    .select("detail_id:expense_detail_id,vendor:resolution_data->>vendorName,account_title:resolution_data->>representativeAccountTitle,project:project_name")
    .eq("organization_id", organizationId).is("deleted_at", null).eq("approval_status", "승인완료")
    .not("expense_detail_id", "is", null).order("approved_at", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false }).limit(100);
  return (data ?? []).flatMap(row => typeof row.vendor === "string" && row.detail_id ? [{
    vendor: row.vendor, detailId: row.detail_id, accountTitle: row.account_title ?? undefined,
    projectName: typeof row.project === "string" ? row.project : undefined,
  }] : []);
}

async function resolutionAccounts(org: string) {
  const [subjects, links, expenseDetails] = await Promise.all([
    accountChoices(org),
    expenseDb().schema("finance").from("account_subject_budget_links")
      .select("account_subject_id,budget_id").eq("organization_id", org).eq("status", "ACTIVE"),
    resolutionChoices(org),
  ]);
  if (links.error) throw new Error("계정별 예산 연결을 불러오지 못했습니다.");
  const accounts = subjects?.filter(s => s.isActive && s.subjectType === "지출" && s.normalBalance === "차변") ?? [];
  const byId = new Map(accounts.map(s => [s.id, s.name]));
  const accountBudgetLinks = links.data.flatMap(row => {
    const accountTitle = byId.get(row.account_subject_id);
    return accountTitle ? [{ accountTitle, budgetId: row.budget_id }] : [];
  });
  return { expenseDetails, primaryAccounts: accounts.filter(s => s.isPrimary).map(s => s.name), accountBudgetLinks };
}

export async function loadExpenseResolutionFormOptions(
  bankTransactionId?: string,
  linkedIds?: string[] | Promise<string[]> | "bulk",
  verifiedActor?: Awaited<ReturnType<typeof requireExpenseActor>>,
): Promise<ExpenseResolutionFormOptions> {
  const actor = verifiedActor ?? await requireExpenseActor();
  const organizationId = actor.organization_id;
  const vendorContext = loadVendorContext(organizationId, Number(seoulToday().slice(0, 4)), actor.user_id).catch(() => undefined);
  if (linkedIds === "bulk") {
    const [settings, accounts, recent, salaryRecipients] = await Promise.all([
      getExpenseComplianceSettings(organizationId), resolutionAccounts(organizationId),
      recentClassifications(organizationId), listSalaryRecipients(actor).catch(() => []),
    ]);
    return {
      approvalDocuments: [], bankTransactions: [], cardTransactions: [], ...accounts,
      recentWithdrawalClassifications: recent, salaryRecipients, vendorContext: await vendorContext,
      directExpenseSettings: settings ?? defaultExpenseComplianceSettings,
    };
  }
  const candidates = Promise.resolve(linkedIds).then(ids => ids?.length
    ? listUnresolvedWithdrawalTransactions(organizationId, ids.length, ids)
    : listUnresolvedWithdrawalTransactions(organizationId, 500));
  const [approvalDocuments, directExpenseSettings, bankTransactions, cardTransactions, accounts, nextResolutionNo, selected, recentWithdrawalClassifications, salaryRecipients] = await Promise.all([
    listApprovedApprovalDocumentCandidates(organizationId, 50),
    getExpenseComplianceSettings(organizationId),
    candidates,
    listUnresolvedCorporateCardTransactions(organizationId, 50),
    resolutionAccounts(organizationId),
    linkedIds ? undefined : getNextExpenseResolutionNoFromSupabase(actor),
    bankTransactionId ? readPendingWithdrawals(organizationId, true, bankTransactionId) : undefined,
    recentClassifications(organizationId).catch(() => []),
    listSalaryRecipients(actor).catch(() => []),
  ]);

  return {
    approvalDocuments,
    bankTransactions: selected
      ? [...selected.rows, ...bankTransactions.filter(row => row.id !== bankTransactionId)]
      : bankTransactions,
    cardTransactions,
    directExpenseSettings: directExpenseSettings ?? defaultExpenseComplianceSettings,
    ...accounts,
    nextResolutionNo, recentWithdrawalClassifications, salaryRecipients, vendorContext: await vendorContext,
  };
}
