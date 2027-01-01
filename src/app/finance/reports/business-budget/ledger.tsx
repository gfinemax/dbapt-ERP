import { useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { expenseResolutionHref } from "@/features/finance/expense-entry";
import { counted, nameOf, payment, won, type Entry } from "./model";
import s from "./report.module.css";

export function DocumentLink({ row }: { row: Entry }) {
  return row.id ? (
    <a
      className={s.link}
      href={expenseResolutionHref({ resolutionId: row.id })}
      target="_blank"
      rel="noopener noreferrer"
      title="지출결의서 원본 열기"
    >
      {row.number} <ExternalLink size={12} aria-hidden />
    </a>
  ) : (
    <>상세 권한 필요</>
  );
}

export function Ledger({ rows, showProject = false }: { rows: Entry[]; showProject?: boolean }) {
  if (!rows.length) return <p className={s.empty}>조건에 맞는 지출결의서가 없습니다.</p>;
  return (
    <div className={s.scroll}>
      <table className={s.table} aria-label="지출결의서 상세내역">
        <thead>
          <tr>
            <th>지출일 · 결의서</th>
            <th>거래처 · 건명</th>
            <th>{showProject ? "프로젝트 · " : ""}계정 분류</th>
            <th>결재 · 출금</th>
            <th>증빙</th>
            <th className={s.num}>반영액</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id ?? i}>
              <td>
                {row.date || "미정"}
                <small>
                  <DocumentLink row={row} />
                </small>
              </td>
              <td className={s.wrap}>
                {row.vendor || "—"}
                <small>{row.subject}</small>
              </td>
              <td className={s.wrap}>
                {showProject && <strong>{nameOf(row.project)}</strong>}
                <small>{row.account}</small>
              </td>
              <td>
                {row.approval}
                <small className={row.issue ? s.warning : undefined}>{payment(row)}</small>
              </td>
              <td>
                {row.evidence ? (
                  "첨부"
                ) : row.id ? (
                  <a
                    className={s.warning}
                    href={expenseResolutionHref({ resolutionId: row.id })}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    미첨부 ↗
                  </a>
                ) : (
                  "미첨부"
                )}
              </td>
              <td className={s.num}>
                <strong>{won(counted(row))}</strong>
                {row.source === "REVIEW" && <small className={s.warning}>별도 항목 확인</small>}
                {row.returned > 0 && <small>환수 {won(row.returned)}</small>}
                {counted(row) !== row.gross && <small>원금 {won(row.gross)}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExpenseDetails({
  rows,
  initialProject,
  initialStatus,
}: {
  rows: Entry[];
  initialProject: string;
  initialStatus: string;
}) {
  const [name, setName] = useState(initialProject);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(["missing", "review", "paid"].includes(initialStatus) ? initialStatus : "");
  const visible = rows.filter(
    (r) =>
      (!name || nameOf(r.project) === name) &&
      [r.subject, r.vendor, r.number, r.account].join(" ").toLowerCase().includes(q.trim().toLowerCase()) &&
      (!status ||
        (status === "missing"
          ? !r.evidence
          : status === "review"
            ? r.source === "REVIEW"
            : status === "paid"
              ? r.paid
              : r.approval === status)),
  );
  return (
    <section className={s.panel}>
      <div className={s.heading}>
        <h2>지출 상세내역</h2>
        <strong>
          {visible.length}건 · 부대비용 반영 {won(visible.reduce((n, r) => n + counted(r), 0))}
        </strong>
      </div>
      <div className={s.tools}>
        <select aria-label="프로젝트 필터" value={name} onChange={(e) => setName(e.target.value)}>
          <option value="">전체 프로젝트</option>
          {Array.from(new Set([...rows.map((r) => nameOf(r.project)), initialProject].filter(Boolean)), (n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <select aria-label="결재·출금·증빙 필터" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">전체 상태</option>
          <option>작성중</option>
          <option>승인대기</option>
          <option>승인완료</option>
          <option>반려</option>
          <option value="paid">출금 확인</option>
          <option value="missing">증빙 미첨부</option>
          <option value="review">별도 항목 확인</option>
        </select>
        <label className={s.search}>
          <Search size={16} />
          <input
            aria-label="상세내역 검색"
            placeholder="결의서번호, 거래처, 건명, 계정"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </div>
      <Ledger rows={visible} showProject />
      <p className={s.note}>
        결의서번호를 누르면 원본과 증빙을 확인할 수 있습니다. 미첨부는 증빙 파일 기준입니다. 별도 항목과 출금 전
        미상신 초안은 부대비용에서 제외합니다.
      </p>
    </section>
  );
}
