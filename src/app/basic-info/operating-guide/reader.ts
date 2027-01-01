import { requireExpenseActor, expenseDb } from "@/features/finance/expense-authorization";
import { manualEntries } from "./model";

export async function readManual(requested?: string, budgetId?: string) {
  const actor = await requireExpenseActor("READ");
  const org = actor.organization_id;
  const db = expenseDb();
  const finance = db.schema("finance");
  const [budgets,accounts] = await Promise.all([db.schema("approval").from("budgets")
    .select("id,budget_code,budget_item,fiscal_year,calculation_basis,mapping_status,mapping_note")
    .eq("organization_id", org).not("budget_code", "is", null).order("fiscal_year", { ascending: false }),
    finance.from("account_subjects").select("id,code,name,subject_type,business_category,description,aliases")
      .eq("organization_id",org).eq("is_active",true).order("name"),
  ]);
  if (accounts.error) throw accounts.error;
  if (budgets.error) throw budgets.error;
  const years = [...new Set<number>(budgets.data.map(row => row.fiscal_year))];
  if (!years.length) years.push(new Date().getFullYear());
  const linked = budgetId && budgets.data.find(b => b.id === budgetId);
  const year = years.includes(Number(requested)) ? Number(requested) : (linked && linked.fiscal_year) || years[0];
  const rows = budgets.data.filter(b => b.fiscal_year === year);
  const ids = rows.map(b => b.id);
  if (!ids.length) return { actor, years, entries: manualEntries([],[],[],accounts.data,[]).map(row=>({...row,year})), year };
  const [details, links, revisions] = await Promise.all([
    finance.from("expense_detail_items").select("budget_id,name,status,policy_note,aliases").in("budget_id", ids).eq("is_active",true).order("sort_order"),
    finance.from("account_subject_budget_links").select("budget_id,account_subject_id").eq("organization_id",org)
      .in("budget_id",ids).eq("status","ACTIVE"),
    finance.from("operating_guide_revisions").select("budget_id,revision,author_name,created_at,reason,purpose,examples,caution,proof,sample")
      .eq("organization_id", org).in("budget_id",ids).order("revision", { ascending: false }),
  ]);
  if (links.error || details.error || revisions.error) throw new Error("매뉴얼 기준 조회 실패");
  return { actor, years, year, entries: manualEntries(rows, details.data, links.data, accounts.data ?? [], revisions.data) };
}
