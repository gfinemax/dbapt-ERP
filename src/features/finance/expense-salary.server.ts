import { expenseDb } from "./expense-authorization";
import { salaryDetail, salaryName, type SalaryRecipient } from "./expense-salary";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { listOperatingExpenseDetails } from "./operating-budget-repository";
import type { ReimbursementMember } from "./reimbursement-domain";

// Never include compensation, bank details or payroll identifiers in form options.
export async function listSalaryRecipients(actor: ReimbursementMember): Promise<SalaryRecipient[]> {
  if (!actor.active || !actor.permissions.includes("ADMIN")) return [];
  const db = expenseDb().schema("finance");
  const [people, rates] = await Promise.all([
    db.from("payroll_people").select("id,name,title").eq("organization_id", actor.organization_id).eq("active", true),
    db.from("payroll_rates").select("person,effective,code").eq("organization_id", actor.organization_id),
  ]);
  if (people.error || rates.error) throw new Error("급여 지급 대상자를 확인할 수 없습니다.");
  return people.data.map(p => ({ name: p.name, title: p.title,
    rates: rates.data.filter(r => r.person === p.id).map(({ effective, code }) => ({ effective, code })) }));
}

export async function verifySalaryDraft(actor: ReimbursementMember, doc: ManagedExpenseResolution) {
  const rows = doc.accountAllocations ?? [];
  const row = rows[0];
  if (!rows.some(r => r.salaryRecipientName || r.accountTitle === "급여") && doc.representativeAccountTitle !== "급여") return doc;
  const error = new Error("급여 지급 대상자와 귀속월을 확인해 주세요. 한 건에 한 명만 지정할 수 있습니다.");
  if (!row || rows.length !== 1 || row.accountTitle !== "급여" || doc.representativeAccountTitle !== "급여"
    || doc.resolutionType !== "SINGLE") throw error;
  if (!row.salaryRecipientName) {
    if (doc.budgetId || doc.expenseDetailId || doc.approvalStatus !== "작성중") throw error;
    return { ...doc, correctedAccountSubjectId: undefined };
  }
  const period = doc.budgetMonth?.slice(0, 7);
  if (!period || !doc.budgetId || !doc.expenseDetailId || doc.approvalDocumentId || doc.approvalPolicy?.kind === "HISTORICAL") throw error;
  const org = actor.organization_id;
  const db = expenseDb().schema("finance");
  const [salaryRecipients, expenseDetails, subject, budget] = await Promise.all([
    listSalaryRecipients(actor), listOperatingExpenseDetails(org, Number(period.slice(0, 4))),
    db.from("account_subjects").select("id").eq("organization_id", org).eq("name", "급여")
      .eq("subject_type", "지출").eq("normal_balance", "차변").eq("is_active", true).eq("is_primary", true).single(),
    expenseDb().schema("approval").from("budgets").select("budget_code").eq("organization_id", org)
      .eq("id", doc.budgetId).eq("mapping_status", "CONFIRMED").eq("fiscal_year", Number(period.slice(0, 4))).single(),
  ]);
  if (!subject.data || !budget.data) throw error;
  const named = salaryName(doc.subject, salaryRecipients);
  if (named && named !== row.salaryRecipientName) throw new Error("건명과 급여 지급 대상자가 다릅니다. 이름을 확인해 주세요.");
  const link = await db.from("account_subject_budget_links").select("budget_id").eq("organization_id", org)
    .eq("account_subject_id", subject.data.id).eq("status", "ACTIVE").eq("budget_id", doc.budgetId).single();
  if (!link.data) throw error;
  const detail = salaryDetail({ salaryRecipients, expenseDetails: expenseDetails.map(d => ({ ...d, fiscalYear: Number(period.slice(0, 4)) })),
    accountBudgetLinks: [{ accountTitle: "급여", budgetId: link.data.budget_id }] }, row.salaryRecipientName, period);
  if (!detail || detail.code !== budget.data.budget_code + "-SALARY" || detail.id !== doc.expenseDetailId
    || detail.budgetItem !== doc.budgetItem || detail.budgetItem !== row.budgetItem) throw error;
  return { ...doc, operationExpenseDetail: detail.name, correctedAccountSubjectId: subject.data.id as string };
}
