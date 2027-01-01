import { seoulToday } from "@/features/approval/approval-effective-policy";
import { budgetProfilePeriodKey } from "./budget-profile-lookup";
import { evaluateDirectExpensePolicy } from "./direct-expense-policy";
import { buildExpenseApprovalRoute, resolveBankPostApprovalRoute } from "./expense-approval-routing";
import { getFormAmounts } from "./expense-resolution-calculations";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { BudgetProfile, ManagedExpenseResolution, ResolutionFormState } from "./expense-resolution-types";
import { withdrawalDetailAccount } from "./expense-withdrawal-draft";
import type { OperatingExpenseDetail } from "./operating-budget-classification";

import { expenseProject, projectYear, standardProject } from "./expense-project";
export const purposes = [
  ["직원 식대", "WELFARE-MEAL", "사무국 직원 식대 지출", "사무국 직원 식대로 지출함."],
  ["사무용품", "GENERAL-SUPPLIES", "사무용품 구입", "사무국 업무에 필요한 사무용품을 구입함."],
  ["소모품", "GENERAL-CONSUMABLE", "사무국 소모품 구입", "사무국 운영에 필요한 소모품을 구입함."],
  ["교통비", "PUBLIC-TRAVEL", "업무 교통비 지출", "업무 수행을 위한 교통비로 지출함."],
  ["통신비", "PUBLIC-COMM", "사무실 통신비 지급", "사무국 업무용 통신 요금을 지급함."],
  ["사무실 임대료", "GENERAL-RENT", "사무실 임대료 지급", "조합 사무실 임대료를 지급함."],
  ["공공요금", "PUBLIC-UTILITY", "사무실 공공요금 지급", "사무실 운영에 필요한 공공요금을 지급함."],
  ["이사회 식대", "MEETING-BOARD", "이사회 식대 지출", "이사회 개최에 따른 식대로 지출함.", "이사회"],
  ["업무추진비", "BUSINESS-PROMOTION", "업무추진비 지출", ""],
  ["총회 인쇄비", "GENERAL-PRINT", "총회 자료 인쇄", "총회 진행에 필요한 자료를 인쇄함.", ""],
  ["직원 급여", "LABOR-STAFF-SALARY", "직원 급여 지급", "사무국 직원 급여를 지급함."],
  ["4대보험", "LABOR-STATUTORY", "4대보험료 지급", "사무국 직원의 4대보험료를 지급함."],
  ["세무기장료", "PUBLIC-FEE", "세무기장료 지급", "조합 세무기장 수수료를 지급함.", "세무·회계 정비"],
] as const;
export type Purpose = typeof purposes[number];

export function classifyExpense(form: ResolutionFormState, detail?: OperatingExpenseDetail, previousAccount?: string): ResolutionFormState {
  const budgetItem = detail?.budgetItem ?? "";
  return {
    ...form, budgetItem, budgetRecommendation: null,
    expenseDetailId: detail?.id ?? "", operationExpenseDetail: detail?.name ?? "",
    accountAllocations: form.accountAllocations.map(item => ({
      ...item, budgetItem, accountTitle: detail ? detail.accountTitle || previousAccount || withdrawalDetailAccount(detail) : "",
    })),
  };
}

// The 2026 chart uses a separate detail per allocation (see operating_transition_2026).
const operatingLines: Record<string, number> = {
  "LABOR-STAFF-SALARY": 3, "LABOR-STATUTORY": 6, "WELFARE-MEAL": 7,
  "BUSINESS-PROMOTION": 8, "MEETING-BOARD": 9, "GENERAL-RENT": 11, "GENERAL-PRINT": 13,
  "GENERAL-SUPPLIES": 14, "GENERAL-CONSUMABLE": 14, "PUBLIC-COMM": 17,
  "PUBLIC-TRAVEL": 19, "PUBLIC-UTILITY": 20, "PUBLIC-FEE": 21,
};

export function purposeDetail(code: string, details: OperatingExpenseDetail[]) {
  const confirmed = details.filter(d => d.status === "CONFIRMED");
  const mapped = confirmed.filter(d => d.code === "OP26-" + operatingLines[code]);
  if (mapped.length === 1) return mapped[0];
  if (mapped.length > 1) {
    const leaf = code === "GENERAL-SUPPLIES" ? "사무용품비" : code === "GENERAL-CONSUMABLE" ? "소모품비" : "";
    const exact = mapped.filter(d => d.budgetItem.split(">").at(-1)?.trim() === leaf);
    return exact.length === 1 ? exact[0] : undefined;
  }
  const matches = confirmed.filter(d => d.code === code);
  return matches.length === 1 ? matches[0] : undefined;
}

