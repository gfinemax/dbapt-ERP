import { seoulToday } from "@/features/approval/approval-effective-policy";
import { loadVendorContext } from "./vendor-context.server";
import { listApprovedApprovalDocumentCandidates } from "@/features/approval/approval-repository";
import { defaultExpenseComplianceSettings } from "./expense-compliance";
import { getExpenseComplianceSettings, listUnresolvedWithdrawalTransactions } from "./expense-compliance-repository";
import { listUnresolvedCorporateCardTransactions } from "./corporate-card-transaction-repository";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import { accountChoices, expenseChoices } from "@/features/basic-info/reference-cache";
import { expenseDb, requireExpenseActor } from "./expense-authorization";
import { getNextExpenseResolutionNoFromSupabase } from "./expense-resolution-repository";
import { readPendingWithdrawals } from "./expense-pending-withdrawals";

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

export async function loadExpenseResolutionFormOptions(
  bankTransactionId?: string,
  linkedIds?: string[] | Promise<string[]> | "bulk",
  verifiedActor?: Awaited<ReturnType<typeof requireExpenseActor>>,
): Promise<ExpenseResolutionFormOptions> {
  const actor = verifiedActor ?? await requireExpenseActor();
  const organizationId = actor.organization_id;
  const vendorContext = loadVendorContext(organizationId, Number(seoulToday().slice(0, 4)), actor.user_id).catch(() => undefined);
  if (linkedIds === "bulk") {
    const [settings, expenseDetails, subjects, recent] = await Promise.all([
      getExpenseComplianceSettings(organizationId), expenseChoices(organizationId), accountChoices(organizationId),
      recentClassifications(organizationId),
    ]);
    return {
      approvalDocuments: [], bankTransactions: [], cardTransactions: [], expenseDetails,
      primaryAccounts: subjects?.filter(subject => subject.isActive && subject.isPrimary && subject.subjectType === "지출" && subject.normalBalance === "차변").map(subject => subject.name),
      recentWithdrawalClassifications: recent, vendorContext: await vendorContext,
      directExpenseSettings: settings ?? defaultExpenseComplianceSettings,
    };
  }
  const candidates = Promise.resolve(linkedIds).then(ids => ids?.length
    ? listUnresolvedWithdrawalTransactions(organizationId, ids.length, ids)
    : listUnresolvedWithdrawalTransactions(organizationId, 500));
  const [approvalDocuments, directExpenseSettings, bankTransactions, cardTransactions, expenseDetails, nextResolutionNo, subjects, selected, recentWithdrawalClassifications] = await Promise.all([
    listApprovedApprovalDocumentCandidates(organizationId, 50),
    getExpenseComplianceSettings(organizationId),
    candidates,
    listUnresolvedCorporateCardTransactions(organizationId, 50),
    expenseChoices(organizationId),
    linkedIds ? undefined : getNextExpenseResolutionNoFromSupabase(actor),
    accountChoices(organizationId),
    bankTransactionId ? readPendingWithdrawals(organizationId, true, bankTransactionId) : undefined,
    recentClassifications(organizationId).catch(() => []),
  ]);

  return {
    approvalDocuments,
    bankTransactions: selected
      ? [...selected.rows, ...bankTransactions.filter(row => row.id !== bankTransactionId)]
      : bankTransactions,
    cardTransactions,
    directExpenseSettings: directExpenseSettings ?? defaultExpenseComplianceSettings,
    expenseDetails,
    primaryAccounts: subjects?.filter(s => s.isActive && s.isPrimary && s.subjectType === "지출" && s.normalBalance === "차변").map(s => s.name),
    nextResolutionNo, recentWithdrawalClassifications, vendorContext: await vendorContext,
  };
}
