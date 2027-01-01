"use server";

import { measureServerRead } from "@/lib/measure-server-read";
import { checkProjectApprovals, businessBudgetOrganization } from "@/features/finance/incidental-funding";
import { projectBudgetLabel } from "@/features/finance/expense-project";

import { assertExpenseActorPeriod, assertExpenseApprovalPeriod, getLegacyPendingExpenseApprovalRoute, pendingExpenseApprovalRefreshMessage, prepareExpenseApprovalDraft } from "@/features/finance/expense-approval-period";
import { expenseApprovalRouteRefreshMessage, hasExpenseApprovalRouteDrift } from "@/features/finance/expense-approval-routing";

import { inferTransactionKind } from "@/features/finance/bank-transaction-import";

import { assertExpenseRelatedRow, expenseBinding, requireExpenseActor, requireExpenseRecord, requireExpenseFile, requireExpenseOcrJob, requireExpenseFact } from "@/features/finance/expense-authorization";
import { canManageAccounting } from "@/features/finance/reimbursement-domain";
import { canAmendExpenseAccountingReview } from "@/features/finance/expense-access-model";
import type { ExpenseAccountLinkResult } from "@/features/finance/expense-account-auto-link";
import { autoLinkExpenseAccounts } from "@/features/finance/expense-account-auto-link.server";
import { assertLegacyVoucherEditable } from "@/features/finance/accounting-workspace-repository";

import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { listAccountSubjectsFromSupabase } from "@/features/basic-info/account-subject-repository";
import { ensureBusinessPartnerFromOcrInSupabase } from "@/features/basic-info/business-partner-repository";
import type { BusinessPartnerOcrInput } from "@/features/basic-info/business-partner-data";
import { inferEvidenceType, type EvidenceOcrJobProgress, type EvidenceOcrJobStage, type ExpenseEvidenceAttachment, type ExpenseEvidenceUploadResult } from "@/features/finance/expense-evidence";
import { extractExpenseEvidenceFile } from "@/features/finance/expense-evidence-ocr.server";
import { extractExpenseEvidenceWithOpenAI } from "@/features/finance/expense-evidence-openai.server";
import { compressExpenseEvidenceFile } from "@/features/finance/expense-evidence-compression.server";
import { buildExpenseEvidenceOcrSourcePath, buildExpenseEvidenceStoragePath } from "@/features/finance/expense-evidence-storage";
import { getExpenseResolutionSnapshotFromSupabase, updateExpenseDisbursementInSupabase, commitExpenseApprovalBatch, commitExpenseCommand, commitExpenseSaveBatch, stripExpenseAuthorization, upsertExpenseResolutionInSupabase, type ExpenseBankDraftReviewContract } from "@/features/finance/expense-resolution-repository";
import { ApprovalWorkflowError, transitionExpenseApproval, type ApprovalTransitionRequest, type ApprovalTransitionResult, type BatchApprovalTransitionRequest } from "@/features/finance/expense-approval-workflow";
import { DisbursementWorkflowError, transitionExpenseDisbursement, type DisbursementTransitionRequest, type DisbursementTransitionResult } from "@/features/finance/expense-disbursement-workflow";
import { validateSavedExpenseResolution } from "@/features/finance/expense-resolution-domain";
import { normalizeEvidenceStatus } from "@/features/finance/expense-compliance";
import { getExpenseComplianceSettings, listExpenseFactConfirmations, saveExpenseComplianceSettings, type ExpenseFactConfirmationInput } from "@/features/finance/expense-compliance-repository";
import type { ExpenseComplianceSettings } from "@/features/finance/expense-compliance";
import type { ManagedExpenseResolution } from "@/features/finance/expense-resolution-types";
import { evaluateDirectExpensePolicy } from "@/features/finance/direct-expense-policy";
import { assertLegacySmallExpenseReadOnly } from "@/features/finance/legacy-small-expense";
import { convertQuickExpenseToResolution } from "@/features/finance/quick-expense-conversion-repository";
import { isBankVerifiedCorporateCard } from "@/features/finance/corporate-card-transaction";
import { getExpenseVoucherSyncTargets } from "@/features/finance/expense-voucher-sync";
import { loadExpenseResolutionFormOptions } from "@/features/finance/expense-resolution-form-options.server";
import { createExpenseResolutionInternalId } from "@/features/finance/expense-resolution-form-options";
import { getExpenseResolutionDetailFromSupabase, getNextExpenseResolutionNoFromSupabase } from "@/features/finance/expense-resolution-repository";
import { listExpenseBudgetProfiles } from "@/features/finance/budget-profile-repository";
import { expenseResolutionListPageSize, isPendingExpenseVoucher, normalizeFinanceMonth } from "@/features/finance/expense-resolution-list";
import { buildExpenseResolutionExportCsv } from "@/features/finance/expense-resolution-export";
import { assertNoOtherBankResolution, readPendingWithdrawals } from "@/features/finance/expense-pending-withdrawals";
import { preserveReviewedAccountId, type ExpenseCorrectionInput, type ExpenseCorrectionOptions } from "@/features/finance/expense-resolution-correction";
import { storeReviewReceipt } from "@/features/finance/expense-review-receipt.server";

import { createExpenseBudgetDecisionSnapshot, expenseBudgetReadError, getExpenseResolutionBudgetLinkError, loadExpenseDetailBudget, loadExpenseResolutionBudgetView, prepareAutomaticExpenseBudgetLink } from "@/features/finance/expense-resolution-budget-view";
import { verifySalaryDraft } from "@/features/finance/expense-salary.server";
import { bankDraftPreparationSelection, bankDraftSubmissionChunkSize, canPrepareBankDraftSubmissions, type BankDraftPreparationSelection, type BankDraftSubmissionOutcome } from "@/features/finance/bank-draft-submission";
import { prepareBankDraftSubmissionsAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";

const expenseEvidenceBucket = "expense-evidence";

const maxEvidenceFileSize = 10 * 1024 * 1024;
const acceptedEvidenceTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain", "text/csv"]);

export async function loadExpenseResolutionFormOptionsAction(bankTransactionId?: string, linkedIds?: string[] | "bulk") {
  if (Array.isArray(linkedIds) && (linkedIds.length > 500 || linkedIds.some(id => typeof id !== "string" || id.length > 100))) {
    throw new Error("출금 연결 정보를 확인해 주세요.");
  }
  return loadExpenseResolutionFormOptions(bankTransactionId, linkedIds);
}

export async function loadExpenseAccountSubjectsAction() {
  const actor = await requireExpenseActor("READ");
  const subjects = await listAccountSubjectsFromSupabase(actor.organization_id);
  if (!subjects) throw new Error("등록 계정과목을 불러오지 못했습니다.");

  return subjects.map(({ aliases, code, description, id, isActive, name, subjectType }) => ({
    aliases, code, description, id, isActive, name, subjectType,
  }));
}

export async function autoLinkExpenseAccountsAction(id: string): Promise<ExpenseAccountLinkResult> {
  try {
    const actor = await requireExpenseActor("MANAGE");
    const { resolution, binding } = await requireExpenseRecord(id, false, actor);
    const authorization = await autoLinkExpenseAccounts({ ...resolution, authorization: binding }, actor);
    if (!authorization) return { ok: false, error: "자동 연결 조건을 확인하지 못했어. 작성자·결재선 계정 연결에서 대상 계정을 확인해줘." };
    revalidatePath("/finance/expense-authorizations");
    revalidatePath("/finance/expense-resolutions");
    revalidatePath("/finance/exp");
    return { ok: true, authorization };
  } catch (error) {
    console.warn("[expense-authorization] Automatic link failed", error);
    return { ok: false, error: "계정 연결을 저장하지 못했어. 문서를 새로 열고 다시 확인해줘." };
  }
}

export async function loadExpenseResolutionDetailAction(id: string) {
  return measureServerRead("expense-detail", () => readResolutionDetail(id));
}

async function readResolutionDetail(id: string) {
  const actor = await requireExpenseActor();
  const resolution = await getExpenseResolutionDetailFromSupabase(id, actor);
  try {
    const { resolution: refreshed, budgetLookupStatus, automaticBudget } = await loadExpenseDetailBudget(resolution, actor);
    return { resolution: refreshed, budgetLookupStatus, automaticBudget };
  } catch (error) {
    console.warn("[expense-resolution-detail] Live budget refresh failed", error);
    return { resolution, budgetError: expenseBudgetReadError };
  }
}

export async function loadExpenseResolutionBudgetProfilesAction(period: string) {
  const actor = await requireExpenseActor();
  const month = normalizeFinanceMonth(period);
  return listExpenseBudgetProfiles(actor.organization_id, month ? [month] : []);
}

export async function exportExpenseResolutionListAction(ids: string[]) {
  const actor = await requireExpenseActor();
  if (!Array.isArray(ids) || ids.length > expenseResolutionListPageSize ||
    ids.some(id => typeof id !== "string" || !/^[\p{L}\p{N}_-]{1,200}$/u.test(id))) {
    throw new Error("내보낼 결의서 목록을 확인해주세요.");
  }
  if (!ids.length) return buildExpenseResolutionExportCsv([]);
  const db = getSupabaseServerClient();
  if (!db) throw new Error("지출 저장소가 설정되지 않았습니다.");
  const { data, error } = await db.schema("finance").from("expense_resolutions")
    .select("id,resolution_data").eq("organization_id", actor.organization_id).is("deleted_at", null).in("id", ids);
  if (error) throw new Error("지출결의서를 불러오지 못했습니다.");
  const byId = new Map((data ?? []).map(row => [row.id, row.resolution_data as ManagedExpenseResolution]));
  const resolutions = ids.map(id => {
    const resolution = byId.get(id);
    if (!resolution) throw new Error("결의서 목록을 새로고침한 뒤 다시 내려받아 주세요.");
    return resolution;
  });
  const budget = await loadExpenseResolutionBudgetView(resolutions, actor.organization_id).catch(() => undefined);
  return buildExpenseResolutionExportCsv(budget?.resolutions ?? resolutions);
}

export async function loadApprovedExpenseCorrectionOptionsAction(id: string): Promise<ExpenseCorrectionOptions> {
  const actor = await requireExpenseActor("MANAGE");
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출 저장소가 설정되지 않았어.");
  const { data, error } = await supabase.schema("finance").rpc("approved_expense_correction_options", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: id,
  });
  if (error) throw new Error(error.message);
  return data as ExpenseCorrectionOptions;
}

export async function correctApprovedExpenseResolutionAction(input: ExpenseCorrectionInput): Promise<ManagedExpenseResolution> {
  const actor = await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("지출 저장소가 설정되지 않았어.");
  if (input.patch.classification) {
    const { resolution } = await requireExpenseRecord(input.id, false, actor);
    if (resolution.budgetId !== input.patch.classification.budgetId
      || resolution.expenseDetailId !== input.patch.classification.detailId) {
      throw new Error("예산 귀속 변경은 정정결의를 작성해 주세요.");
    }
  }
  const { data, error } = await supabase.schema("finance").rpc("correct_approved_expense_resolution", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: input.id, p_revision: input.revision,
    p_reason: input.reason, p_patch: input.patch, p_key: input.key,
  });
  if (error) throw new Error(error.message);
  for (const path of ["/finance/expense-resolutions", "/finance/exp", "/finance", "/finance/reports", "/finance/month-close", "/approval/inbox"]) {
    revalidatePath(path);
  }
  return data as ManagedExpenseResolution;
}

