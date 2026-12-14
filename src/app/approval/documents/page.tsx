import Link from "next/link";
import { ErpShell } from "@/components/erp-shell";
import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { documentKinds, libraries, loadLibrary, states } from "@/features/approval/document-library";

export default async function Documents({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  let viewer;
  try { viewer = await requireReimbursementIdentity(); }
  catch { return <ReimbursementLogin title="문서함" description="본인 계정으로 로그인해주세요." />; }
  const params = await searchParams;
  const scope = params.scope === "mine" || params.scope === "processed" ? params.scope : "all";
  const kind = documentKinds.includes(params.kind) ? params.kind : "";
  const status = states.includes(params.status) ? params.status : "";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const page = Math.max(1, Math.min(10000, Math.floor(Number(params.page)) || 1));
  const { rows, failed, more } = await loadLibrary(viewer, { scope, kind, status, q, page });
  const href = (next: number) => "/approval/documents?" + new URLSearchParams({ scope, kind, status, q, page: String(next) });
  const field = "min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm";
  return <ErpShell activeLabel="기안·결재" activeDetailLabel={libraries[scope]} userLabel={viewer.display_name}>
    <main className="mx-auto max-w-[1480px] rounded-xl border border-slate-200 bg-white">
      <header className="space-y-4 p-5">
        <h1 className="text-2xl font-bold">{libraries[scope]}</h1>
        <form key={href(page)} className="flex flex-wrap gap-2">
          <input type="hidden" name="scope" value={scope} />
          <select className={field} name="kind" defaultValue={kind} aria-label="문서 유형"><option value="">전체 유형</option>{documentKinds.map(k => <option key={k}>{k}</option>)}</select>
          <select className={field} name="status" defaultValue={status} aria-label="현재 상태"><option value="">전체 상태</option>{states.map(s => <option key={s}>{s}</option>)}</select>
          <input className={field + " grow"} name="q" maxLength={80} defaultValue={q} aria-label="문서 검색" placeholder="문서번호, 제목, 작성자 검색" />
          <button className="rounded-lg bg-[#23466e] px-5 py-2 text-sm font-semibold text-white">검색</button>
          <Link className={field} href={"/approval/documents?scope=" + scope}>초기화</Link>
        </form>
        {scope === "all" && <Link className="inline-block text-sm font-semibold text-[#23466e] underline" href="/approval">기안 진행·집행 현황</Link>}
        {failed.length > 0 && <p role="alert" className="text-sm text-amber-800">{failed.join(", ")} 조회에 실패했습니다. 일부 문서가 표시되지 않습니다.</p>}
      </header>
      <div className="flex justify-between bg-slate-50 px-5 py-2 text-xs text-slate-600"><span>문서 · 최근 변경순</span><span>금액 / 현재 상태</span></div>
      <ul className="divide-y divide-slate-100">
        {rows.map(row => <li key={row.href}><Link prefetch={false} className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-[#eaf1f9]" href={row.href}>
          <div className="min-w-0"><p className="text-xs text-slate-500">{row.kind} · {new Date(row.date).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}</p>
            <p className="truncate font-semibold">{row.title}</p><p className="text-sm text-slate-600">{row.subtitle}</p></div>
          <div className="shrink-0 text-right"><strong className="tabular-nums">{row.amount.toLocaleString("ko-KR")}원</strong><p className="text-sm text-[#23466e]">{row.status}</p></div>
        </Link></li>)}
      </ul>
      {!rows.length && !failed.length && <p className="py-12 text-center text-slate-500">조건에 맞는 문서가 없습니다.</p>}
      <nav className="flex justify-center gap-5 border-t border-slate-100 p-4 text-sm">{page > 1 && <Link href={href(page-1)}>이전</Link>}{page} 페이지{more && <Link href={href(page+1)}>다음</Link>}</nav>
    </main>
  </ErpShell>;
}
