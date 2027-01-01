import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ErpShell } from "@/components/erp-shell";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { expenseResolutionHref } from "@/features/finance/expense-entry";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { formatExpenseResolutionAmount as money } from "@/features/finance/expense-resolution-data";
import { reimbursementLogout } from "../reimbursements/actions";

export const dynamic = "force-dynamic";
const path = "/finance/expense-followup";
type ReviewEvent = { revision: number; stage: string; at: string; name: string; note: string; target?: number; amount: number; voucher?: string };
type Document = { id: string; number: string; author: string; subject: string; status: string; amount: number; day: string;
  issue?: string; assigned: boolean; voucher?: string; writer: string; reviewer: string; returned: number; events?: ReviewEvent[] };
type Report = { docs: Document[];
  budgets: { name: string; year: number; allocation: number; paid: number; used: number; committed: number }[];
  unlinked: { id: string; kind: string; title: string; amount: number; budget_id?: string; month: string }[];
  deposits: { id: string; number: string; day: string; amount: number; title: string }[];
};

async function advance(form: FormData) {
  "use server";
  const actor = await requireExpenseActor();
  const { error } = await expenseDb().schema("finance").rpc("advance_expense_review", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: form.get("id"), p_revision: Number(form.get("revision")),
    p_action: form.get("step"), p_note: String(form.get("note") ?? "").trim(),
    p_target: form.get("step") === "환수 대기" ? Number(form.get("target")) : null, p_voucher: form.get("voucher") || null,
  });
  if (!error) {
    for (const page of [path, "/approval/inbox", "/finance/expense-resolutions", "/finance/expense-vouchers"]) revalidatePath(page);
  }
  redirect(path + (error ? "?result=error" : "?result=saved"));
}

const sum = (rows: { amount: number }[]) => rows.reduce((total, item) => total + item.amount, 0);
const heading = "cursor-pointer font-bold text-[#23466e]";
const panel = "rounded-xl border bg-white p-4 text-sm";
const button = "rounded-lg bg-[#23466e] px-3 py-2 font-semibold text-white disabled:opacity-50";

