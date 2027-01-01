import { ErpShell } from "@/components/erp-shell";
import { readManual } from "./reader";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { RefreshGuide } from "./refresh";
import { Manual } from "./manual";

export const dynamic = "force-dynamic";
const title = "운영비 사용 매뉴얼";

export default async function GuidePage({ searchParams }: { searchParams: Promise<{ year?: string; item?: string; id?:string; code?:string; q?: string }> }) {
  const { year: requested, item, id, code, q } = await searchParams;
  let data;
  try { data = await readManual(requested, id); }
  catch (error) { return <FinanceAccessPanel title={title} section="도움말" workspace="도움말" error={error}/>; }
  const { actor, years, year, entries } = data;
  return <ErpShell activeDetailLabel={title} activeLabel="도움말" helpAccess={{operating:true,admin:actor.permissions.includes("ADMIN")}} userLabel={actor.display_name}>
    <RefreshGuide/>
    {entries.length ? <Manual key={[year,id,code,item,q].join(":")} entries={entries} years={years} year={year} requested={requested}
      initialId={id} initialCode={code} initialQuery={q} initialItem={item} canEdit={actor.permissions.includes("ADMIN")}/> :
      <p className="rounded-xl bg-white p-6">등록된 운영비 예산이 없습니다. 기준정보에서 예산을 먼저 확인하세요.</p>}
  </ErpShell>;
}
