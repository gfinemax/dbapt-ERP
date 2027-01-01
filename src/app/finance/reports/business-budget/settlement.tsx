import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileSpreadsheet, Printer } from "lucide-react";
import { accounts, counted, payment, stamp, totals, won, type Project } from "./model";
import s from "./report.module.css";

const balance = (value: number | null) =>
  value == null ? "미설정" : value < 0 ? won(-value) + " 초과" : won(value);
export function workbook(groups: Project[], asOf: string) {
  const documents = groups.flatMap((g) => g.rows);
  const sum = totals(documents);
  const title = "2026년 부대비용 정산 · " + stamp(asOf);
  return [
    {
      sheet: "프로젝트 정산",
      columns: [32, 14, 18, 18, 18, 18, 18, 18, 18].map((width) => ({ width })),
      data: [
        [title],
        ["프로젝트", "결의서 수", "목표예산", "승인액", "예약액", "반영액", "목표잔액", "실출금(순액)", "환수액"],
        ...groups.map((g) => [
          g.name,
          g.rows.length,
          g.target ?? "미설정",
          g.approved,
          g.pending,
          g.total,
          g.balance ?? "미설정",
          g.paid,
          g.returned,
        ]),
        ["합계", documents.length, "", sum.approved, sum.pending, sum.total, "", sum.paid, sum.returned],
        ["반영액 = 승인액 + 예약액. 실출금은 중복 합산하지 않습니다. 금액 단위는 원입니다."],
        ["목표예산은 내부 관리 기준입니다. 공식 부대비용 잔액과 구분합니다."],
      ],
    },
    {
      sheet: "계정별 분석",
      stickyRowsCount: 1,
      columns: [28, 36, 12, 18, 18, 18, 18].map((width) => ({ width })),
      data: [
        ["프로젝트", "계정 분류", "건수", "승인액", "예약액", "반영액", "실출금(순액)"],
        ...groups.flatMap((g) =>
          accounts(g.rows).map((a) => [g.name, a.name, a.count, a.approved, a.pending, a.total, a.paid]),
        ),
      ],
    },
    {
      sheet: "결의서 내역",
      stickyRowsCount: 1,
      columns: [28, 15, 20, 25, 45, 36, 14, 18, 12, 16, 16, 16, 16].map((width) => ({ width })),
      data: [
        [
          "프로젝트",
          "지출일",
          "결의서",
          "거래처",
          "건명",
          "계정 분류",
          "결재",
          "출금",
          "증빙 파일",
          "원금",
          "환수액",
          "반영액",
          "실출금(순액)",
        ],
        ...groups.flatMap((g) =>
          g.rows.map((r) => [
            g.name,
            r.date || "",
            r.number ?? "",
            r.vendor ?? "",
            r.subject ?? "",
            r.account,
            r.approval,
            payment(r),
            r.evidence ? "첨부" : "미첨부",
            r.gross,
            r.returned,
            counted(r),
            r.paid ? r.amount : 0,
          ]),
        ),
      ],
    },
  ];
}

function PrintReport({ groups, asOf, close }: { groups: Project[]; asOf: string; close: () => void }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        window.print();
      } finally {
        close();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [close]);
  const sum = totals(groups.flatMap((g) => g.rows));
  return createPortal(
    <div className={"print-modal-shell " + s.paper}>
      <h1>2026년 사업비 부대비용 정산보고서</h1>
      <p>대방동 지역주택조합 · {stamp(asOf)} 기준 · 금액 단위 원</p>
      <p>
        총 반영액 {won(sum.total)} · 승인 {won(sum.approved)} · 예약 {won(sum.pending)} · 실출금(순액){" "}
        {won(sum.paid)}
      </p>
      <p>승인액과 예약액을 합산했습니다. 실출금은 별도 참고 금액입니다.</p>
      {groups.map((g) => (
        <section key={g.name}>
          <h2>
            {g.name} · {g.rows.length}건
          </h2>
          <p>
            목표예산 {g.target == null ? "미설정" : won(g.target)} · 목표잔액 {balance(g.balance)} · 환수{" "}
            {won(g.returned)}
          </p>
          <table>
            <thead>
              <tr>
                <th>계정 분류</th>
                <th>건수</th>
                <th>승인</th>
                <th>예약</th>
                <th>반영액</th>
              </tr>
            </thead>
            <tbody>
              {accounts(g.rows).map((a) => (
                <tr key={a.name}>
                  <td>{a.name}</td>
                  <td>{a.count}</td>
                  <td>{won(a.approved)}</td>
                  <td>{won(a.pending)}</td>
                  <td>{won(a.total)}</td>
                </tr>
              ))}
              <tr>
                <th>계</th>
                <th>{g.rows.length}</th>
                <th>{won(g.approved)}</th>
                <th>{won(g.pending)}</th>
                <th>{won(g.total)}</th>
              </tr>
            </tbody>
          </table>
          <table>
            <thead>
              <tr>
                <th>지출일 · 결의서</th>
                <th>거래처 · 건명</th>
                <th>결재 · 출금</th>
                <th>증빙</th>
                <th>반영액</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r, i) => (
                <tr key={r.id ?? i}>
                  <td>
                    {r.date}
                    <br />
                    {r.number}
                  </td>
                  <td>
                    {r.vendor}
                    <br />
                    {r.subject}
                  </td>
                  <td>
                    {r.approval}
                    <br />
                    {payment(r)}
                  </td>
                  <td>{r.evidence ? "첨부" : "미첨부"}</td>
                  <td>
                    {won(counted(r))}
                    {!!r.returned && <div>환수 {won(r.returned)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>,
    document.body,
  );
}

export function Exports({ groups, asOf }: { groups: Project[]; asOf: string }) {
  const [print, setPrint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    setFailed(false);
    setBusy(true);
    try {
      const { default: write } = await import("write-excel-file/browser");
      const name = groups.length === 1 ? groups[0].name.replace(/[\\/:*?"<>|]/g, "_") : "2026년 부대비용";
      await write(workbook(groups, asOf), { fontFamily: "맑은 고딕", fontSize: 10 }).toFile(
        name + " 정산보고서.xlsx",
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.buttons}>
      <button className={s.button} type="button" disabled={busy} onClick={download}>
        <FileSpreadsheet size={16} />
        {busy ? "준비 중…" : "엑셀"}
      </button>
      <button className={s.button} type="button" onClick={() => setPrint(true)}>
        <Printer size={16} />
        정산보고서 인쇄
      </button>
      {failed && <span role="alert">엑셀을 만들지 못했습니다. 다시 시도해 주세요.</span>}
      {print && <PrintReport groups={groups} asOf={asOf} close={() => setPrint(false)} />}
    </div>
  );
}