export async function loadExpenseAccountingReviewOptionsAction(id: string): Promise<ExpenseCorrectionOptions> {
  const { actor, binding, resolution } = await requireExpenseRecord(id);
  if (!canAmendExpenseAccountingReview({ ...resolution, authorization: binding }, actor)) {
    throw new Error("현재 차례에 연결된 회계검토자만 보완할 수 있어.");
  }
  const { data, error } = await getSupabaseServerClient()!.schema("finance").rpc("expense_accounting_review_options", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: id,
  });
  if (error) throw new Error(error.message);
  return data as ExpenseCorrectionOptions;
}

export async function amendExpenseAccountingReviewAction(input: ExpenseCorrectionInput): Promise<ManagedExpenseResolution> {
  const { actor, binding, resolution } = await requireExpenseRecord(input.id);
  if (!canAmendExpenseAccountingReview({ ...resolution, authorization: binding }, actor)) {
    throw new Error("현재 차례에 연결된 회계검토자만 보완할 수 있어.");
  }
  assertExpenseApprovalPeriod(resolution, false);
  assertExpenseActorPeriod(actor.display_name, resolution.approvalPolicy, "APPROVE");
  const selection = input.patch.classification;
  const classification = selection ? (await loadExpenseAccountingReviewOptionsAction(input.id)).options.find(option =>
    option.accountId === selection.accountId && option.budgetId === selection.budgetId && option.detailId === selection.detailId) : undefined;
  if (selection && !classification) throw new Error("이 결의에 사용할 수 있는 공식 예산 세부항목을 다시 선택해줘.");
  const settings = await getExpenseComplianceSettings(actor.organization_id);
  const checked = await validateDirectExpenseGovernance({
    ...resolution,
    subject: input.patch.subject?.trim() ?? resolution.subject,
    reason: input.patch.reason?.trim() ?? resolution.reason,
    memo: input.patch.memo?.trim() ?? resolution.memo,
    budgetItem: classification?.budgetName ?? resolution.budgetItem,
  }, settings);
  if (checked.directExpenseDecision !== resolution.directExpenseDecision
    || JSON.stringify(checked.directExpenseReasons) !== JSON.stringify(resolution.directExpenseReasons)) {
    const existing = await validateDirectExpenseGovernance(resolution, settings);
    if (checked.directExpenseDecision !== existing.directExpenseDecision
      || JSON.stringify(checked.directExpenseReasons) !== JSON.stringify(existing.directExpenseReasons)) {
      throw new Error("보완 내용에 따라 기안 적용 기준이 달라져. 작성자와 확인한 뒤 다시 상신해줘.");
    }
  }
  const supabase = getSupabaseServerClient()!;
  const receipt = await storeReviewReceipt(supabase, actor, resolution.resolutionNo, input);
  const { data, error } = await supabase.schema("finance").rpc("amend_expense_accounting_review", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: input.id, p_version: input.revision,
    p_reason: input.reason, p_patch: receipt ? { ...input.patch, receipt: receipt.attachment } : input.patch, p_key: input.key,
  });
  if (error) {
    // Only clean up a known rejection. A network failure may follow a committed save.
    if (error.code === "P0001") await receipt?.discard();
    throw new Error(error.message);
  }
  if (input.patch.bank || input.patch.banks) {
    for (const path of ["/finance/bank-transactions", "/finance/bank-unmatched", "/finance/reports"]) revalidatePath(path);
  }
  for (const path of ["/finance/expense-resolutions", "/finance/exp", "/approval/inbox"]) revalidatePath(path);
  return { ...data, authorization: await expenseBinding(input.id, actor) } as ManagedExpenseResolution;
}

async function validateDirectExpenseGovernance(resolution: ManagedExpenseResolution, settings?: ExpenseComplianceSettings | null) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  // Documents created before this policy was introduced keep their existing
  // workflow. New and explicitly linked documents are governed end to end.
  if (!resolution.creationSource && !resolution.approvalDocumentId && !resolution.directExpenseDecision) return resolution;
  const source = resolution.creationSource ?? (resolution.approvalDocumentId ? "APPROVAL_LINKED" : "DIRECT");
  const result = evaluateDirectExpensePolicy({ approvalLine: resolution.approvalLine, amount: resolution.totalPaymentAmount, budgetItem: resolution.budgetItem, budgetOverReason: resolution.budgetOverReason, expenseKind: resolution.expenseKind, relatedContract: resolution.relatedContract, relatedMeeting: resolution.relatedMeeting, subject: resolution.subject, reason: resolution.reason, memo: resolution.memo, source }, settings ?? undefined);
  let linked: { amount: number | string; approval_status: string; document_no: string } | null = null;
  if (resolution.approvalDocumentId) {
    const lookup = await supabase.schema("approval").from("documents").select("document_no,approval_status,amount").eq("id", resolution.approvalDocumentId).is("deleted_at", null).maybeSingle();
    if (lookup.error) throw new Error(`연결 기안 확인 실패: ${lookup.error.message}`);
    linked = lookup.data;
    if (!linked || linked.approval_status !== "APPROVED") throw new ApprovalWorkflowError("승인 완료된 기안만 지출결의에 연결할 수 있습니다.");
    if (resolution.totalPaymentAmount > Number(linked.amount)) throw new ApprovalWorkflowError(`지출금액이 기안 승인금액 ${Number(linked.amount).toLocaleString("ko-KR")}원을 초과했습니다.`);
  }
  if (result.decision === "REQUIRED" && !linked) throw new ApprovalWorkflowError(`승인된 기안을 연결해야 합니다. ${result.reasons.join(" ")}`);
  if (source === "APPROVAL_LINKED" && !linked) throw new ApprovalWorkflowError("승인 완료된 기안을 선택해주세요.");
  if (source === "DIRECT" && !resolution.approvalSkipReason?.trim()) throw new ApprovalWorkflowError("기안 생략 사유가 필요합니다.");
  return { ...resolution, creationSource: source, directExpenseDecision: result.decision, directExpenseReasons: result.reasons, approvalDocumentNo: linked?.document_no ?? resolution.approvalDocumentNo };
}

async function assertBankPostApprovalSources(resolution: ManagedExpenseResolution, organizationId: string) {
  if (resolution.expenseKind !== "BANK_POST_APPROVAL") return;
  const links = resolution.bankTransactions ?? [];
  const ids = [...new Set([resolution.bankTransactionId, ...links.map(link => link.id)].filter((id): id is string => Boolean(id)))];
  if (!ids.length) throw new ApprovalWorkflowError("통장 선출금 사후결의는 은행거래를 연결해야 합니다.");
  const { data, error } = await getSupabaseServerClient()!.schema("finance").from("bank_transactions")
    .select("id,transacted_at,withdrawal_amount,deposit_amount,transaction_kind,raw_payload")
    .eq("organization_id", organizationId).is("deleted_at", null).in("id", ids);
  if (error || data.length !== ids.length) throw new ApprovalWorkflowError("연결된 통장 출금 원본을 확인할 수 없습니다.");

  const sources = new Map(data.map(row => [row.id, {
    amount: Number(row.withdrawal_amount),
    date: typeof row.raw_payload?.transaction_date === "string" && row.raw_payload.transaction_date
      ? row.raw_payload.transaction_date.slice(0, 10)
      : new Date(row.transacted_at).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }),
    isWithdrawal: Number(row.withdrawal_amount) > 0 && Number(row.deposit_amount) === 0
      && inferTransactionKind(row.transaction_kind, Number(row.deposit_amount), Number(row.withdrawal_amount)) === "출금",
  }]));
  if ([...sources.values()].some(source => !source.isWithdrawal) || links.some(link => {
    const source = sources.get(link.id);
    return source?.amount !== link.amount || source?.date !== link.transactionDate;
  })) throw new ApprovalWorkflowError("연결한 거래의 출금 여부·일자·금액을 통장 원본과 확인해주세요.");
  const total = [...sources.values()].reduce((sum, source) => sum + source.amount, 0);
  const lastDate = [...sources.values()].map(source => source.date).sort().at(-1);
  if (total !== resolution.totalPaymentAmount || lastDate !== resolution.actualExpenseDate) {
    throw new ApprovalWorkflowError("결의금액과 실제 출금일이 연결된 통장 원본과 일치해야 합니다.");
  }
}

export async function ensureBusinessPartnerFromOcrAction(input: BusinessPartnerOcrInput) {
  const actor = await requireExpenseActor();
  const result = await ensureBusinessPartnerFromOcrInSupabase(input, actor.organization_id);
  updateTag("partner-names");
  revalidatePath("/basic-info");
  revalidatePath("/finance/expense-resolutions");
  return result;
}

