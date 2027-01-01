import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";

async function saveRoute(form: FormData) {
  "use server";
  const actor = await requireExpenseActor("ADMIN");
  const revision = Number(form.get("revision"));
  const { error } = await expenseDb().schema("finance").rpc("set_expense_route", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_revision: revision,
    p_primary: form.get("primary_writer"), p_alternate: form.get("alternate_writer"),
    p_chair: form.get("chair"), p_substitute: form.has("allow_bank_substitute"),
  });
  if (!error) {
    revalidatePath("/basic-info/approval");
    revalidatePath("/finance/expense-resolutions");
  }
  redirect("/basic-info/approval?route=" + (error ? "error" : "saved") + "#expense-route");
}

export async function ExpenseRouteSettings({ org, status }: { org: string; status?: string }) {
  const db = expenseDb().schema("finance");
  const [settings, choices] = await Promise.all([
    db.from("expense_route_settings").select("revision,primary_writer,alternate_writer,chair,allow_bank_substitute")
      .eq("organization_id", org).order("revision", { ascending: false }).limit(1).maybeSingle(),
    db.from("reimbursement_members").select("user_id,display_name,permissions").eq("organization_id", org)
      .eq("active", true).order("display_name"),
  ]);
  if (settings.error || choices.error) return <p role="alert">지출결의 결재 설정을 불러오지 못했습니다.</p>;
  const current = settings.data;
  return <form id="expense-route" className="space-y-4 rounded-2xl border bg-white p-5" action={saveRoute}>
    <h2 className="text-lg font-bold">지출결의 결재 설정</h2>
    <p className="text-sm text-slate-600">작성자 두 명이 서로의 문서를 검토하고 조합장이 최종결재합니다. 변경한 설정은 새 상신부터 적용되며 결재 진행 중인 문서는 기존 결재선을 유지합니다.</p>
    <input type="hidden" name="revision" value={current?.revision ?? 0} />
    <div className="grid gap-3 sm:grid-cols-3">
      {([["primary_writer","기본 작성자"],["alternate_writer","대체 작성자"],["chair","최종결재자"]] as const).map(([key,label]) =>
        <label key={key} className="text-sm font-semibold">{label}
          <select required className="mt-1 w-full rounded-lg border bg-white p-2" name={key} defaultValue={current?.[key] ?? ""}>
            <option value="">계정 선택</option>
            {choices.data.filter(m => m.permissions.some((p: string) => p === "ADMIN" || p === "ACCOUNTING" || key === "chair" && p === "APPROVE"))
              .map(m => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
          </select>
        </label>)}
    </div>
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      <p className="font-semibold">최종결재와 지급이 모두 완료되면 전표를 자동 검증합니다.</p>
      <label className="mt-3 flex items-center gap-2"><input type="checkbox" name="allow_bank_substitute" defaultChecked={current?.allow_bank_substitute ?? false}/>
        부가세 0원인 사후결의에서 통장 대체증빙 허용</label>
      <p className="mt-1 text-xs text-slate-600">기본값은 해제입니다. 조합의 증빙 기준을 확인한 뒤 사용하세요. 사유, 원본 출금액, 계정 및 마감 검사는 유지됩니다. 기존 전표는 별도 검토해야 합니다.</p>
    </div>
    {status === "saved" && <p role="status">결재 설정을 저장했습니다.</p>}
    {status === "error" && <p role="alert">저장하지 못했습니다. 권한이 있는 서로 다른 세 계정을 선택하고 최신 설정을 확인하세요.</p>}
    <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">지출결의 설정 저장</button>
  </form>;
}
