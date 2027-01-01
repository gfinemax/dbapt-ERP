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

async function saveAutomation(form: FormData) {
  "use server";
  const actor = await requireExpenseActor("ADMIN");
  const limit = String(form.get("batch_limit") ?? "").trim();
  const revision = Number(form.get("revision"));
  const db = expenseDb().schema("finance");
  const latest = await db.from("expense_review_settings").select("revision").eq("organization_id", actor.organization_id)
    .order("revision", { ascending: false }).limit(1).maybeSingle();
  if (latest.error || revision !== (latest.data?.revision ?? 0) || limit && !/^[1-9]\d{0,14}$/.test(limit)) {
    redirect("/basic-info/approval?route=rules-error#automation");
  }
  const { error } = await db.from("expense_review_settings").insert({
    revision: revision + 1, organization_id: actor.organization_id, changed_by: actor.user_id,
    batch_limit: limit ? Number(limit) : null, group_recurring: form.has("group_recurring"),
    fill_reasons: form.has("fill_reasons"), suggest_vendor: form.has("suggest_vendor"),
  });
  if (!error) {
    revalidatePath("/basic-info/approval");
    revalidatePath("/approval/inbox");
  }
  redirect("/basic-info/approval?route=" + (error ? "rules-error" : "rules-saved") + "#automation");
}

export async function ExpenseRouteSettings({ org, status }: { org: string; status?: string }) {
  const db = expenseDb().schema("finance");
  const [settings, choices, rules] = await Promise.all([
    db.from("expense_route_settings").select("revision,primary_writer,alternate_writer,chair,allow_bank_substitute")
      .eq("organization_id", org).order("revision", { ascending: false }).limit(1).maybeSingle(),
    db.from("reimbursement_members").select("user_id,display_name,permissions").eq("organization_id", org)
      .eq("active", true).order("display_name"),
    db.from("expense_review_settings").select("revision,batch_limit,group_recurring,fill_reasons,suggest_vendor,changed_at").eq("organization_id", org)
      .order("revision", { ascending: false }).limit(5),
  ]);
  if (settings.error || choices.error) return <p role="alert">지출결의 결재 설정을 불러오지 못했습니다.</p>;
  const current = settings.data;
  const rule = rules.data?.[0];
  return <><form id="expense-route" className="space-y-4 rounded-2xl border bg-white p-5" action={saveRoute}>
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
  </form>
  {rules.error?.code === "PGRST205" || rules.error?.code === "42P01" ? null : rules.error ? <p role="alert">자동화 설정을 불러오지 못했습니다.</p> :
  <form id="automation" className="space-y-3 rounded-2xl border bg-white p-5 text-sm" action={saveAutomation}>
    <h2 className="text-lg font-bold">지출결의 자동화</h2>
    <input type="hidden" name="revision" value={rule?.revision ?? 0} />
    {([["group_recurring","같은 거래월·계정별로 묶어 상신 검토"],["fill_reasons","비어 있는 사후결의·미첨부 사유 제안"],["suggest_vendor","거래처별 계정과 예산 추천"]] as const).map(([name,label]) =>
      <label className="flex gap-2" key={name}><input type="checkbox" name={name} defaultChecked={rule?.[name] ?? true}/>{label}</label>)}
    <label className="block">일괄 결재 건당 한도
      <input type="number" min="1" step="1" name="batch_limit" defaultValue={rule?.batch_limit ?? ""} className="mx-2 rounded-md border p-2" placeholder="추가 한도 없음"/>원
    </label>
    <p className="text-slate-600">원본·예산·증빙 검증을 통과한 정상 거래만 일괄 결재할 수 있습니다. 한도 초과 시 개별 검토합니다.</p>
    {status === "rules-saved" && <p role="status">자동화 설정을 저장했습니다.</p>}
    {status === "rules-error" && <p role="alert">최근 저장된 설정과 금액을 확인하세요.</p>}
    <button type="submit" className="rounded-lg bg-[#23466e] px-4 py-2 font-semibold text-white">자동화 설정 저장</button>
    {!!rules.data?.length && <details><summary>최근 변경 이력</summary>{rules.data.map(item => <p key={item.revision}>
      {new Date(item.changed_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · 한도 {item.batch_limit ?? "없음"} · 묶음 {item.group_recurring ? "사용" : "해제"} · 사유 {item.fill_reasons ? "사용" : "해제"} · 거래처 {item.suggest_vendor ? "사용" : "해제"}
    </p>)}</details>}
  </form>}</>;
}