export async function uploadExpenseEvidenceAction(formData: FormData): Promise<ExpenseEvidenceUploadResult> {
  const actor = await requireExpenseActor();
  const currentUserLabel = actor.display_name;
  const startedAt = Date.now();
  const file = formData.get("file");
  const resolutionNo = String(formData.get("resolutionNo") ?? "").trim();
  const requestedEvidenceType = String(formData.get("evidenceType") ?? "기타");
  if (!(file instanceof File) || !file.size) return uploadFailure("INVALID_FILE", "증빙파일을 선택해 주세요.");
  if (!resolutionNo) return uploadFailure("INVALID_FILE", "결의서번호가 필요합니다.");
  if (file.size > maxEvidenceFileSize) return uploadFailure("INVALID_FILE", "증빙파일은 10MB 이하만 업로드할 수 있습니다.");
  if (!acceptedEvidenceTypes.has(file.type)) return uploadFailure("INVALID_FILE", "PDF, JPG, PNG, WEBP, TXT, CSV 파일만 업로드할 수 있습니다.");

  const supabase = getSupabaseServerClient();
  if (!supabase) return uploadFailure("SERVER_CONFIG", "증빙 저장소 연결 설정을 확인해 주세요.");
  const id = randomUUID();
  let stage = "COMPRESSING";
  let storagePath: string | undefined;
  let ocrSourcePath: string | undefined;
  let originalOcrSourceStored = false;
  try {
    const compression = await compressExpenseEvidenceFile(file);
    const storedFile = compression.file;
    if (compression.fallbackReason) {
      console.warn(JSON.stringify({ error: compression.fallbackReason, fileName: file.name, fileSize: file.size, id, level: "warning", message: "expense evidence compression failed; using original", resolutionNo, stage }));
    } else if (compression.savedBytes > 0) {
      console.info(JSON.stringify({ compressedSize: storedFile.size, fileName: file.name, fileSize: file.size, id, level: "info", message: "expense evidence compressed", resolutionNo, stage }));
    }
    storagePath = `${actor.organization_id}/${actor.user_id}/${buildExpenseEvidenceStoragePath(resolutionNo, id, storedFile.type)}`;
    ocrSourcePath = buildExpenseEvidenceOcrSourcePath(storagePath);
    stage = "STORING";
    const { error } = await supabase.storage.from(expenseEvidenceBucket).upload(storagePath, storedFile, {
      cacheControl: "3600",
      contentType: storedFile.type,
      upsert: false,
    });
    if (error) {
      logEvidenceUploadFailure({ error, file, id, resolutionNo, stage, startedAt });
      return uploadFailure("STORAGE_FAILED", "증빙파일을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
    const usesVisionOcr = file.type === "application/pdf" || file.type.startsWith("image/");
    if (usesVisionOcr) {
      stage = "STORING_OCR_SOURCE";
      const { error: sourceError } = await supabase.storage.from(expenseEvidenceBucket).upload(ocrSourcePath, file, {
        cacheControl: "60",
        contentType: file.type,
        upsert: false,
      });
      if (sourceError) {
        console.warn(JSON.stringify({ error: sourceError.message, fileName: file.name, fileSize: file.size, id, level: "warning", message: "expense evidence OCR source upload failed; using stored evidence", resolutionNo, stage }));
      } else {
        originalOcrSourceStored = true;
      }
    }
    stage = "REGISTERING_JOB";
    const evidenceType = inferEvidenceType(file.name, requestedEvidenceType);
    const { error: jobError } = await supabase.schema("finance").from("expense_evidence_ocr_jobs").insert({
      organization_id: actor.organization_id,
      created_by: actor.user_id,
      content_type: storedFile.type,
      evidence_type: evidenceType,
      id,
      original_filename: file.name,
      resolution_no: resolutionNo,
      storage_bucket: expenseEvidenceBucket,
      storage_path: storagePath,
    });
    if (jobError) {
      await supabase.storage.from(expenseEvidenceBucket).remove(originalOcrSourceStored ? [storagePath, ocrSourcePath!] : [storagePath]);
      logEvidenceUploadFailure({ error: jobError, file, id, resolutionNo, stage, startedAt });
      return uploadFailure("JOB_REGISTRATION_FAILED", "증빙파일은 전송됐지만 자동입력 작업을 시작하지 못했습니다. 다시 업로드해 주세요.");
    }
    after(() => processExpenseEvidenceOcrJob(id));
    const attachment: ExpenseEvidenceAttachment = {
      contentType: file.type,
      evidenceType,
      fileName: file.name,
      fileSize: storedFile.size,
      id,
      ocrData: {},
      ocrJobId: id,
      ocrStatus: "REVIEW_REQUIRED",
      storageBucket: expenseEvidenceBucket,
      storagePath,
      uploadedAt: new Date().toISOString(),
      uploadedBy: currentUserLabel,
    };
    console.info(JSON.stringify({ durationMs: Date.now() - startedAt, fileName: file.name, fileSize: file.size, id, level: "info", message: "expense evidence upload completed", resolutionNo, stage: "COMPLETED" }));
    return { attachment, ok: true };
  } catch (error) {
    if (storagePath) await supabase.storage.from(expenseEvidenceBucket).remove(originalOcrSourceStored && ocrSourcePath ? [storagePath, ocrSourcePath] : [storagePath]);
    logEvidenceUploadFailure({ error, file, id, resolutionNo, stage, startedAt });
    return uploadFailure("UNEXPECTED", "증빙자료 처리 중 일시적인 오류가 발생했습니다. 파일은 등록되지 않았으니 다시 시도해 주세요.");
  }
}

function uploadFailure(code: Extract<ExpenseEvidenceUploadResult, { ok: false }>["code"], message: string): ExpenseEvidenceUploadResult {
  return { code, message, ok: false };
}

function logEvidenceUploadFailure({ error, file, id, resolutionNo, stage, startedAt }: { error: unknown; file: File; id: string; resolutionNo: string; stage: string; startedAt: number }) {
  console.error(JSON.stringify({ durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : String(error), fileName: file.name, fileSize: file.size, id, level: "error", message: "expense evidence upload failed", resolutionNo, stage }));
}

export async function getExpenseEvidenceOcrJobAction(id: string): Promise<EvidenceOcrJobProgress> {
  await requireExpenseOcrJob(id);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const { data, error } = await supabase.schema("finance").from("expense_evidence_ocr_jobs")
    .select("id,status,stage,progress,result_data,error_message")
    .eq("id", id)
    .single();
  if (error) throw new Error(`OCR 작업 조회 실패: ${error.message}`);
  return {
    errorMessage: data.error_message ?? undefined,
    id: data.id,
    progress: data.progress,
    resultData: data.result_data ?? {},
    stage: data.stage,
    status: data.status,
  } as EvidenceOcrJobProgress;
}

export async function retryExpenseEvidenceOcrJobAction(id: string) {
  await requireExpenseOcrJob(id, true);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const { error } = await supabase.schema("finance").from("expense_evidence_ocr_jobs").update({
    completed_at: null,
    error_message: null,
    progress: 20,
    result_data: {},
    stage: "UPLOADED",
    status: "PENDING",
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw new Error(`OCR 재분석 등록 실패: ${error.message}`);
  after(() => processExpenseEvidenceOcrJob(id));
}

async function processExpenseEvidenceOcrJob(id: string) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;
  const { data: job, error: jobError } = await supabase.schema("finance").from("expense_evidence_ocr_jobs")
    .select("id,storage_bucket,storage_path,original_filename,content_type,attempt_count")
    .eq("id", id)
    .single();
  if (jobError || !job) return;
  try {
    await updateOcrJob(id, "RENDERING", 30, { attempt_count: job.attempt_count + 1, started_at: new Date().toISOString(), status: "PROCESSING" });
    const sourcePath = buildExpenseEvidenceOcrSourcePath(job.storage_path);
    let { data: blob, error: downloadError } = await supabase.storage.from(job.storage_bucket).download(sourcePath);
    const usedOriginalSource = !downloadError && Boolean(blob);
    if (downloadError || !blob) {
      ({ data: blob, error: downloadError } = await supabase.storage.from(job.storage_bucket).download(job.storage_path));
    }
    if (downloadError || !blob) throw new Error(`증빙파일 읽기 실패: ${downloadError?.message ?? "파일이 없습니다."}`);
    const file = new File([blob], job.original_filename, { type: job.content_type });
    let result;
    const openAiApiKey = process.env.OPENAI_API_KEY?.trim();
    if (openAiApiKey && (file.type === "application/pdf" || file.type.startsWith("image/"))) {
      await updateOcrJob(id, "PREPROCESSING", 45, { provider: "OPENAI" });
      try {
        result = await extractExpenseEvidenceWithOpenAI(file, {
          apiKey: openAiApiKey,
          onStage: async (stage) => updateOcrJob(id, stage, stage === "PREPROCESSING" ? 45 : stage === "RECOGNIZING" ? 65 : 85),
        });
      } catch (openAiError) {
        const openAiFailureMessage = openAiError instanceof Error ? openAiError.message : String(openAiError);
        console.error(`[expense-evidence] OpenAI vision failed for ${file.name}: ${openAiFailureMessage}`);
        await updateOcrJob(id, "RECOGNIZING", 70, { provider: "TESSERACT" });
        try {
          result = {
            ...await extractExpenseEvidenceFile(file),
            processingNote: `OpenAI 자동인식 실패 후 로컬 OCR로 전환됨 (${summarizeOcrError(openAiFailureMessage)})`,
          };
        } catch (fallbackError) {
          const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
          throw new Error(`OpenAI ${summarizeOcrError(openAiFailureMessage)}; 로컬 OCR ${summarizeOcrError(fallbackMessage)}`);
        }
      }
    } else {
      await updateOcrJob(id, "RECOGNIZING", 65, { provider: "TESSERACT" });
      result = { ...await extractExpenseEvidenceFile(file), processingNote: "OpenAI API 키가 없어 로컬 OCR로 처리됨" };
    }
    await updateOcrJob(id, "COMPLETED", 100, {
      completed_at: new Date().toISOString(),
      provider: result.provider ?? "TESSERACT",
      result_data: result,
      status: "COMPLETED",
    });
    if (usedOriginalSource) await supabase.storage.from(job.storage_bucket).remove([sourcePath]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[expense-evidence] background OCR failed for ${id}: ${message}`);
    await updateOcrJob(id, "FAILED", 100, { completed_at: new Date().toISOString(), error_message: message, status: "FAILED" });
  }
}

async function updateOcrJob(id: string, stage: EvidenceOcrJobStage, progress: number, values: Record<string, unknown> = {}) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;
  const { error } = await supabase.schema("finance").from("expense_evidence_ocr_jobs").update({
    ...values,
    progress,
    stage,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw new Error(`OCR 상태 저장 실패: ${error.message}`);
}

export async function createExpenseEvidenceDownloadUrlAction(storagePath: string) {
  await requireExpenseFile(storagePath);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const { data, error } = await supabase.storage.from(expenseEvidenceBucket).createSignedUrl(storagePath, 60);
  if (error) throw new Error(`증빙 원본 열기 실패: ${error.message}`);
  return data.signedUrl;
}

export async function deleteExpenseEvidenceAction(storagePath: string) {
  const access = await requireExpenseFile(storagePath, true);
  // A saved attachment is historical evidence. Detach its reference on save; retain its bytes.
  if (access.attached) return;
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const { error } = await supabase.storage.from(expenseEvidenceBucket).remove([storagePath, buildExpenseEvidenceOcrSourcePath(storagePath)]);
  if (error) throw new Error(`증빙파일 삭제 실패: ${error.message}`);
}

function summarizeOcrError(message: string) {
  return message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").replace(/\s+/g, " ").trim().slice(0, 360);
}

export async function discardUnlinkedExpenseEvidenceAction(id: string) {
  if (!id) throw new Error("정리할 영수증 정보를 확인해줘.");
  const access = await requireExpenseOcrJob(id, true);
  if (access.attached) throw new Error("이미 지출에 연결된 영수증은 등록 화면에서 제거할 수 없어.");
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const { data: job, error: jobError } = await supabase.schema("finance").from("expense_evidence_ocr_jobs")
    .select("storage_bucket,storage_path").eq("id", id).maybeSingle();
  if (jobError || !job) throw new Error("정리할 영수증 원본을 찾을 수 없어.");
  const { error: storageError } = await supabase.storage.from(job.storage_bucket)
    .remove([job.storage_path, buildExpenseEvidenceOcrSourcePath(job.storage_path)]);
  if (storageError) throw new Error(`영수증 파일을 정리하지 못했어: ${storageError.message}`);
  const { error: deleteError } = await supabase.schema("finance").from("expense_evidence_ocr_jobs").delete().eq("id", id);
  if (deleteError) throw new Error(`영수증 작업 기록을 정리하지 못했어: ${deleteError.message}`);
}

export async function saveExpenseResolutionAction(resolution: ManagedExpenseResolution) {
  return persistExpenseDraft(resolution, false);
}

function refreshExpenseLists() {
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/exp");
  revalidatePath("/finance/approval-inbox");
  revalidatePath("/approval/inbox");
}

export async function refreshWithdrawalDraftsAction() {
  await requireExpenseActor();
  refreshExpenseLists();
  revalidatePath("/finance/expense-authorizations");
  revalidatePath("/finance/expense-resolutions/bank-draft-manifest");
  revalidatePath("/finance/bank-transactions");
}

// One source per request lets the operator stop, or retry just the failed rows.
// Never treat a concurrently allocated resolution number as an edit.
export async function createWithdrawalDraftAction(resolution: ManagedExpenseResolution) {
  try {
    return { ok: true as const, draft: await measureServerRead("withdrawal-save", () => persistExpenseDraft(resolution, true)) };
  } catch (error) {
    console.warn("[withdrawal-draft] Unable to create draft", error);
    return { ok: false as const, error: error instanceof WithdrawalDraftError
      ? error.message : "저장하지 못했습니다. 연결 상태를 새로고침한 뒤 다시 시도해 주세요." };
  }
}

class WithdrawalDraftError extends Error {}

async function persistExpenseDraft(resolution: ManagedExpenseResolution, newWithdrawal: boolean) {
  const actor = await requireExpenseActor();
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  if (resolution.approvalStatus !== "작성중") throw new Error("먼저 초안을 저장하고 계정·결재선 연결을 확인한 뒤 승인요청해주세요.");
  if (newWithdrawal) {
    if (!resolution.bankTransactionId || resolution.expenseKind !== "BANK_POST_APPROVAL" ||
        resolution.resolutionType !== "SINGLE" || resolution.bankTransactions?.length || resolution.expenseItems?.length ||
        resolution.paymentStatus !== "지급전" || resolution.voucherNo || resolution.approvedAt || resolution.disbursedAt ||
        !resolution.subject.trim()) {
      throw new WithdrawalDraftError("출금 1건에 대한 사후결의 초안만 저장할 수 있습니다.");
    }
    const [pending, resolutionNo] = await Promise.all([
      readPendingWithdrawals(actor.organization_id, true, resolution.bankTransactionId),
      getNextExpenseResolutionNoFromSupabase(actor),
    ]);
    const source = pending.rows[0];
    if (!source || source.id !== resolution.bankTransactionId) {
      throw new WithdrawalDraftError("이미 연결되었거나 미결의 대상에서 제외된 출금입니다.");
    }
    if (source.withdrawalAmount !== resolution.totalPaymentAmount || source.sourceTransactionDate !== resolution.actualExpenseDate ||
        (source.counterparty || source.description || "거래처 미입력") !== resolution.vendorName || source.description !== resolution.reason) {
      throw new WithdrawalDraftError("원본 거래가 변경되었습니다. 출금내역을 다시 확인해 주세요.");
    }
    resolution = { ...resolution, resolutionNo, id: createExpenseResolutionInternalId(resolutionNo) };
  }
  if (resolution.usageDetails !== undefined) {
    const { validateUsage } = await import("@/features/finance/resolution-usage.server");
    await validateUsage(resolution, actor.organization_id);
  }
  // Only the authenticated VAT review command may attest to a receipt check.
  resolution = { ...resolution };
  delete resolution.vatReviewedAt;
  delete resolution.operatingAccount;
  delete resolution.vatReviewedBy;
  if (resolution.singleItems?.some(i => i.vatMode)) {
    const items = resolution.singleItems;
    if (items.some(i => !Number.isSafeInteger(i.vatAmount) || !Number.isSafeInteger(i.supplyAmount)
      || i.supplyAmount < 0 || i.vatAmount < 0 || i.supplyAmount+i.vatAmount !== i.totalAmount
      || i.vatAmount > Math.ceil(i.totalAmount/11)+1)
      || items.reduce((s,i) => s+i.totalAmount,0) !== resolution.totalPaymentAmount
      || items.reduce((s,i) => s+i.vatAmount,0) !== resolution.vat
      || resolution.supplyAmount+resolution.vat !== resolution.totalPaymentAmount) {
      throw new Error("품목별 공급가액·부가세·합계를 확인해 주세요.");
    }
  }
  const { data: row, error: existingError } = await supabase.schema("finance").from("expense_resolutions").select("id,organization_id,deleted_at").eq("id", resolution.id).maybeSingle();
  if (existingError) throw new Error("기존 결의서를 확인하지 못했습니다.");
  if (row && newWithdrawal) throw new WithdrawalDraftError("결의서 번호가 이미 사용되었습니다. 다시 시도해 주세요.");
  const access = row ? await requireExpenseRecord(resolution.id, true, actor) : null;
  const existingResolution = access?.resolution;
  assertLegacySmallExpenseReadOnly(resolution, existingResolution);
  if (existingResolution?.approvalStatus === "승인완료") throw new Error("승인 완료 문서는 직접 수정할 수 없습니다.");
  if (existingResolution?.createdAt && existingResolution.createdAt !== resolution.createdAt) throw new Error("작성일은 임의로 변경할 수 없습니다.");
  resolution = {
    ...resolution,
    author: existingResolution?.author ?? actor.display_name,
    correctedAccountSubjectId: preserveReviewedAccountId(existingResolution, resolution),
  };
  if (!row) resolution = { ...resolution, createdAt: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }) };
  // New drafts already checked the tenant-scoped source immediately above.
  if (resolution.bankTransactionId && !newWithdrawal) await assertExpenseRelatedRow("bank_transactions", resolution.bankTransactionId, actor);
  if (resolution.cardTransactionId) await assertExpenseRelatedRow("corporate_card_transactions", resolution.cardTransactionId, actor);
  if (resolution.approvalDocumentId) await assertExpenseRelatedRow("documents", resolution.approvalDocumentId, actor, "approval");
  if (resolution.vendorId) await assertExpenseRelatedRow("business_partners", resolution.vendorId, actor);
  if (resolution.originalResolutionId) await requireExpenseRecord(resolution.originalResolutionId, false, actor);
  for (const file of resolution.evidenceFiles ?? []) {
    if (file.storageBucket !== expenseEvidenceBucket) throw new Error("지출 증빙 저장소가 일치하지 않습니다.");
    await requireExpenseFile(file.storagePath);
  }
  await assertNoOtherBankResolution(actor.organization_id, resolution.id, [...new Set([
    resolution.bankTransactionId,
    ...(resolution.bankTransactions ?? []).map(link => link.id),
    ...(resolution.expenseItems ?? []).map(item => item.bankTransactionId),
  ].filter((id): id is string => Boolean(id)))]);
  if (resolution.cardTransactionId) {
    const { data: linkedCard, error: linkedCardError } = await supabase.schema("finance").from("corporate_card_transactions").select("linked_resolution_id").eq("id", resolution.cardTransactionId).maybeSingle();
    if (linkedCardError) throw new Error(`법인카드 거래 중복연결 확인 실패: ${linkedCardError.message}`);
    if (linkedCard?.linked_resolution_id && linkedCard.linked_resolution_id !== resolution.id) throw new Error("이미 다른 지출결의서에 연결된 법인카드 거래입니다.");
  }
  if (resolution.expenseKind) {
    resolution = { ...resolution, evidenceStatus: normalizeEvidenceStatus(resolution.evidenceKind ?? "NONE", resolution.evidenceStatus ?? "NONE") };
  }
  resolution = await verifySalaryDraft(actor, resolution);
  if (resolution.resolutionType === "SINGLE" && resolution.budgetId) {
    const budgetView = await loadExpenseResolutionBudgetView([resolution], actor.organization_id);
    if (budgetView.lookupStatuses[resolution.id] !== "LINKED") {
      throw new Error("선택한 예산이 현재 공식 예산과 연결되지 않아. 예산 세부항목과 귀속월을 다시 선택해줘.");
    }
    const liveBudgetResolution = budgetView.resolutions[0];
    resolution = {
      ...resolution,
      budgetMonth: `${liveBudgetResolution.budgetSnapshot.budgetPeriod}-01`,
      budgetSnapshot: liveBudgetResolution.budgetSnapshot,
    };
  }
  const staff = resolution.author === actor.display_name ? actor.expense_writer_route : existingResolution?.approvalPolicy?.staff;
  resolution = prepareExpenseApprovalDraft(resolution, existingResolution ?? null, canManageAccounting(actor.permissions), undefined, staff ?? undefined);
  if (resolution.expenseKind === "BANK_POST_APPROVAL") {
    resolution = { ...resolution, expenseTiming: "REIMBURSEMENT", expenseBurdenType: "ORGANIZATION_PAID", paymentFlowType: "사후정산", executionMethod: "AUTHORIZATION_ONLY", isPostApproval: true };
  }
  let saved = await upsertExpenseResolutionInSupabase(resolution, existingResolution ?? null, randomUUID());
  if (!saved.authorization?.author_user_id || saved.authorization.steps.length < saved.approvalLine.length) {
    try {
      const authorization = await autoLinkExpenseAccounts(saved, actor);
      if (authorization) {
        saved = { ...saved, authorization };
        if (!newWithdrawal) revalidatePath("/finance/expense-authorizations");
      }
    } catch (error) {
      console.warn("[expense-save] Draft saved; automatic account link failed", error);
    }
  }
  if (saved.representativeAccountTitle !== "급여" && usesBankDraftBudgetPreparation(saved, actor) && !saved.budgetId && saved.authorization?.author_user_id === actor.user_id) {
    try {
      const prepared = await prepareBankDraftBudget(saved, newWithdrawal);
      if (prepared?.state === "READY") {
        const current = await requireExpenseRecord(saved.id, false, actor);
        saved = { ...current.resolution, authorization: current.binding };
      }
    } catch (error) {
      console.warn("[expense-save] Draft saved; automatic budget preparation failed", error);
    }
  }
  // The batch controller refreshes all affected lists once, including on stop.
  if (!newWithdrawal) refreshExpenseLists();
  return saved;
}

export async function saveMonthlyBankExpenseDraftBatchAction(input: {
  items: Array<{ resolution: ManagedExpenseResolution; reviewContract: ExpenseBankDraftReviewContract }>;
  month: string;
}) {
  if (!input.items.length) throw new Error("저장할 월별 초안이 없어.");
  const saved = await commitExpenseSaveBatch(input.items, input.month, randomUUID());
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/expense-resolutions/bank-draft-manifest");
  revalidatePath("/finance/bank-transactions");
  return saved;
}

export async function convertQuickExpenseResolutionAction(sourceId: string, resolution: ManagedExpenseResolution) {
  if (!sourceId.trim()) throw new Error("전환할 간편지출 원본이 필요합니다.");
  if (resolution.approvalStatus !== "작성중") throw new Error("먼저 전환 초안을 저장한 뒤 승인요청해주세요.");
  const saved = await convertQuickExpenseToResolution(sourceId, resolution);
  revalidatePath("/finance/quick-expenses");
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/expenses");
  revalidatePath("/finance/exp");
  return saved;
}

export async function deleteExpenseResolutionAction(resolutionId: string, _actorLabel: string) {
  void _actorLabel;
  const { actor, resolution, binding } = await requireExpenseRecord(resolutionId);
  if (!canManageAccounting(actor.permissions) && binding?.author_user_id !== actor.user_id) {
    throw new Error("연결된 작성자 또는 관리자만 지출결의서를 삭제할 수 있습니다.");
  }
  await commitExpenseCommand("DELETE", resolutionId, resolution, { reason: "작성자 요청 삭제", expected_binding_version: binding?.version ?? 0 }, randomUUID());
  revalidatePath("/finance/expense-resolutions");
}

export async function saveExpenseFactConfirmationAction(input: ExpenseFactConfirmationInput) {
  const { actor, resolution, binding } = await requireExpenseRecord(input.resolutionId, true);
  if (input.id) await requireExpenseFact(input.id, input.resolutionId, true);
  if (input.detailTransactionId) {
    const { data, error } = await getSupabaseServerClient()!.schema("finance").from("expense_detail_transactions").select("id").eq("id", input.detailTransactionId).eq("resolution_id", input.resolutionId).is("deleted_at", null).maybeSingle();
    if (error || !data) throw new Error("해당 결의서의 상세 거래가 아닙니다.");
  }
  if (input.confirmerLabel || input.electronicConfirmation && Object.keys(input.electronicConfirmation).length) throw new Error("사실확인 서명은 계정 기반 확인 절차가 연결된 후 사용할 수 있습니다. 초안은 저장할 수 있습니다.");
  const draft = { ...input, authorLabel: actor.display_name };
  delete draft.confirmerLabel;
  delete draft.electronicConfirmation;
  const { id } = await commitExpenseCommand("FACT_SAVE", input.resolutionId, resolution, { input: draft, expected_binding_version: binding?.version ?? 0 }, randomUUID()) as { id: string };
  revalidatePath("/finance/expense-resolutions");
  return id;
}

export async function listExpenseFactConfirmationsAction(resolutionId: string) {
  await requireExpenseRecord(resolutionId);
  return listExpenseFactConfirmations(resolutionId);
}

export async function deleteExpenseFactConfirmationAction(id: string, resolutionId: string, _actorLabel: string) {
  void _actorLabel;
  const { resolution, binding } = await requireExpenseFact(id, resolutionId, true);
  await commitExpenseCommand("FACT_DELETE", resolutionId, resolution, { input: { id, resolutionId }, expected_binding_version: binding?.version ?? 0 }, randomUUID());
  revalidatePath("/finance/expense-resolutions");
}

export async function uploadExpenseFactSupportingFileAction(formData: FormData) {
  const file = formData.get("file");
  const factConfirmationId = String(formData.get("factConfirmationId") ?? "");
  const resolutionId = String(formData.get("resolutionId") ?? "");
  const { actor } = await requireExpenseFact(factConfirmationId, resolutionId, true);
  const currentUserLabel = actor.display_name;
  if (!(file instanceof File) || !file.size) throw new Error("보완자료 파일을 선택해주세요.");
  if (!factConfirmationId || !resolutionId) throw new Error("지출사실확인서를 먼저 저장해주세요.");
  if (file.size > maxEvidenceFileSize) throw new Error("보완자료는 10MB 이하만 업로드할 수 있습니다.");
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const id = randomUUID();
  const storagePath = `fact-confirmations/${resolutionId}/${factConfirmationId}/${id}-${file.name.replace(/[^\dA-Za-z가-힣._-]/g, "_")}`;
  const { error: uploadError } = await supabase.storage.from(expenseEvidenceBucket).upload(storagePath, file, { contentType: file.type, upsert: false });
  if (uploadError) throw new Error(`보완자료 저장 실패: ${uploadError.message}`);
  const { error: rowError } = await supabase.schema("finance").from("expense_supporting_files").insert({ fact_confirmation_id: factConfirmationId, id, original_filename: file.name, resolution_id: resolutionId, storage_bucket: expenseEvidenceBucket, storage_path: storagePath, uploaded_by_label: currentUserLabel });
  if (rowError) { await supabase.storage.from(expenseEvidenceBucket).remove([storagePath]); throw new Error(`보완자료 연결 실패: ${rowError.message}`); }
  const { error: auditError } = await supabase.schema("finance").from("expense_workflow_audit_logs").insert({ action: "FACT_SUPPORTING_FILE_ATTACHED", actor_label: currentUserLabel, after_data: { factConfirmationId, fileName: file.name, storagePath }, resolution_id: resolutionId });
  if (auditError) throw new Error(`감사로그 저장 실패: ${auditError.message}`);
  revalidatePath("/finance/expense-resolutions");
  return { fileName: file.name, id };
}

export async function linkBankTransactionAction(input: { bankTransactionId: string; resolutionId: string; actorLabel: string }) {
  const { actor, resolution, binding } = await requireExpenseRecord(input.resolutionId, true);
  await assertExpenseRelatedRow("bank_transactions", input.bankTransactionId, actor);
  await assertNoOtherBankResolution(actor.organization_id, input.resolutionId, [input.bankTransactionId]);
  const { data: transaction, error } = await getSupabaseServerClient()!.schema("finance").from("bank_transactions").select("transacted_at,withdrawal_amount,deposit_amount,transaction_kind,raw_payload").eq("id", input.bankTransactionId).eq("organization_id", actor.organization_id).single();
  if (error || !transaction || inferTransactionKind(transaction.transaction_kind, Number(transaction.deposit_amount), Number(transaction.withdrawal_amount)) !== "출금") throw new Error("연결할 통장 출금거래를 찾을 수 없습니다. 입출금 구분과 금액을 확인해줘.");
  const actualExpenseDate = typeof transaction.raw_payload?.transaction_date === "string" && transaction.raw_payload.transaction_date
    ? transaction.raw_payload.transaction_date.slice(0, 10)
    : new Date(transaction.transacted_at).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  await upsertExpenseResolutionInSupabase({ ...resolution, authorization: binding, actualExpenseDate, bankTransactionId: input.bankTransactionId, expenseKind: "BANK_POST_APPROVAL", isPostApproval: true, approvalStatus: "작성중", currentApprover: undefined, approvedAt: undefined, approvalLine: resolution.approvalLine.map((step) => ({ ...step, status: "대기", processedAt: undefined })) }, resolution, randomUUID());
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/bank-transactions");
  return { actualExpenseDate, withdrawalAmount: Number(transaction.withdrawal_amount) };
}

export async function saveExpenseComplianceSettingsAction(organizationId: string, settings: ExpenseComplianceSettings) {
  const actor = await requireExpenseActor("MANAGE");
  if (organizationId !== actor.organization_id) throw new Error("다른 조합의 설정은 변경할 수 없습니다.");
  await saveExpenseComplianceSettings(actor.organization_id, settings);
  revalidatePath("/finance/expense-resolutions");
}

export async function transitionExpenseApprovalAction(input: ApprovalTransitionRequest) {
  let access = await requireExpenseRecord(input.resolutionId);
  const { resolution, actor, binding } = access;
  if (input.command === "REQUEST" && usesBankDraftBudgetPreparation(resolution, actor)
    && binding?.author_user_id === actor.user_id && input.expectedAuthorizationVersion === binding.version
    && input.expectedStatus === resolution.approvalStatus && input.expectedCurrentApprover === resolution.currentApprover) {
    const prepared = await prepareBankDraftBudget(resolution);
    if (prepared?.state === "BUDGET_SHORTAGE") {
      throw new ApprovalWorkflowError("연간 승인예산이 부족해. 상신 준비에서 예산 조정 상태를 확인해줘.");
    }
    if (prepared?.state !== "READY") {
      throw new ApprovalWorkflowError("상신 준비에서 공식 예산, 통장 원본과 결재 조건을 확인해줘.");
    }
    if (prepared.version !== binding.version) {
      access = await requireExpenseRecord(input.resolutionId, false, actor);
      if (access.binding?.version !== prepared.version || access.updatedAt !== prepared.updatedAt) {
        throw new ApprovalWorkflowError("상신 준비 이후 결의서가 변경됐어. 다시 조회해줘.");
      }
      input = { ...input, expectedAuthorizationVersion: prepared.version };
    }
  }
  return transitionExpenseApprovalForRecord(input, access);
}

function usesBankDraftBudgetPreparation(resolution: ManagedExpenseResolution, actor: Awaited<ReturnType<typeof requireExpenseActor>>) {
  return canPrepareBankDraftSubmissions(actor) && resolution.approvalStatus === "작성중"
    && resolution.expenseKind === "BANK_POST_APPROVAL" && resolution.resolutionType === "SINGLE"
    && Boolean(resolution.actualExpenseDate) && !resolution.approvalDocumentId && !resolution.budgetOverReason?.trim()
    && resolution.approvalPolicy?.kind !== "HISTORICAL";
}

async function prepareBankDraftBudget(resolution: ManagedExpenseResolution, deferRefresh = false) {
  if (!resolution.actualExpenseDate) return;
  const range = { from: resolution.actualExpenseDate, through: resolution.actualExpenseDate };
  const preview = await prepareBankDraftSubmissionsAction(range, undefined, resolution.id);
  const draft = preview.rows[0];
  if (draft?.state !== "PREPARE") return draft;
  const selection = [bankDraftPreparationSelection(draft, preview.date)];
  const prepared = deferRefresh
    ? await prepareBankDraftSubmissionsAction(range, selection, resolution.id, undefined, true)
    : await prepareBankDraftSubmissionsAction(range, selection, resolution.id);
  return prepared.rows[0];
}

function isAnnualBudgetShortage(error: unknown): error is Error {
  return error instanceof Error && /^연간 승인예산이 [\d,]+원 부족합니다\. 예산 조정 상태를 확인해주세요\.$/.test(error.message);
}

export async function transitionExpenseApprovalResultAction(input: ApprovalTransitionRequest): Promise<ApprovalTransitionResult> {
  try {
    return { ok: true, data: await transitionExpenseApprovalAction(input) };
  } catch (error) {
    if (error instanceof ApprovalWorkflowError) return { ok: false, error: error.message };
    if (isAnnualBudgetShortage(error) || (error instanceof Error && error.message.startsWith("월 또는 연간 예산이 부족해."))) return { ok: false, error: error.message };
    console.error("[expense-approval] Server action failed", error);
    return { ok: false, error: "결재 상태를 변경하지 못했습니다. 새로고침 후 다시 시도해주세요." };
  }
}

async function transitionExpenseApprovalForRecord(
  input: ApprovalTransitionRequest,
  { actor, resolution: current, binding }: Awaited<ReturnType<typeof requireExpenseRecord>>,
  batch?: { settings: ExpenseComplianceSettings | null },
) {
  if (current.approvalStatus !== input.expectedStatus || current.currentApprover !== input.expectedCurrentApprover)
    throw new ApprovalWorkflowError("다른 사용자가 먼저 결재 상태를 변경했습니다. 목록을 새로고침해주세요.");
  if (input.command === "REQUEST" && hasExpenseApprovalRouteDrift(current)) {
    throw new ApprovalWorkflowError(expenseApprovalRouteRefreshMessage);
  }
  const bindingMatchesCurrentLine = binding?.steps.every((step) => {
    const currentStep = current.approvalLine[step.order - 1];
    return currentStep
      && step.legacy_step?.approver === currentStep.approver
      && step.legacy_step?.role === currentStep.role;
  });
  if (!binding?.author_user_id || binding.steps.length !== current.approvalLine.length || !bindingMatchesCurrentLine)
    throw new ApprovalWorkflowError("작성자와 결재선의 로그인 계정 연결을 먼저 확인해주세요.");
  if (input.expectedAuthorizationVersion !== binding.version) throw new ApprovalWorkflowError("계정 연결 또는 결의 내용이 변경되었습니다. 다시 조회해주세요.");
  const index = current.approvalLine.findIndex(step => step.status === "결재대기");
  const assigned = binding.steps.find(step => step.order === index + 1);
  if (input.command === "REQUEST" && binding.author_user_id !== actor.user_id) throw new ApprovalWorkflowError("연결된 작성자만 승인요청할 수 있습니다.");
  if (input.command === "REQUEST"
    && binding.steps.some(step => step.approver_user_id === binding.author_user_id)) {
    throw new ApprovalWorkflowError("지출결의서 작성자 계정은 실제 결재 단계에 연결할 수 없습니다.");
  }
  if (input.command === "APPROVE" && binding.author_user_id === actor.user_id) throw new ApprovalWorkflowError("작성자는 본인 문서를 결재할 수 없습니다.");
  if (["APPROVE", "REJECT"].includes(input.command) && assigned?.approver_user_id !== actor.user_id) throw new ApprovalWorkflowError("현재 순서에 연결된 결재자만 처리할 수 있습니다.");
  if (input.command === "CANCEL" && !canManageAccounting(actor.permissions)) throw new ApprovalWorkflowError("승인취소에는 지출결의 관리 권한이 필요합니다.");
  if (input.command === "APPROVE" && getLegacyPendingExpenseApprovalRoute(current)) throw new ApprovalWorkflowError(pendingExpenseApprovalRefreshMessage);
  if (input.command === "REQUEST" || input.command === "APPROVE" || input.command === "REJECT") {
    assertExpenseApprovalPeriod(current, input.command === "REQUEST");
    assertExpenseActorPeriod(actor.display_name, current.approvalPolicy, input.command);
  }
  const settings = batch ? batch.settings : await getExpenseComplianceSettings(actor.organization_id);
  const isFinal = index === current.approvalLine.length - 1;
  if (isFinal && input.command === "APPROVE") {
    const issue = await checkProjectApprovals(actor.organization_id)(current);
    if (issue) throw new ApprovalWorkflowError(issue);
  }
  const automaticLink = input.command === "REQUEST" && !batch
    ? await prepareAutomaticExpenseBudgetLink(current, actor.organization_id, undefined, actor.user_id)
    : undefined;
  const approvalResolution = automaticLink ?? current;
  const budgetPeriod = approvalResolution.budgetSnapshot?.budgetPeriod;
  const needsBudgetDecision = input.command === "REQUEST" || input.command === "APPROVE";
  const budgetView = !automaticLink && needsBudgetDecision && budgetPeriod
    ? await loadExpenseResolutionBudgetView([current], actor.organization_id)
    : undefined;
  const liveBudgetResolution = budgetView?.resolutions[0] ?? approvalResolution;
  const budgetLookupStatus = automaticLink ? "LINKED" : budgetView?.lookupStatuses[current.id];
  const budgetDecision = budgetLookupStatus
    ? createExpenseBudgetDecisionSnapshot(liveBudgetResolution, budgetLookupStatus)
    : undefined;
  if (input.command === "REQUEST" || input.command === "APPROVE" && isFinal) {
    if (automaticLink && !(actor.organization_id === businessBudgetOrganization && projectBudgetLabel(automaticLink))
      && (automaticLink.budgetSnapshot.annualRemainingAmount ?? automaticLink.budgetSnapshot.remainingBudgetAmount) < 0) {
      throw new ApprovalWorkflowError("예상 잔액이 부족합니다. 예산 조정 또는 집행금액을 확인해 주세요.");
    }
    const budgetLinkError = getExpenseResolutionBudgetLinkError(approvalResolution, budgetLookupStatus);
    if (budgetLinkError) throw new ApprovalWorkflowError(budgetLinkError);
    if (input.command === "REQUEST") {
      const validation = validateSavedExpenseResolution(approvalResolution);
      if (validation.errors.length) throw new ApprovalWorkflowError(validation.errors.join(" "));
    }
    if (current.expenseBurdenType === "CORPORATE_CARD" && current.cardSettlementMode === "BANK_DIRECT") {
      if (!isBankVerifiedCorporateCard(current)) throw new ApprovalWorkflowError("법인 체크카드의 통장 건별출금 내역을 연결한 후 승인요청할 수 있습니다.");
    } else if (current.cardReconciliationStatus === "PENDING" && !current.cardTransactionId) {
      throw new ApprovalWorkflowError("실제 법인카드 승인내역을 연결한 후 승인요청할 수 있습니다.");
    }
    if (current.approvalDocumentId) await assertExpenseRelatedRow("documents", current.approvalDocumentId, actor, "approval");
    await assertBankPostApprovalSources(current, actor.organization_id);
    // The approval command requires the saved governance fields to remain unchanged.
    const checked = await validateDirectExpenseGovernance(approvalResolution, settings);
    if (current.directExpenseDecision === "REQUIRED" && checked.directExpenseDecision !== "REQUIRED" && !current.approvalDocumentId) {
      throw new ApprovalWorkflowError("저장된 기안 적용 기준이 변경됐습니다. 수정 화면에서 초안을 다시 저장한 뒤 승인요청해주세요.");
    }
  }
  if (input.command === "APPROVE" && isFinal && current.evidenceStatus === "NONE") {
    if (settings && !settings.allowNoEvidenceApproval) throw new ApprovalWorkflowError("설정에 따라 증빙 없는 지출은 승인할 수 없습니다.");
    if (settings?.noEvidenceApproverRole && assigned?.legacy_step.role !== settings.noEvidenceApproverRole) throw new ApprovalWorkflowError("증빙 없는 지출의 지정 결재 역할을 확인해주세요.");
  }
  // UUID authorizes execution. Legacy labels are used only by the compatibility state calculator.
  const legacyLabel = input.command === "REQUEST" ? current.author : input.command === "CANCEL" ? actor.display_name : current.currentApprover!;
  const transition = { actorLabel: legacyLabel, command: input.command, reason: input.reason, settings: settings ?? undefined };
  let transitioned = transitionExpenseApproval({ ...transition, resolution: approvalResolution });
  let savedSource = current;
  if (automaticLink) {
    const budgetDraft = await upsertExpenseResolutionInSupabase({ ...automaticLink, authorization: binding }, current, randomUUID());
    savedSource = stripExpenseAuthorization(budgetDraft);
    revalidateExpenseApprovalViews();
    if (budgetDraft.authorization?.version !== binding.version + 1) {
      throw new ApprovalWorkflowError("예산 연결을 저장했어. 결의서를 새로고침한 뒤 승인요청해줘.");
    }
    transitioned = transitionExpenseApproval({ ...transition, resolution: savedSource });
  }
  const history = transitioned.history.map((item, i) => i < savedSource.history.length ? item : { ...item, actorName: actor.display_name, actorTitle: "" });
  if (budgetDecision && history[savedSource.history.length]) history[savedSource.history.length] = { ...history[savedSource.history.length], budgetDecision };
  const payload = {
    command: input.command, after: { ...transitioned, history }, reason: input.reason,
    expected_binding_version: automaticLink ? binding.version + 1 : binding.version,
  };
  if (batch) {
    // The batch reports outcomes and refreshes the list. It does not render each saved record.
    return await commitExpenseCommand("APPROVAL", input.resolutionId, current, payload, randomUUID(), { actor, includeAuthorization: false }) as ManagedExpenseResolution;
  }
  const saved = await commitExpenseCommand("APPROVAL", input.resolutionId, savedSource, payload, randomUUID());
  revalidateExpenseApprovalViews();
  const savedWithCheckedBudget = budgetLookupStatus
    ? { ...saved, budgetSnapshot: liveBudgetResolution.budgetSnapshot }
    : saved;
  // Refresh totals after the command updates approval reservations.
  // Optional reads must not report a completed command as failed.
  if (budgetPeriod && saved.approvalStatus !== "승인완료") {
    try {
      return (await loadExpenseResolutionBudgetView([saved], actor.organization_id)).resolutions[0];
    } catch (error) {
      console.warn("[expense-approval] Budget refresh after successful transition failed", error);
    }
  }
  return savedWithCheckedBudget as ManagedExpenseResolution;
}

function revalidateExpenseApprovalViews() {
  revalidatePath("/finance");
  revalidatePath("/finance/vat-review");
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/approval-inbox");
  revalidatePath("/approval/inbox");
  revalidatePath("/finance/workspace");
}

export async function requestPreparedBankDraftApprovalsAction(
  range: { from: string; through: string },
  expected: BankDraftPreparationSelection[],
  excludedDraftIds?: string[],
): Promise<BankDraftSubmissionOutcome[]> {
  const actor = await requireExpenseActor("MANAGE");
  if (!canPrepareBankDraftSubmissions(actor)) throw new Error("등록된 작성자 계정에서 본인 문서만 상신할 수 있습니다.");
  if (!Array.isArray(expected) || expected.length === 0 || expected.length > bankDraftSubmissionChunkSize
    || new Set(expected.map(item => item.id)).size !== expected.length) {
    throw new Error("승인요청 대상을 다시 조회해줘.");
  }

  const preview = excludedDraftIds?.length
    ? await prepareBankDraftSubmissionsAction(range, undefined, undefined, excludedDraftIds)
    : await prepareBankDraftSubmissionsAction(range);
  const rowsById = new Map(preview.rows.map(row => [row.id, row]));
  const settings = await getExpenseComplianceSettings(actor.organization_id);
  const changedMessage = "준비 상태나 문서가 바뀌었어. 준비 대상을 다시 확인해줘.";
  const outcomes: BankDraftSubmissionOutcome[] = [];
  for (const item of expected) {
    const row = rowsById.get(item.id);
    try {
      if (row?.state !== "READY" || preview.date !== item.referenceDate
        || row.version !== item.version || row.updatedAt !== item.updatedAt) {
        throw new Error(changedMessage);
      }
      const access = await requireExpenseRecord(row.id, false, actor);
      if (access.updatedAt !== row.updatedAt || access.binding?.version !== row.version
        || access.resolution.expenseKind !== "BANK_POST_APPROVAL" || access.binding.author_user_id !== actor.user_id) {
        throw new Error(changedMessage);
      }
      await transitionExpenseApprovalForRecord({
        actorLabel: actor.display_name,
        command: "REQUEST",
        expectedStatus: "작성중",
        expectedAuthorizationVersion: row.version,
        resolutionId: row.id,
      }, access, { settings });
      outcomes.push({ id: row.id, submitted: true });
    } catch (error) {
      outcomes.push({ id: item.id, submitted: false, message: error instanceof Error ? error.message : "승인요청 결과를 확인하지 못했어." });
    }
  }
  if (outcomes.some(outcome => outcome.submitted)) revalidateExpenseApprovalViews();
  return outcomes;
}

export async function transitionExpenseApprovalBatchAction(input: BatchApprovalTransitionRequest) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-([012]\d|3[01])$/.test(input.referenceDate)) {
    throw new ApprovalWorkflowError("업무 기준일을 확인해주세요.");
  }
  const reason = input.reason.trim();
  if (!reason) throw new ApprovalWorkflowError("일괄 결재 사유가 필요합니다.");
  if (reason.length > 300) throw new ApprovalWorkflowError("일괄 결재 사유는 300자 이하로 입력해주세요.");
  if (!input.idempotencyKey.trim()) throw new ApprovalWorkflowError("일괄 결재 처리키가 필요합니다.");
  if (!input.items.length || input.items.length > 50) throw new ApprovalWorkflowError("일괄 결재는 1건 이상 50건 이하만 처리할 수 있습니다.");
  if (new Set(input.items.map((item) => item.resolutionId)).size !== input.items.length) throw new ApprovalWorkflowError("중복된 지출결의가 있습니다.");

  const accesses = await Promise.all(input.items.map((item) => requireExpenseRecord(item.resolutionId)));
  const actor = accesses[0]?.actor ?? await requireExpenseActor();
  if (accesses.some((access) => access.actor.organization_id !== actor.organization_id || access.actor.user_id !== actor.user_id)) {
    throw new ApprovalWorkflowError("같은 로그인 계정의 지출결의만 일괄 처리할 수 있습니다.");
  }
  const settings = await getExpenseComplianceSettings(actor.organization_id);
  const currentResolutions = accesses.map((access) => access.resolution);
  const periods = currentResolutions.map((resolution) => resolution.budgetSnapshot?.budgetPeriod).filter(Boolean);
  const budgetView = periods.length
    ? await loadExpenseResolutionBudgetView(currentResolutions, actor.organization_id)
    : undefined;
  const liveById = new Map((budgetView?.resolutions ?? currentResolutions).map((resolution) => [resolution.id, resolution]));
  const batchComment = `업무 기준일 ${input.referenceDate} · ${reason} · 실제 승인시각 별도 기록`;

  const commands = [] as Array<{ id: string; expected: ManagedExpenseResolution; payload: Record<string, unknown> }>;
  const projectCheck = checkProjectApprovals(actor.organization_id);
  for (let itemIndex = 0; itemIndex < input.items.length; itemIndex += 1) {
    const request = input.items[itemIndex];
    const { resolution: current, binding } = accesses[itemIndex];
    const budgetLookupStatus = budgetView?.lookupStatuses[current.id];
    if (getLegacyPendingExpenseApprovalRoute(current)) throw new ApprovalWorkflowError(`${current.resolutionNo}: ${pendingExpenseApprovalRefreshMessage}`);
    assertExpenseApprovalPeriod(current);
    assertExpenseActorPeriod(actor.display_name, current.approvalPolicy, "APPROVE");
    if (current.approvalStatus !== request.expectedStatus || current.currentApprover !== request.expectedCurrentApprover) {
      throw new ApprovalWorkflowError(`${current.resolutionNo}: 다른 사용자가 먼저 결재 상태를 변경했습니다.`);
    }
    const bindingMatchesCurrentLine = binding?.steps.every((step) => {
      const currentStep = current.approvalLine[step.order - 1];
      return currentStep && step.legacy_step?.approver === currentStep.approver && step.legacy_step?.role === currentStep.role;
    });
    if (!binding?.author_user_id || binding.steps.length !== current.approvalLine.length || !bindingMatchesCurrentLine) {
      throw new ApprovalWorkflowError(`${current.resolutionNo}: 작성자와 결재선의 로그인 계정 연결을 먼저 확인해주세요.`);
    }
    if (request.expectedAuthorizationVersion !== binding.version) throw new ApprovalWorkflowError(`${current.resolutionNo}: 계정 연결 또는 결의 내용이 변경되었습니다.`);
    const activeIndex = current.approvalLine.findIndex((step) => step.status === "결재대기");
    const assigned = binding.steps.find((step) => step.order === activeIndex + 1);
    if (binding.author_user_id === actor.user_id) throw new ApprovalWorkflowError("작성자는 본인 문서를 결재할 수 없습니다.");
    if (activeIndex < 0 || assigned?.approver_user_id !== actor.user_id) throw new ApprovalWorkflowError(`${current.resolutionNo}: 현재 순서에 연결된 결재자만 처리할 수 있습니다.`);
    const isFinal = activeIndex === current.approvalLine.length - 1;
    if (isFinal) {
      const issue = await projectCheck(current);
      if (issue) throw new ApprovalWorkflowError(`${current.resolutionNo}: ${issue}`);
      const budgetLinkError = getExpenseResolutionBudgetLinkError(current, budgetLookupStatus);
      if (budgetLinkError) throw new ApprovalWorkflowError(`${current.resolutionNo}: ${budgetLinkError}`);
      if (current.expenseBurdenType === "CORPORATE_CARD" && current.cardSettlementMode === "BANK_DIRECT") {
        if (!isBankVerifiedCorporateCard(current)) throw new ApprovalWorkflowError(`${current.resolutionNo}: 현금카드의 통장 건별출금 내역을 먼저 연결해주세요.`);
      } else if (current.cardReconciliationStatus === "PENDING" && !current.cardTransactionId) {
        throw new ApprovalWorkflowError(`${current.resolutionNo}: 실제 카드 승인내역을 먼저 연결해주세요.`);
      }
      if (current.approvalDocumentId) await assertExpenseRelatedRow("documents", current.approvalDocumentId, actor, "approval");
      await assertBankPostApprovalSources(current, actor.organization_id);
      await validateDirectExpenseGovernance(current, settings);
      if (current.evidenceStatus === "NONE") {
        if (settings && !settings.allowNoEvidenceApproval) throw new ApprovalWorkflowError(`${current.resolutionNo}: 설정에 따라 증빙 없는 지출은 승인할 수 없습니다.`);
        if (settings?.noEvidenceApproverRole && assigned.legacy_step.role !== settings.noEvidenceApproverRole) {
          throw new ApprovalWorkflowError(`${current.resolutionNo}: 증빙 없는 지출의 지정 결재 역할을 확인해주세요.`);
        }
      }
    }

    const transitioned = transitionExpenseApproval({
      actorLabel: current.currentApprover!,
      command: "APPROVE",
      reason: batchComment,
      resolution: current,
      settings: settings ?? undefined,
    });
    const history = transitioned.history.map((historyItem, historyIndex) => historyIndex < current.history.length
      ? historyItem
      : { ...historyItem, actorName: actor.display_name, actorTitle: "" });
    const liveResolution = liveById.get(current.id) ?? current;
    if (budgetLookupStatus && history[current.history.length]) {
      history[current.history.length] = {
        ...history[current.history.length],
        budgetDecision: createExpenseBudgetDecisionSnapshot(liveResolution, budgetLookupStatus),
      };
    }
    commands.push({
      id: current.id,
      expected: current,
      payload: {
        command: "APPROVE",
        after: { ...transitioned, history },
        reason: batchComment,
        expected_binding_version: binding.version,
      },
    });
  }

  const saved = await commitExpenseApprovalBatch(commands, input.idempotencyKey);
  revalidateExpenseApprovalViews();
  return saved;
}

export async function transitionExpenseApprovalBatchResultAction(input: BatchApprovalTransitionRequest): Promise<
  { ok: true; data: ManagedExpenseResolution[] } | { ok: false; error: string }
> {
  try {
    return { ok: true, data: await transitionExpenseApprovalBatchAction(input) };
  } catch (error) {
    if (error instanceof ApprovalWorkflowError || isAnnualBudgetShortage(error)) return { ok: false, error: error.message };
    console.error("[expense-approval] Batch server action failed", error);
    return { ok: false, error: "일괄 결재를 처리하지 못했습니다. 새로고침 후 다시 시도해주세요." };
  }
}

export async function transitionExpenseDisbursementAction(input: DisbursementTransitionRequest) {
  const actor = await requireExpenseActor("PAY");
  await requireExpenseRecord(input.resolutionId, false, actor);
  input = { ...input, actorLabel: actor.display_name };
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  if (!input.idempotencyKey.trim()) throw new Error("지급 처리키가 필요합니다.");

  if (["VOUCHER_CREATE", "VOUCHER_CONFIRM", "VOUCHER_CANCEL"].includes(input.command)) {
    // Check before legacy operation/source writes; managed drafts have one atomic owner.
    await assertLegacyVoucherEditable(input.resolutionId);
  }

  const { data: integratedTransaction, error: integratedError } = await supabase
    .schema("finance")
    .from("workflow_transactions")
    .select("id")
    .eq("organization_id", actor.organization_id)
    .eq("source_kind", "RESOLUTION")
    .eq("source_id", input.resolutionId)
    .maybeSingle();
  if (integratedError) throw new Error(`통합 회계·자금 연결 확인 실패: ${integratedError.message}`);
  if (integratedTransaction)
    throw new Error("통합 연결된 건의 실제 지급과 전표는 지급관리·수입지출 전표관리에서 처리해주세요.");

  const operation = {
    command: input.command,
    idempotency_key: input.idempotencyKey,
    request_data: input,
    resolution_id: input.resolutionId,
    status: "PROCESSING",
  };
  const { data: inserted, error: insertError } = await supabase
    .schema("finance")
    .from("expense_workflow_operations")
    .insert(operation)
    .select("id")
    .maybeSingle();
  if (insertError) {
    const { data: existing, error: existingError } = await supabase
      .schema("finance")
      .from("expense_workflow_operations")
      .select("status,result_data,error_message")
      .eq("idempotency_key", input.idempotencyKey)
      .eq("resolution_id", input.resolutionId)
      .maybeSingle();
    if (existingError || !existing) throw new Error(`지급 처리 등록 실패: ${insertError.message}`);
    if (existing.status === "COMPLETED" && existing.result_data) return existing.result_data as ManagedExpenseResolution;
    if (existing.status === "FAILED") throw new Error(existing.error_message || "이전 지급 처리가 실패했습니다.");
    throw new Error("동일한 지급 처리가 진행 중입니다. 잠시 후 새로고침해주세요.");
  }
  if (!inserted) throw new Error("지급 처리 등록 결과를 확인할 수 없습니다.");

  try {
    const { resolution, binding, updatedAt } = await requireExpenseRecord(input.resolutionId, false, actor);
    const current = { ...resolution, authorization: binding };
    const canRecoverIncompleteDraft = input.command === "VOUCHER_CREATE"
      && input.expectedVoucherStatus == null
      && current.paymentStatus === input.expectedPaymentStatus
      && current.voucherStatus === "전표초안"
      && !!current.voucherNo;
    if (canRecoverIncompleteDraft) {
      await syncExpenseVoucherRecords(supabase, current, current, "VOUCHER_CREATE");
      const { error: recoveryAuditError } = await supabase.schema("finance").from("expense_workflow_audit_logs").insert({
        action: "VOUCHER_CREATE_RECOVERED",
        actor_label: input.actorLabel,
        after_data: current,
        before_data: current,
        operation_id: inserted.id,
        resolution_id: input.resolutionId,
      });
      if (recoveryAuditError) throw new Error(`복구 감사로그 저장 실패: ${recoveryAuditError.message}`);
      await completeExpenseWorkflowOperation(supabase, inserted.id, current);
      revalidateExpenseDisbursementPaths();
      return current;
    }
    if (current.paymentStatus !== input.expectedPaymentStatus || current.voucherStatus !== input.expectedVoucherStatus) {
      throw new Error("다른 사용자가 먼저 지급 또는 전표 상태를 변경했습니다. 목록을 새로고침해주세요.");
    }
    if (input.command === "VOUCHER_CONFIRM") {
      const review = input.expectedVoucherReview;
      if (!isPendingExpenseVoucher(current) || (review && (review.updatedAt !== updatedAt
        || review.voucherNo !== current.voucherNo || review.amount !== current.totalPaymentAmount))) {
        throw new DisbursementWorkflowError("결의서 또는 전표가 변경됐습니다. 목록을 새로고침하고 다시 검토해 주세요.");
      }
      if (current.expenseKind === "BANK_POST_APPROVAL") {
        // The bank workflow owns the per-withdrawal entries, VAT split and audit log.
        // Rebuilding these via the manual voucher sync would overwrite those entries.
        const db = supabase.schema("finance");
        const preview = await db.rpc("expense_vat_preview", { p_org: actor.organization_id, p_id: current.id });
        if (preview.error || !preview.data?.status) throw new DisbursementWorkflowError("증빙 검증에 실패했습니다. 다시 검토해 주세요.");
        if (preview.data.status !== "확인완료") {
          throw new DisbursementWorkflowError(`${preview.data.status} · 부가세 검토·보완에서 확인해 주세요.`);
        }
        const { data, error } = await db.rpc("auto_finalize_bank_expense_vouchers", {
          p_org: actor.organization_id, p_resolution_id: current.id, p_actor: actor.user_id,
        });
        if (error) throw new DisbursementWorkflowError("통장 원본과 연결된 전표를 확인해 주세요.");
        revalidateExpenseDisbursementPaths();
        revalidatePath("/finance/vat-review");
        revalidatePath("/finance");
        if (data?.status !== "전표 생성 완료" || !data.linked_count || data.completed_count !== data.linked_count) {
          throw new DisbursementWorkflowError(data?.status === "INTEGRATED_ACCOUNTING"
            ? "통합 연결된 건은 전표관리에서 확인해 주세요."
            : "연결 전표 중 미확정 건이 있습니다. 출금 계정과목과 예금 계정 연결을 확인해 주세요.");
        }
        const saved = await getExpenseResolutionSnapshotFromSupabase(current.id, actor);
        if (saved.voucherStatus !== "전표확정") throw new DisbursementWorkflowError("전표 확정 결과를 다시 확인해 주세요.");
        await completeExpenseWorkflowOperation(supabase, inserted.id, saved);
        return saved;
      }
      await syncExpenseVoucherRecords(supabase, current, current, "VOUCHER_CREATE");
    }
    const governedCurrent = ["PAYMENT_COMPLETE", "ITEM_PAYMENT_COMPLETE"].includes(input.command) ? await validateDirectExpenseGovernance(current) : current;
    const transitioned = transitionExpenseDisbursement({
      ...input,
      resolution: governedCurrent,
      voucherNo: input.command === "VOUCHER_CREATE" ? await getNextVoucherNo() : undefined,
    });
    const saved = await updateExpenseDisbursementInSupabase(transitioned, {
      paymentStatus: input.expectedPaymentStatus,
      voucherStatus: input.expectedVoucherStatus,
    });
    if (input.command === "VOUCHER_CREATE" || input.command === "VOUCHER_CONFIRM" || input.command === "VOUCHER_CANCEL") await syncExpenseVoucherRecords(supabase, current, saved, input.command);
    const { error: auditError } = await supabase.schema("finance").from("expense_workflow_audit_logs").insert({
      action: input.command,
      actor_label: input.actorLabel,
      after_data: saved,
      before_data: current,
      operation_id: inserted.id,
      resolution_id: input.resolutionId,
    });
    if (auditError) throw new Error(`감사로그 저장 실패: ${auditError.message}`);
    await completeExpenseWorkflowOperation(supabase, inserted.id, saved);
    revalidateExpenseDisbursementPaths();
    return saved;
  } catch (error) {
    await supabase
      .schema("finance")
      .from("expense_workflow_operations")
      .update({ completed_at: new Date().toISOString(), error_message: error instanceof Error ? error.message : String(error), status: "FAILED" })
      .eq("id", inserted.id);
    throw error;
  }
}

export async function transitionExpenseDisbursementResultAction(input: DisbursementTransitionRequest): Promise<DisbursementTransitionResult> {
  try {
    return { data: await transitionExpenseDisbursementAction(input), ok: true };
  } catch (error) {
    console.error("[expense-disbursement] Server action failed", error);
    return { error: getSafeExpenseDisbursementError(error), ok: false };
  }
}

function getSafeExpenseDisbursementError(error: unknown) {
  if (error instanceof DisbursementWorkflowError) return error.message;
  const message = error instanceof Error ? error.message : "";
  const safePrefixes = [
    "다른 사용자가",
    "동일한 지급 처리가",
    "이전 지급 처리가",
    "통합 연결된 건의",
    "확정할 전표초안이",
    "취소할 지출전표가",
    "전표취소 사유를",
    "지급완료 문서만",
    "연결된 통장거래 없이",
  ];
  const safeMessage = safePrefixes.find((prefix) => message.startsWith(prefix));
  if (safeMessage) return message;
  if (message.startsWith("지출전표 헤더 저장 실패")) return "전표 원본 연결을 확인하지 못했어. 새로고침 후 다시 시도해줘.";
  return "전표 처리 중 서버 오류가 발생했어. 새로고침 후 다시 시도해줘.";
}

async function completeExpenseWorkflowOperation(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  operationId: string,
  resolution: ManagedExpenseResolution,
) {
  const { error } = await supabase
    .schema("finance")
    .from("expense_workflow_operations")
    .update({ completed_at: new Date().toISOString(), result_data: resolution, status: "COMPLETED" })
    .eq("id", operationId);
  if (error) throw new Error(`처리결과 저장 실패: ${error.message}`);
}

function revalidateExpenseDisbursementPaths() {
  revalidatePath("/finance/expense-resolutions");
  revalidatePath("/finance/payment-waiting");
  revalidatePath("/finance/payment-completed");
}

async function syncExpenseVoucherRecords(supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>, before: ManagedExpenseResolution, afterResolution: ManagedExpenseResolution, command: "VOUCHER_CREATE" | "VOUCHER_CONFIRM" | "VOUCHER_CANCEL") {
  const targets = getExpenseVoucherSyncTargets(afterResolution);
  if (!targets.length) throw new Error("동기화할 지출전표 번호가 없습니다.");
  const voucherNumbers = [...new Set(targets.map((target) => target.voucherNo))];
  if (command !== "VOUCHER_CREATE") {
    const approvalStatus = command === "VOUCHER_CONFIRM" ? "승인완료" : "취소";
    const { error } = await supabase.schema("finance").from("vouchers").update({ approval_status: approvalStatus, updated_at: new Date().toISOString() }).eq("expense_resolution_id", afterResolution.id).in("voucher_no", voucherNumbers);
    if (error) throw new Error(`지출전표 상태 동기화 실패: ${error.message}`);
    return;
  }
  const { data: resolutionRow, error: resolutionError } = await supabase.schema("finance").from("expense_resolutions").select("organization_id").eq("id", afterResolution.id).single();
  if (resolutionError) throw new Error(`전표 조직정보 조회 실패: ${resolutionError.message}`);
  for (const target of targets) {
    const { data: voucher, error: voucherError } = await supabase.schema("finance").from("vouchers").upsert({
      approval_status: "승인대기",
      bank_transaction_id: target.bankTransactionId,
      detail_transaction_id: null,
      expense_resolution_id: afterResolution.id,
      memo: `${afterResolution.resolutionNo} · ${target.description}`,
      organization_id: resolutionRow.organization_id,
      updated_at: new Date().toISOString(),
      voucher_date: afterResolution.accountingDate ?? afterResolution.actualExpenseDate ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }),
      voucher_no: target.voucherNo,
    }, { onConflict: "organization_id,voucher_no" }).select("id").single();
    if (voucherError) throw new Error(`지출전표 헤더 저장 실패: ${voucherError.message}`);
    const { error: removeLineError } = await supabase.schema("finance").from("voucher_lines").delete().eq("voucher_id", voucher.id);
    if (removeLineError) throw new Error(`기존 분개행 정리 실패: ${removeLineError.message}`);
    const { error: lineError } = await supabase.schema("finance").from("voucher_lines").insert([
      { account_subject_id: afterResolution.correctedAccountSubjectId ?? null, credit_amount: 0, debit_amount: target.amount, description: target.description, sort_order: 1, voucher_id: voucher.id },
      { account_subject_id: null, credit_amount: target.amount, debit_amount: 0, description: afterResolution.expenseKind === "BANK_POST_APPROVAL" ? "연결 통장 출금" : before.paymentAccountNo || "지급계정", sort_order: 2, voucher_id: voucher.id },
    ]);
    if (lineError) throw new Error(`지출전표 분개행 저장 실패: ${lineError.message}`);
  }
}

async function getNextVoucherNo() {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase가 설정되지 않았습니다.");
  const year = new Date().getFullYear();
  const prefix = `지출-${year}-`;
  const [voucherResult, resolutionResult] = await Promise.all([
    supabase.schema("finance").from("vouchers").select("voucher_no").like("voucher_no", `${prefix}%`).limit(2000),
    supabase.schema("finance").from("expense_resolutions").select("voucher_no").like("voucher_no", `${prefix}%`).limit(2000),
  ]);
  if (voucherResult.error || resolutionResult.error) throw new Error(`전표번호 생성 실패: ${voucherResult.error?.message ?? resolutionResult.error?.message}`);
  const last = [...(voucherResult.data ?? []), ...(resolutionResult.data ?? [])].reduce((max, row) => {
    const sequence = Number(row.voucher_no?.match(new RegExp(`^${prefix}(\\d{4})`))?.[1] ?? 0);
    return Math.max(max, sequence);
  }, 0);
  return `${prefix}${String(last + 1).padStart(4, "0")}`;
}