export function applyPurpose(form: ResolutionFormState, purpose: Purpose, details: OperatingExpenseDetail[]) {
  const [, code, title, reason, project] = purpose;
  const detail = purposeDetail(code, details);
  const month = Number((form.actualExpenseDate || form.plannedPaymentDate).slice(5, 7));
  const subject = (month && ["GENERAL-RENT", "LABOR-STAFF-SALARY", "LABOR-STATUTORY"].includes(code) ? month + "월 " : "") + title;
  return {
    ...classifyExpense(form, detail), subject, reason,
    projectName: project !== undefined ? standardProject(project, projectYear(form)) || project
      : purposes.some(p => p[4] && form.projectName.endsWith(p[4]) && p[2] === form.subject) ? "" : form.projectName,
    singleItems: form.singleItems.map(item => !item.itemName || purposes.some(p => p[2] === item.itemName) ? { ...item, itemName: title } : item),
  };
}

export function previousClassifications(vendor: string, options: ExpenseResolutionFormOptions) {
  const normalize = (s: string) => s.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
  const key = normalize(vendor);
  const seen = new Set<string>();
  return (options.recentWithdrawalClassifications ?? []).flatMap(row => {
    if (!key || normalize(row.vendor) !== key) return [];
    const detail = options.expenseDetails.find(d => d.id === row.detailId && d.status === "CONFIRMED");
    const id = [row.detailId, row.accountTitle, row.projectName].join("|");
    if (!detail || seen.has(id)) return [];
    seen.add(id);
    return [{ ...row, id, detail }];
  }).slice(0, 4);
}

// Derive defaults from the current inputs. They must disappear when eligibility changes.
export function withOperatingDefaults(form: ResolutionFormState, options: ExpenseResolutionFormOptions,
  profiles: Record<string, BudgetProfile>, editing?: ManagedExpenseResolution) {
  if (form.resolutionType !== "SINGLE" || form.expenseType !== "운영비" || form.accountAllocations.length !== 1 ||
      form.expenseTiming === "SETTLEMENT" || form.approvalRecordKind === "HISTORICAL" ||
      form.creationSource !== "DIRECT" || form.approvalDocumentId || form.budgetOverReason.trim() ||
      form.approvalSkipReason.includes("사업비") || !form.budgetItem) return form;
  const profile = profiles[budgetProfilePeriodKey(form.budgetItem, form.budgetPeriod)] ?? profiles[form.budgetItem];
  const detail = options.expenseDetails.find(d => d.id === form.expenseDetailId);
  if (!profile?.budgetId || profile.budgetPeriod !== form.budgetPeriod || profile.mappingStatus === "POLICY_REVIEW" ||
      !(profile.monthlyBudgetAmount > 0 || profile.currentAnnualBudgetAmount > 0) ||
      (detail && (detail.status !== "CONFIRMED" || detail.budgetItem !== form.budgetItem ||
        (detail.budgetId && detail.budgetId !== profile.budgetId))) ||
      (!detail && (form.expenseDetailId || !options.expenseDetails.some(d => d.status === "CONFIRMED" &&
        d.budgetItem === form.budgetItem && (!d.budgetId || d.budgetId === profile.budgetId))))) return form;
  const { formTotalAmount: amount, formBudgetSnapshot: snapshot } = getFormAmounts(form, profiles, editing);
  const remaining = snapshot.annualRemainingAmount ?? snapshot.remainingBudgetAmount;
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(remaining) || remaining < 0) return form;
  const route = form.expenseKind === "BANK_POST_APPROVAL"
    ? resolveBankPostApprovalRoute(form.approvalRoute, form.author) : form.approvalRoute;
  const { approvalLine, error } = buildExpenseApprovalRoute(route, seoulToday());
  const policy = evaluateDirectExpensePolicy({ ...form, amount, approvalLine, source: form.creationSource }, options.directExpenseSettings);
  if (error || policy.decision !== "ALLOWED") return form;
  const special = /총회|이사회|대의원회|실태조사|사업부지|조합원 환불/.test([form.subject, form.reason, form.memo, form.operationExpenseDetail].join(" "));
  const office = standardProject("일반운영", projectYear(form));
  const projectName = form.projectName || (special ? "" : expenseProject(form));
  const basis = form.quickPaymentMethod === "AUTO_DEBIT" ? "정기·반복 지출" : "승인 예산 내 일상 지출";
  const approvalSkipReason = form.approvalSkipReason || (!special && projectName === office ? basis : "");
  return projectName === form.projectName && approvalSkipReason === form.approvalSkipReason
    ? form : { ...form, projectName, approvalSkipReason };
}
