import { createWithdrawalDraftAction, saveExpenseResolutionAction } from "@/app/finance/expense-resolutions/actions";
import { requireExpenseRecord } from "@/features/finance/expense-authorization";
import { readPendingWithdrawals } from "@/features/finance/expense-pending-withdrawals";
import { loadExpenseResolutionFormOptions } from "@/features/finance/expense-resolution-form-options.server";
import { createBankTransactionDraftFormState, createEditFormState } from "@/features/finance/expense-resolution-form";
import { prepareResolutionForSave } from "@/features/finance/expense-resolution-save";
import { listOperatingExpenseDetails } from "@/features/finance/operating-budget-repository";
import { listExpenseBudgetProfiles } from "@/features/finance/budget-profile-repository";
import { budgetProfilePeriodKey, resolveBudgetProfileById } from "@/features/finance/budget-profile-lookup";
import { draftCheck, kinds, type Result, type Snapshot, type Source } from "./hr-payroll-data";
import { type payrollContext, readPayroll } from "./payroll-repository";

// Keep the existing author, approval line, budget validator and voucher pipeline.
export async function savePayrollDraft(context: Awaited<ReturnType<typeof payrollContext>>, year: number,
  data: Snapshot, bank: Source): Promise<Result> {
  const fail = (message: string) => ({ ok: false, message });
  const { actor } = context;
  const doc = bank.documents[0];
  const entry = data.entries.find(e => e.id === bank.links[0]?.entry);
  const person = data.people.find(p => p.id === entry?.person);
  if (!entry || !person || draftCheck(data,bank) || entry.period.slice(0,4)!==String(year)) return fail("출금과 급여대장을 다시 확인해 주세요.");
  const budget = data.budgets.find(b => b.code === entry.budget_code);
  const insurance = bank.settlement?.kind === "insurance";
  const period = insurance ? bank.date.slice(0,7) : entry.period.slice(0,7);
  const [options, details, profiles, current, pending] = await Promise.all([
    loadExpenseResolutionFormOptions(undefined, "bulk", actor),
    listOperatingExpenseDetails(actor.organization_id, year),
    listExpenseBudgetProfiles(actor.organization_id, [period]),
    doc ? requireExpenseRecord(doc.id,true,actor) : undefined,
    doc ? undefined : readPendingWithdrawals(actor.organization_id,true,bank.id),
  ]);
  const profile = resolveBudgetProfileById(budget?.id,period,profiles);
  const matches = details.filter(d => d.budgetId === budget?.id && d.status === "CONFIRMED");
  const accounts = [...new Set(options.accountBudgetLinks?.filter(a => a.budgetId === budget?.id
    && (entry.kind !== "salary" || a.accountTitle === "급여")
    && (!insurance || a.accountTitle === "보험료")).map(a => a.accountTitle))];
  if (matches.length !== 1 || accounts.length !== 1 || !profile || profile.mappingStatus === "POLICY_REVIEW")
    return fail("공식 계정과 인건비 예산의 연결 기준을 확인해 주세요.");
  const [detail] = matches, [accountTitle] = accounts;
  if (bank.account && bank.account !== accountTitle) return fail("통장 확정 계정이 다릅니다. 원본에서 계정을 확인해 주세요.");
  const existing = current?.resolution;
  if (existing && (current?.updatedAt !== doc.updated || current.binding?.author_user_id !== actor.user_id ||
    existing.approvalStatus !== "작성중" || existing.paymentStatus !== "지급전" || existing.voucherNo || existing.approvalDocumentId ||
    existing.expenseKind !== "BANK_POST_APPROVAL" || existing.resolutionType !== "SINGLE" || existing.bankTransactionId !== bank.id ||
    existing.bankTransactions?.length || existing.budgetId || existing.expenseDetailId || existing.totalPaymentAmount !== bank.amount ||
    existing.actualExpenseDate !== bank.date || existing.accountAllocations?.length !== 1 ||
    existing.approvalLine.some(step => step.processedAt || step.status === "승인완료" || step.status === "반려") ||
    (existing.projectName && !["사무국 운영관리",year + "년 일반운영","일반운영"].includes(existing.projectName))))
    return fail("작성자, 결의 상태, 기존 프로젝트 또는 귀속이 달라 개별 검토가 필요합니다.");
  const source = pending?.rows.find(s => s.id === bank.id);
  if (!existing && (!source || source.withdrawalAmount !== bank.amount || source.sourceTransactionDate !== bank.date))
    return fail("미결의 출금에서 거래를 확인할 수 없습니다.");
  const form = existing ? createEditFormState(existing)
    : createBankTransactionDraftFormState(source!, "지결-" + year + "-0000", actor.display_name);
  if (existing && !["", "운영비", "급여", "미지정", accountTitle].includes(form.accountAllocations[0]?.accountTitle ?? ""))
    return fail("기존 계정이 다릅니다. 결의서에서 직접 확인해 주세요.");
  form.subject = insurance ? entry.period.slice(0,7)+" 4대보험료 납부" : period + " " + person.name + " " + person.title + " " + kinds[entry.kind] +
    (entry.kind === "bonus" ? " " + entry.installment + "회" : "");
  form.projectName = year + "년 일반운영";
  form.budgetPeriod = period;
  form.budgetItem = detail.budgetItem;
  form.expenseDetailId = detail.id;
  form.operationExpenseDetail = detail.name;
  form.accountAllocations = form.accountAllocations.map(a => ({...a, accountTitle, budgetItem: detail.budgetItem,
    salaryRecipientName: entry.kind === "salary" ? person.name : undefined }));
  form.postApprovalReason ||= "급여대장과 조합 계좌의 실제 출금 내역을 대조하여 사후결의";
  form.approvalSkipReason ||= "정기·반복 지출";
  form.memo = [form.memo, form.subject + " · 급여대장 및 통장거래 대조 완료"].filter(Boolean).join("\n");
  if (bank.settlement) {
    if (existing?.vat) return fail("기존 부가세 내역을 먼저 확인해 주세요.");
    form.singleItems=form.singleItems.map(item=>({...item,vatMode:"EXEMPT",taxCategory:"NO_VAT",vatAmount:0}));
    const split=bank.settlement;
    const amount=(value:number)=>value.toLocaleString("ko-KR")+"원";
    const note=insurance
      ? "조합 부담 보험료 "+amount(split.expense)+" · 본인 부담 예수금 정산 "+amount(split.personal)
      : "세전 급여 "+amount(split.expense)+" · 예수금 "+amount(split.expense-split.cash)+" · 실지급 "+amount(split.cash);
    form.reason=form.subject+" · "+note;
    form.memo+="\n"+note;
  }
  let problem = "";
  const resolution = prepareResolutionForSave({
    viewer: actor, formEditingResolution: existing, resolutions: [], formBankTransactionCandidates: source ? [source] : [],
    initialBudgetProfiles: { [budgetProfilePeriodKey(detail.budgetItem,period)]: profile },
    setSaveError: message => { problem = message; },
  }, "draft", form, options, source);
  if (!resolution || resolution.totalPaymentAmount !== bank.amount || resolution.budgetId !== budget?.id)
    return fail(problem || "예산과 실제 지급액을 확인해 주세요.");
  const latest = await readPayroll(context, year);
  const live = latest.bank.find(s => s.id === bank.id);
  if (latest.revision !== data.revision || !live || live.stamp !== bank.stamp || live.documents[0]?.updated !== doc?.updated || draftCheck(latest,live))
    return fail("출금이나 결의서가 변경되었습니다. 새로고침 후 다시 시도해 주세요.");
  const saved = existing ? { ok: true as const, draft: await saveExpenseResolutionAction(resolution) }
    : await createWithdrawalDraftAction(resolution);
  return saved.ok ? { ok:true, message: saved.draft.resolutionNo + " 초안을 저장했습니다. 내용을 확인한 뒤 상신해 주세요.", resolutionId:saved.draft.id }
    : fail(saved.error);
}