function ReviewRow({ doc, actor, deposits }: { doc: Document; actor: Awaited<ReturnType<typeof requireExpenseActor>>; deposits: Report["deposits"] }) {
  const event = doc.events?.at(-1);
  const stage = event?.stage;
  const remaining = (event?.target ?? 0) - doc.returned;
  const writer = doc.writer === actor.user_id;
  const chair = doc.reviewer === actor.user_id && !writer;
  const collect = !writer && actor.permissions.some(p => p === "ACCOUNTING" || p === "ADMIN") && (stage === "환수 대기" || stage === "일부 환수");
  const decide = chair && stage === "소명 제출";
  const reply = writer && stage === "소명 요청";
  const start = chair && doc.status === "승인완료" && (!stage || stage === "정상 인정" || stage === "재상신");
  const edit = writer && ["보완 요청","정정 요청","재상신 가능"].includes(stage ?? "");
  const eligible = collect ? deposits.filter(d => d.amount <= remaining && d.day >= doc.day) : [];
  return <article className="space-y-2 border-t py-3">
    <div className="flex flex-wrap items-center gap-2">
      <Link className={heading} prefetch={false} href={expenseResolutionHref({ resolutionId: doc.id })}>{doc.number}</Link>
      <span>{doc.day} · {doc.author} · {doc.subject}</span>
      <b className="ml-auto tabular-nums">{money(doc.amount)}</b>
      <span className="rounded-md bg-slate-100 px-2 py-1">{stage || doc.status}</span>
      {edit && <Link href={expenseResolutionHref({ resolutionId: doc.id, mode: "edit" })} className={button}>보완 후 재상신</Link>}
    </div>
    {!doc.issue && !doc.voucher && ["작성중","승인대기"].includes(doc.status) && <p className="text-xs text-slate-600">기지출 · {doc.assigned ? "예산 반영" : "예산 확인 필요"} · 최종결재 시 전표 검증</p>}
    {doc.issue && <p className="text-amber-800">{doc.issue}</p>}
    {event && <details>
      <summary className={heading}>{event.note}{event.target ? " · 환수 잔액 " + money(remaining) : ""}</summary>
      {doc.events?.map(e => <p key={e.revision} className="mt-1 text-slate-600">
        {new Date(e.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {e.name} · {e.stage} · {e.note}
        {e.voucher && <Link href={"/finance?voucherId=" + e.voucher} className="ml-2 underline">정정전표 {money(e.amount)}</Link>}
      </p>)}
    </details>}
    {(collect || decide || reply || start) && <details open={!start}>
      <summary className={heading}>{start ? "사후 소명 요청" : collect ? "입금·정정전표 대조" : reply ? "소명 제출" : "소명 검토"}</summary>
      <form className="mt-2 flex flex-wrap items-center gap-2" action={advance}>
        <input type="hidden" name="id" value={doc.id}/><input type="hidden" name="revision" value={event?.revision ?? 0}/>
        <input type="text" className="min-w-0 flex-1 rounded-md border p-2" name="note" placeholder="소명 내용 또는 처리 근거" aria-label="소명 내용 또는 처리 근거" required maxLength={1000}/>
        {collect ? <>
          <select className="max-w-full rounded-md border p-2" required name="voucher" aria-label="환수 입금 전표">
            <option value="">확정 입금 전표 선택</option>
            {eligible.map(d => <option key={d.id} value={d.id}>{d.day} · {d.title} · {money(d.amount)} · {d.number}</option>)}
          </select>
          <button className={button} name="step" value="입금 연결" disabled={!eligible.length}>입금 연결</button>
          <p className="w-full text-slate-600">입금자와 환수 근거를 확인하고 해당 지출의 확정 정정전표만 연결하세요. 나누어 입금하면 건별로 처리합니다.</p>
        </> : decide ? <>
          <button name="step" value="재상신 가능" className={button}>{doc.status === "승인완료" ? "정상 인정" : "소명 인정 후 재상신"}</button>
          <button name="step" value="소명 요청" className="rounded-lg border p-2">추가 소명 요청</button>
          <label>환수액 <input className="w-32 rounded-md border p-2" type="number" name="target" min="1" max={doc.amount} defaultValue={doc.amount}/></label>
          <button name="step" value="환수 대기" className="rounded-lg border border-red-200 p-2 text-red-800">환수 결정</button>
        </> : <button name="step" value={reply ? "소명 제출" : "소명 요청"} className={button}>{reply ? "소명 제출" : "소명 요청"}</button>}
      </form>
    </details>}
  </article>;
}

export default async function Page({ searchParams }: { searchParams: Promise<{ result?: string; section?: string; page?: string }> }) {
  let actor, report: Report;
  try {
    actor = await requireExpenseActor();
    const { data, error } = await expenseDb().schema("finance").rpc("expense_review_report", { p_org: actor.organization_id });
    if (!data || error) throw new Error("사후검토 내역을 불러오지 못했습니다.");
    report = data;
  } catch (error) {
    return <FinanceAccessPanel title="사후검토·환수" workspace="전표·증빙" error={error} />;
  }
  const { result, section, page } = await searchParams;
  const pageSize = 25;
  function pageOf<T,>(rows: T[], key: string) {
    const last = Math.max(1, Math.ceil(rows.length / pageSize));
    const current = section === key ? Math.min(last, Math.max(1, Math.trunc(Number(page)) || 1)) : 1;
    const href = (n: number) => path + "?section=" + key + "&page=" + n + "#" + key;
    return {
      items: rows.slice((current - 1) * pageSize, current * pageSize),
      nav: last > 1 && <nav className="flex items-center justify-end gap-3 py-3 text-sm" aria-label="목록 페이지">
        {current > 1 && <Link prefetch={false} className={heading} href={href(current - 1)}>이전</Link>}
        <span>{current} / {last}</span>
        {current < last && <Link prefetch={false} className={heading} href={href(current + 1)}>다음</Link>}
      </nav>,
    };
  }
  const sources = pageOf(report.unlinked, "sources");
  const over = report.budgets.filter(b => b.committed > b.allocation);
  const active = report.docs.filter(d => d.events?.length && !["정상 인정","재상신","환수 완료"].includes(d.events.at(-1)!.stage));
  const open = new Set(active.map(d => d.id));
  const unassigned = report.unlinked.filter(t => !t.budget_id);
  const exceptions = report.docs.filter(d => !open.has(d.id) && (d.issue || !d.assigned));
  const sections = [
    { name: "보완·소명·환수 진행", rows: active },
    { name: "기지출 초안·결재 대기", rows: report.docs.filter(d => !open.has(d.id) && !d.issue && d.assigned && ["작성중","승인대기"].includes(d.status)) },
    { name: "예산 미분류·원본 확인", rows: exceptions },
    { name: "결재 완료·검토 이력", rows: report.docs.filter(d => !open.has(d.id) && (d.events?.length || d.status === "승인완료")) },
  ];
  return <ErpShell userLabel={actor.display_name} logoutAction={reimbursementLogout} activeLabel="회계·자금" activeWorkspaceLabel="전표·증빙" activeDetailLabel="지출결의서">
    <main className="mx-auto max-w-6xl space-y-3 text-slate-800">
      <header className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">사후검토·환수</h1>
          <Link className={heading} href="/finance/expense-resolutions">지출결의서 관리</Link>
        </div>
        <p className="mt-2 text-slate-600">출금·카드 승인 원본을 대조합니다. 소명 요청 중에는 기존 지출이 유지되며 확인한 환수 입금액만 차감합니다.</p>
        {result === "saved" && <p role="status">처리 내역을 저장했습니다.</p>}
        {result === "error" && <p role="alert" className="text-red-800">저장하지 못했습니다. 최신 처리 단계와 권한, 예산 연결, 마감 여부 및 환수 입금액을 확인하세요.</p>}
      </header>
      {!!over.length && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <h2 className="font-bold">예산 확인 필요 · {over.length}개 항목</h2>
        {over.map(b => <p key={b.year+b.name}>{b.year}년 {b.name} · {money(b.committed - b.allocation)} 초과</p>)}
        <p className="mt-1">기지출 귀속과 중복 여부를 먼저 확인한 뒤 필요한 예산 조정을 진행하세요.</p>
      </section>}
      {sections.map(({ name, rows }, index) => {
        const key = "review-" + index;
        const group = pageOf(rows, key);
        return <details className={panel} id={key} key={name} open={section ? section === key : index === 0}>
        <summary className={heading}>{name} · {rows.length}건 · {money(sum(rows))}</summary>
        {!rows.length && <p className="pt-3">해당 문서가 없습니다.</p>}
        {group.nav}
        {group.items.map(doc => <ReviewRow key={doc.id} doc={doc} actor={actor} deposits={report.deposits}/>)}
      </details>;
      })}
      <details className={panel} id="sources" open={section === "sources"}>
        <summary className={heading}>미연결 원본 {report.unlinked.length}건 · 예산 미분류 {unassigned.length}건</summary>
        <p className="my-2">동일 거래일 수 있는 카드와 통장 미분류 내역은 합산하지 않습니다.</p>
        {sources.nav}
        {sources.items.map(t => <p className="border-t py-2" key={t.kind + t.id}>
          {t.month.slice(0,7)} · {t.kind === "BANK" ? "통장" : "카드"} · {t.title} · {money(t.amount)} · {t.budget_id ? "예산 반영" : "분류 필요"}
          {t.kind === "BANK" && <Link prefetch={false} className="ml-3 underline" href={expenseResolutionHref({ bankTransactionId: t.id })}>결의 작성</Link>}
        </p>)}
      </details>
      <section className={panel}>
        <h2 className="font-bold">연간 가용예산</h2>
        <div className="overflow-x-auto"><table className="mt-2 w-full whitespace-nowrap text-right tabular-nums">
          <thead><tr>{["항목","승인예산","집행액","기지출 미결재","기타 예약·결재 중","가용예산"].map(label => <th key={label} className="p-2 first:text-left">{label}</th>)}</tr></thead>
          <tbody>{report.budgets.map(b => <tr key={b.year + b.name} className="border-t">
            <th className="p-2 text-left">{b.year} · {b.name}</th>
            {[b.allocation,b.used,b.paid,b.committed-b.used-b.paid,b.allocation-b.committed].map((amount,i) =>
              <td key={i} className={"p-2 last:font-bold " + (amount < 0 ? "text-red-800" : "")}>{money(amount)}</td>)}
          </tr>)}</tbody>
        </table></div>
      </section>
    </main>
  </ErpShell>;
}
