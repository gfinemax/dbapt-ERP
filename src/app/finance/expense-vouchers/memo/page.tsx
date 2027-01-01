import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";

async function updateMemo(form: FormData) {
  "use server";
  const actor = await requireExpenseActor("MANAGE");
  const id = String(form.get("id"));
  const { error } = await expenseDb().schema("finance").rpc("correct_expense_voucher_memo", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: id, p_voucher: form.get("voucher"),
    p_updated: form.get("updated"), p_memo: form.get("memo"), p_reason: form.get("reason"),
  });
  if (!error) {
    revalidatePath("/finance");
    revalidatePath("/finance/expense-vouchers");
    revalidatePath("/finance/expense-vouchers/memo");
  }
  redirect("/finance/expense-vouchers/memo?id=" + encodeURIComponent(id) + "&status=" + (error ? "error" : "saved"));
}

export default async function MemoPage({ searchParams }: { searchParams: Promise<{ id: string; status?: string }> }) {
  const { id, status } = await searchParams;
  const actor = await requireExpenseActor("MANAGE");
  const db = expenseDb().schema("finance");
  const { data: resolution } = await db.from("expense_resolutions").select("id,resolution_no,subject")
    .eq("organization_id", actor.organization_id).eq("id",id).eq("voucher_status","전표확정").is("deleted_at",null).maybeSingle();
  if (!resolution) return <p role="alert">확정된 전표의 원본 결의서를 찾을 수 없습니다.</p>;
  const [vouchers, logs] = await Promise.all([
    db.from("vouchers").select("id,voucher_no,voucher_date,memo,updated_at").eq("organization_id",actor.organization_id)
      .eq("expense_resolution_id",resolution.id).eq("approval_status","승인완료").is("deleted_at",null).order("voucher_no"),
    db.from("expense_workflow_audit_logs").select("id,created_at,actor_label,before_data,after_data")
      .eq("resolution_id",resolution.id).eq("action","VOUCHER_MEMO_CORRECTED").order("created_at",{ascending:false}),
  ]);
  if (vouchers.error || logs.error) return <p role="alert">전표 및 정정 이력을 불러오지 못했습니다.</p>;
  return <main className="mx-auto max-w-3xl space-y-4 p-5 text-sm text-slate-900">
    <Link href="/finance/expense-vouchers" className="font-semibold text-blue-800">← 지출결의 전표 검증</Link>
    <h1 className="text-xl font-bold">{resolution.resolution_no} · 전표 적요 정정</h1>
    <p>{resolution.subject} · 금액과 분개는 유지되며 변경 이력이 기록됩니다.</p>
    {status==="error" && <p role="alert">반영되지 않았습니다. 기존 적요와 변경 여부, 마감·신고 및 통합 회계 상태를 확인하세요.</p>}
    {status==="saved" && <p role="status">적요 정정을 저장했습니다.</p>}
    {vouchers.data.map(v => <form action={updateMemo} key={v.updated_at + v.id} className="grid gap-3 rounded-xl border bg-white p-4">
      <strong>{v.voucher_no} · {v.voucher_date}</strong>
      <input type="hidden" name="id" value={id}/><input type="hidden" name="voucher" value={v.id}/><input type="hidden" name="updated" value={v.updated_at}/>
      <label>전표 적요<input required className="mt-1 w-full rounded border p-2" name="memo" maxLength={500} defaultValue={v.memo ?? ""}/></label>
      <label>정정 사유<input required className="mt-1 w-full rounded border p-2" name="reason" minLength={2} maxLength={500}/></label>
      <button className="justify-self-end rounded-lg bg-slate-900 px-4 py-2 font-bold text-white">정정 저장</button>
    </form>)}
    <h2 className="text-lg font-bold">정정 이력 {logs.data.length}건</h2>
    {logs.data.map(log => <article key={log.id} className="space-y-1 rounded-xl border bg-white p-4">
      <strong>{log.after_data.voucher} · {log.actor_label} · {new Date(log.created_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}</strong>
      <p>{log.before_data.memo || "기존 적요 없음"} → {log.after_data.memo}</p>
      <p>사유 · {log.after_data.reason}</p>
    </article>)}
  </main>;
}
