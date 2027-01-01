"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, ChevronDown, CircleAlert, ClipboardList, Settings2 } from "lucide-react";
import {
  accounts,
  nameOf,
  projects,
  stamp,
  tabs,
  totals,
  won,
  type Project,
  type Report,
  type Tab,
} from "./model";
import { FundingConfirmation } from "./confirmation";
import { ExpenseDetails, Ledger } from "./ledger";
import { MeetingReview, TargetEditor } from "./management";
import { Exports } from "./settlement";
import s from "./report.module.css";

const path = "/finance/reports/business-budget";
const changeLabels = {
  TARGET: "목표예산",
  CLASSIFY: "총회 분류",
  EXTERNAL: "외부 확인",
  ADJUSTMENT: "운영비 보충",
};
const decisions: Record<string, string> = {
  DRAFT: "작성중",
  SUBMITTED: "승인대기",
  APPROVED: "승인",
  REJECTED: "반려",
  CANCELLED: "취소",
};
function History({ report, admin }: { report: Report; admin: boolean }) {
  const { summary: f, history } = report;
  return (
    <>
      <section className={s.panel}>
        <div className={s.heading}>
          <h2>ERP 외 배정·사용액</h2>
          <strong>{f.external == null ? "미확인" : won(f.external)}</strong>
        </div>
        <p className={s.note}>
          부대비용 한도 10억 원에서 외부 확인액과 ERP 승인·예약액을 차감합니다. 목표예산은 차감하지 않습니다.
        </p>
        {admin && <FundingConfirmation revision={f.revision} floor={f.externalFloor ?? 0} />}
      </section>
      <section className={s.panel}>
        <div className={s.heading}>
          <h2>배정·조정 이력</h2>
          <span>{history.length}건</span>
        </div>
        {!history.length ? (
          <p className={s.empty}>등록된 이력이 없습니다.</p>
        ) : (
          <div className={s.scroll}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th>일시</th>
                  <th>구분</th>
                  <th>대상</th>
                  <th className={s.num}>금액</th>
                  <th>근거 · 상태</th>
                  {admin && <th>처리자</th>}
                </tr>
              </thead>
              <tbody>
                {history.map((c, i) => (
                  <tr key={i}>
                    <td>{stamp(c.at)}</td>
                    <td>
                      {changeLabels[c.kind]} {c.revision && c.revision + "차"}
                    </td>
                    <td className={s.wrap}>{c.label}</td>
                    <td className={s.num}>{c.amount == null ? "해제" : won(c.amount)}</td>
                    <td className={s.wrap}>
                      {c.note && c.kind === "ADJUSTMENT" ? decisions[c.note] || c.note : c.note || "—"}
                    </td>
                    {admin && <td>{c.by || "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={s.note}>
          목표와 외부 확인액은 최신 차수만 적용합니다. 운영비 보충은 신청 건별 현재 상태입니다.
        </p>
      </section>
    </>
  );
}

function ProjectRow({
  group: g,
  report,
  manage,
  admin,
  notify,
  detail,
}: {
  group: Project;
  report: Report;
  manage: boolean;
  admin: boolean;
  notify: (message: string) => void;
  detail: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const over = g.balance != null && g.balance < 0;
  return (
    <div className={s.row}>
      <button type="button" className={s.grid} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <ChevronDown className={s.arrow} size={16} />
          <strong>{g.name}</strong> <small>{g.rows.length}건</small>
        </span>
        <span data-caption="목표예산">{g.target == null ? "미설정" : won(g.target)}</span>
        <span data-caption="승인">{won(g.approved)}</span>
        <span data-caption="예약">{won(g.pending)}</span>
        <span data-caption="반영액">
          <strong>{won(g.total)}</strong>
        </span>
        <span data-caption="목표잔액" className={over ? s.warning : undefined}>
          {g.balance == null ? "—" : over ? won(-g.balance) + " 초과" : won(g.balance)}
        </span>
      </button>
      {open && (
        <div className={s.expand}>
          <div className={s.heading}>
            <h3>
              {g.name} · 실출금 {won(g.paid)}
            </h3>
            <Exports groups={[g]} asOf={report.asOf} />
          </div>
          <div className={s.tools}>
            <span>
              작성중 {g.rows.filter((r) => r.approval === "작성중").length}건 · 승인대기{" "}
              {g.rows.filter((r) => r.approval === "승인대기").length}건
            </span>
            <span>증빙 미첨부 {g.missing}건</span>
            <span>환수 {won(g.returned)}</span>
            {g.unpaidDrafts > 0 && <span>출금 전 미상신 {won(g.unpaidDrafts)} 제외</span>}
            <button type="button" className={s.link} onClick={detail}>
              상세내역 검색 <ArrowRight size={14} />
            </button>
          </div>
          {admin && <TargetEditor key={g.revision} group={g} history={report.history} notify={notify} />}
          {!!g.rows.length && (
            <div className={s.breakdown}>
              <button aria-pressed={!filter} onClick={() => setFilter("")}>
                전체 <b>{g.rows.length}건</b>
              </button>
              {accounts(g.rows).map((a) => (
                <button
                  key={a.name}
                  aria-pressed={filter === a.name}
                  onClick={() => setFilter(a.name === filter ? "" : a.name)}
                >
                  {a.name} · {a.count}건 <b>{won(a.total)}</b>
                  {g.total > 0 && " (" + ((a.total * 100) / g.total).toFixed(1) + "%)"}
                </button>
              ))}
            </div>
          )}
          <Ledger rows={g.rows.filter((r) => !filter || r.account === filter)} />
        </div>
      )}
      {manage && !open && (
        <div className={s.manage}>
          <span>
            실출금 {won(g.paid)} · 증빙 미첨부 {g.missing}건
          </span>
          {admin && <TargetEditor key={g.revision} group={g} history={report.history} notify={notify} />}
        </div>
      )}
    </div>
  );
}

function Summary({ report, groups, history }: { report: Report; groups: Project[]; history: () => void }) {
  const f = report.summary;
  const available = f.external == null ? null : f.ceiling - f.external - f.approved - f.pending;
  const paid = totals(groups.flatMap((g) => g.rows)).paid;
  return (
    <section aria-label="부대비용 배정 현황" className={s.summary}>
      <div className={s.metrics}>
        <div>
          <span>부대비용 한도</span>
          <strong>{won(f.ceiling)}</strong>
          <small>2026년 정기총회 가결</small>
        </div>
        <div>
          <span>ERP 반영액</span>
          <strong>{won(f.approved + f.pending)}</strong>
          <small>
            승인 {won(f.approved)} <span className={s.reserved}>예약 {won(f.pending)}</span>
          </small>
        </div>
        <div>
          <span>프로젝트 실출금</span>
          <strong>{won(paid)}</strong>
          <small>환수 차감 · 참고 금액</small>
        </div>
        <div>
          <span>예상 가용잔액</span>
          <strong className={available != null && available < 0 ? s.warning : undefined}>
            {available == null ? "산정 전" : won(available)}
          </strong>
          <small>ERP 외 배정·사용 {f.external == null ? "미확인" : won(f.external)}</small>
        </div>
      </div>
      <div className={s.composition}>
        <span>
          프로젝트 직접 사용 <b>{won(f.projectApproved + f.projectPending)}</b>
        </span>
        <span>
          운영비 보충 <b>{won(f.approved + f.pending - f.projectApproved - f.projectPending)}</b>
        </span>
        <button className={s.link} onClick={history}>
          배정 내역 <ArrowRight size={14} />
        </button>
      </div>
    </section>
  );
}

export function Dashboard({
  report,
  admin,
  children,
}: {
  report: Report | null;
  admin: boolean;
  children: ReactNode;
}) {
  const query = useSearchParams();
  const tabName = query?.get("tab") ?? "";
  const tab: Tab = Object.hasOwn(tabs, tabName) ? (tabName as Tab) : "overview";
  const project = query?.get("project") ?? "";
  const [message, notify] = useState("");
  const groups = report ? projects(report) : [];
  const candidates = report?.documents.filter((r) => r.source === "CANDIDATE") ?? [];
  const lines = report?.documents.filter((r) => r.source !== "CANDIDATE") ?? [];
  const sum = totals(lines.filter((r) => r.source === "INCIDENTAL"));
  const targets = groups.reduce((n, g) => n + (g.target ?? 0), 0);
  const over = groups.filter((g) => g.balance != null && g.balance < 0).length;
  const status = query?.get("status") ?? "";
  function go(next: Tab, name = "", filter = "") {
    const params = new URLSearchParams();
    if (next !== "overview") params.set("tab", next);
    if (name) params.set("project", name);
    if (filter) params.set("status", filter);
    window.history.pushState(null, "", path + (params.size ? "?" + params : ""));
    notify("");
  }
  return (
    <article className={s.root}>
      <header className={s.header}>
        <div className={s.top}>
          <div>
            <p>
              보고서·공시 <span>/</span> 사업비
            </p>
            <h1>2026년 사업비 예산</h1>
          </div>
          <div className={s.appropriation}>
            <span>정기총회 가결 총액</span>
            <strong>1,310억 원</strong>
          </div>
        </div>
        <nav aria-label="사업비 예산 메뉴" className={s.tabs}>
          {(Object.keys(tabs) as Tab[]).map((id) => (
            <button type="button" key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined}>
              {tabs[id]}
              {id === "projects" && candidates.length > 0 && <b>{candidates.length}</b>}
            </button>
          ))}
        </nav>
      </header>
      {message && (
        <p role="status" className={s.success}>
          {message}
        </p>
      )}
      {tab === "original" ? (
        <>
          {children}
          <Link prefetch={false} className={s.link} href="/finance/reports?section=budget">
            운영비 예산 보기
          </Link>
        </>
      ) : !report ? (
        <p role="alert" className={s.panel}>
          집행현황을 확인할 수 없습니다.{" "}
          <a className={s.link} href={path}>
            다시 조회
          </a>
        </p>
      ) : (
        <>
          {tab === "overview" && (
            <>
              <Summary groups={groups} report={report} history={() => go("history")} />
              {(report.summary.external == null ||
                report.summary.external + report.summary.approved + report.summary.pending >
                  report.summary.ceiling) && (
                <div className={s.notice}>
                  <CircleAlert size={19} />
                  <span>
                    {report.summary.external == null
                      ? "ERP 외 배정·사용액 확인 전까지 부대비용 최종결재가 보류됩니다. 상신과 중간 검토는 가능합니다."
                      : "부대비용 한도를 초과했습니다. 배정 내역을 확인해 주세요."}
                  </span>
                  <button onClick={() => go("history")}>
                    {admin ? "배정액 관리" : "배정액 확인"} <ArrowRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
          {tab === "projects" && (
            <MeetingReview
              key={candidates.map((r) => r.updatedAt).join()}
              rows={candidates}
              admin={admin}
              notify={notify}
            />
          )}
          {(tab === "overview" || tab === "projects") && (
            <>
              <section className={s.panel}>
                <div className={s.heading}>
                  <div>
                    <h2>부대비용 프로젝트별 집행현황</h2>
                    <p>프로젝트를 펼쳐 계정별 금액과 결의서를 확인하세요.</p>
                  </div>
                  <Exports groups={groups} asOf={report.asOf} />
                </div>
                {tab === "overview" && candidates.length > 0 && (
                  <button className={s.review} onClick={() => go("projects")}>
                    <ClipboardList size={17} /> 미분류 총회비 {candidates.length}건 ·{" "}
                    {won(candidates.reduce((n, r) => n + r.amount, 0))} 검토 <ArrowRight size={15} />
                  </button>
                )}
                {tab === "projects" && (
                  <div className={s.tools}>
                    <span>
                      설정된 목표 합계 <b>{groups.some((g) => g.target != null) ? won(targets) : "미설정"}</b>
                    </span>
                    {admin && <TargetEditor history={report.history} notify={notify} />}
                  </div>
                )}
                {(over > 0 || targets > report.summary.ceiling) && (
                  <p className={s.warning}>
                    {over > 0 && "목표 초과 " + over + "개 프로젝트 · "}
                    {targets > report.summary.ceiling && "목표 합계가 부대비용 한도를 초과했습니다. "}목표는 관리
                    기준이며 상신을 제한하지 않습니다.
                  </p>
                )}
                <div className={s.projectTable}>
                  <div className={s.grid} aria-hidden>
                    <span>프로젝트</span>
                    <span>목표예산</span>
                    <span>승인액</span>
                    <span>예약액</span>
                    <span>반영액</span>
                    <span>목표잔액</span>
                  </div>
                  {groups.map((g) => (
                    <ProjectRow
                      key={g.name}
                      group={g}
                      report={report}
                      admin={admin}
                      manage={tab === "projects"}
                      notify={notify}
                      detail={() => go("expenses", g.name)}
                    />
                  ))}
                  <div className={s.grid}>
                    <span>직접 사용 합계</span>
                    <span data-caption="설정 목표">
                      {groups.some((g) => g.target != null) ? won(targets) : "—"}
                    </span>
                    <span data-caption="승인액">{won(sum.approved)}</span>
                    <span data-caption="예약액">{won(sum.pending)}</span>
                    <span data-caption="반영액">{won(sum.total)}</span>
                    <span />
                  </div>
                </div>
                <p className={s.note}>
                  반영액은 승인액과 예약액의 합계입니다. 예약액에는 출금이 확인된 미결재 건과 승인대기 건이
                  포함됩니다. 실출금은 다시 더하지 않습니다.
                </p>
                <div className={s.tools}>
                  <button className={s.link} onClick={() => go("expenses", "", "missing")}>
                    증빙 미첨부 {lines.filter((r) => !r.evidence).length}건 <ArrowRight size={14} />
                  </button>
                  <button className={s.link} onClick={() => go("expenses", "", "review")}>
                    별도 항목 확인 {report.summary.reviewCount ?? 0}건 <ArrowRight size={14} />
                  </button>
                  {tab === "overview" && (
                    <button className={s.button} onClick={() => go("projects")}>
                      <Settings2 size={15} />
                      프로젝트 관리
                    </button>
                  )}
                </div>
              </section>
            </>
          )}
          {tab === "expenses" && (
            <ExpenseDetails
              key={project + ":" + status}
              initialStatus={status}
              initialProject={project ? nameOf(project) : ""}
              rows={lines}
            />
          )}
          {tab === "history" && <History report={report} admin={admin} />}
          <footer className={s.footer}>
            <span>
              {stamp(report.asOf)} 기준 ·{" "}
              <a className={s.link} href={path + "?tab=" + tab}>
                새로고침
              </a>
            </span>
            <Link prefetch={false} className={s.link} href="/finance/reports?section=budget">
              운영비 예산 보기
            </Link>
          </footer>
        </>
      )}
    </article>
  );
}
