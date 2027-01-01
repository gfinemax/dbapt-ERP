import { ErpShell } from "@/components/erp-shell";
import { requireExpenseActor, expenseDb } from "@/features/finance/expense-authorization";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { manualEntries } from "./model";
import { Manual } from "./manual";

export const dynamic = "force-dynamic";
const title = "운영비 사용 매뉴얼";

async function readManual(requested?: string) {
  const actor = await requireExpenseActor("READ");
  const org = actor.organization_id;
  const db = expenseDb();
  const finance = db.schema("finance");
  const budgets = await db.schema("approval").from("budgets")
    .select("id,budget_item,fiscal_year,calculation_basis,mapping_status")
    .eq("organization_id", org).not("budget_code", "is", null).order("fiscal_year", { ascending: false });
  if (budgets.error) throw budgets.error;
  const years = [...new Set<number>(budgets.data.map(row => row.fiscal_year))];
  const year = years.includes(Number(requested)) ? Number(requested) : years[0];
  const rows = budgets.data.filter(b => b.fiscal_year === year);
  const ids = rows.map(b => b.id);
  if (!ids.length) return { actor, years, entries: [], year };
  const [details, links, revisions] = await Promise.all([
    finance.from("expense_detail_items").select("budget_id,name").in("budget_id", ids).eq("is_active",true).order("sort_order"),
    finance.from("account_subject_budget_links").select("budget_id,account_subject_id").eq("organization_id",org)
      .in("budget_id",ids).eq("status","ACTIVE"),
    finance.from("operating_guide_revisions").select("budget_id,revision,author_name,created_at,reason,purpose,examples,caution,proof,sample")
      .eq("organization_id", org).in("budget_id",ids).order("revision", { ascending: false }),
  ]);
  if (links.error || details.error || revisions.error) throw new Error("매뉴얼 기준 조회 실패");
  const accountIds = [...new Set(links.data.map(l => l.account_subject_id))];
  const accounts = accountIds.length ? await finance.from("account_subjects").select("id,name")
    .eq("organization_id",org).in("id",accountIds).eq("is_active",true).order("name") : { data: [], error: null };
  if (accounts.error) throw accounts.error;
  return { actor, years, year, entries: manualEntries(rows, details.data, links.data, accounts.data ?? [], revisions.data) };
}

export default async function GuidePage({ searchParams }: { searchParams: Promise<{ year?: string; item?: string }> }) {
  const { year: requested, item } = await searchParams;
  let data;
  try { data = await readManual(requested); }
  catch (error) { return <FinanceAccessPanel title={title} workspace="기준정보" error={error}/>; }
  const { actor, years, year, entries } = data;
  return <ErpShell activeDetailLabel={title} activeLabel="회계·자금" activeWorkspaceLabel="기준정보" userLabel={actor.display_name}>
    {entries.length ? <Manual key={year + ":" + item} entries={entries} years={years} year={year} requested={requested}
      initialItem={item} canEdit={actor.permissions.includes("ADMIN")}/> :
      <p className="rounded-xl bg-white p-6">등록된 운영비 예산이 없습니다. 기준정보에서 예산을 먼저 확인하세요.</p>}
  </ErpShell>;
}
