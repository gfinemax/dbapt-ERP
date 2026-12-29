import { ErpShell } from "@/components/erp-shell";
import { canManageAccounting } from "@/features/finance/reimbursement-domain";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { expenseDb } from "@/features/finance/expense-authorization";
import { vatDocument, type VatDocument } from "@/features/finance/vat-review-model";
import { VatReview } from "@/features/finance/vat-review";
import { reimbursementLogout } from "../reimbursements/actions";

export const dynamic = "force-dynamic";

async function loadQueue(org: string) {
  const db = expenseDb().schema("finance");
  const rows: VatDocument[] = [];
  for (let start = 0; ; start += 100) {
    const { data, error } = await db.from("expense_vat_queue").select("id,resolution_data,updated_at,locked")
      .eq("organization_id", org).order("id").range(start,start+99);
    if (error || !data) throw new Error("queue");
    for (const row of data) rows.push(vatDocument({ ...row.resolution_data, id: row.id },row.updated_at,row.locked));
    if (data.length < 100) break;
  }
  const [subject,closed] = await Promise.all([
    db.rpc("input_vat_subject",{ p_org: org }),
    db.from("vat_filed_months").select("month").eq("organization_id",org).order("month",{ascending:false}),
  ]);
  if (subject.error || closed.error) throw new Error("settings");
  return { rows: rows.sort((a,b) => b.date.localeCompare(a.date)), hasSubject: !!subject.data,
    filed: (closed.data ?? []).map(r => String(r.month).slice(0,7)) };
}

export default async function Page({searchParams}: {searchParams: Promise<{ q?: string }>}) {
  const query = await searchParams;
  const member = await reimbursementIdentity();
  const admin = member?.active && canManageAccounting(member.permissions);
  const queue = member && admin ? await loadQueue(member.organization_id).catch(() => null) : null;
  return <ErpShell userLabel={member?.display_name ?? "로그인 필요"} logoutAction={reimbursementLogout}
    activeLabel="회계·자금" activeWorkspaceLabel="전표·증빙" activeDetailLabel="부가세 검토·보완">
    <main className="mx-auto max-w-7xl">
      {!member ? <ReimbursementLogin title="부가세 검토·보완" description="회계 관리자 계정으로 로그인해 주세요." /> :
        queue ? <VatReview {...queue} initialQuery={query.q} /> : <p role="alert">{admin ? "부가세 검토 자료를 불러오지 못했습니다. 데이터베이스 적용 상태를 확인해 주세요." : "회계 관리자 권한이 필요합니다."}</p>}
    </main>
  </ErpShell>;
}
