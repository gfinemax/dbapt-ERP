import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { meetings, nameOf, won, type Entry, type Project, type Change } from "./model";
import { changeTarget, classifyMeetings } from "./actions";
import { DocumentLink } from "./ledger";
import s from "./report.module.css";

type Notify = (message: string) => void;

export function TargetEditor({ group, history, notify }: { group?: Project; history: Change[]; notify: Notify }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [name, setName] = useState(group?.name ?? "");
  const [amount, setAmount] = useState(group?.target?.toString() ?? "");
  const [note, setNote] = useState("");
  const [remove, setRemove] = useState(false);
  const total = group?.total ?? 0;
  function save() {
    const project = nameOf(name);
    const prior = history.find((c) => c.kind === "TARGET" && c.label === project);
    if (!group && prior?.amount != null)
      return setError("이미 목표가 설정되어 있습니다. 해당 프로젝트 행에서 수정해 주세요.");
    setError("");
    start(async () => {
      try {
        const result = await changeTarget({
          project: name,
          revision: group?.revision ?? prior?.revision ?? 0,
          amount: remove ? null : amount,
          note,
        });
        if (result.error || !result.message) return setError(result.error || "입력값을 확인해 주세요.");
        setOpen(false);
        notify(result.message);
        if (!group) {
          setName("");
          setAmount("");
        }
        setNote("");
        setRemove(false);
      } catch {
        setError("저장 결과를 확인하지 못했습니다. 이력을 확인해 주세요.");
      }
    });
  }
  if (!open)
    return (
      <button className={s.button} type="button" onClick={() => setOpen(true)}>
        {!group && <Plus size={15} />}{" "}
        {group ? (group.target == null ? "목표예산 설정" : "목표예산 수정") : "새 프로젝트 목표"}
      </button>
    );
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3>{group?.name || "새 프로젝트"} 목표예산</h3>
      <fieldset disabled={busy} className={s.tools}>
        {!group && (
          <label>
            프로젝트명
            <input
              value={name}
              required
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 조합원 현행화"
            />
          </label>
        )}
        <label>
          목표예산(원)
          <input
            type="number"
            value={amount}
            required
            disabled={remove}
            min={0}
            max={1000000000}
            step={1}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          변경 메모
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="선택 입력" />
        </label>
        {group?.target != null && (
          <label>
            <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} /> 목표 해제
          </label>
        )}
        <button className={s.primary}>{busy ? "저장 중…" : remove ? "목표 해제" : "목표 저장"}</button>
        <button
          type="button"
          className={s.button}
          onClick={() => {
            setOpen(false);
            setError("");
            setRemove(false);
          }}
        >
          취소
        </button>
      </fieldset>
      <p className={s.note}>목표예산은 관리 기준입니다. 공식 배정액과 결재 권한에 영향을 주지 않습니다.</p>
      {!remove && amount && Number(amount) < total && (
        <p className={s.warning}>현재 반영액이 목표를 {won(total - Number(amount))} 초과합니다.</p>
      )}
      {error && (
        <p role="alert" className={s.warning}>
          {error}
        </p>
      )}
    </form>
  );
}

export function MeetingReview({ rows, admin, notify }: { rows: Entry[]; admin: boolean; notify: Notify }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [project, setProject] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const picks = rows.filter((r) => r.id && selected.includes(r.id));
  const total = picks.reduce((n, r) => n + r.amount, 0);
  function change(ids: string[]) {
    setSelected(ids);
    setChecked(false);
    setError("");
  }
  function apply() {
    if (!picks.length || !project || !checked || busy) return;
    start(async () => {
      try {
        const result = await classifyMeetings(
          project,
          picks.map((r) => ({ id: r.id!, version: r.version!, amount: r.amount, updatedAt: r.updatedAt! })),
        );
        if (!result.message) return setError(result.error || "선택한 문서를 확인해 주세요.");
        change([]);
        setProject("");
        notify(result.message);
      } catch {
        setError("저장 결과를 확인하지 못했습니다. 이력을 확인해 주세요.");
      }
    });
  }
  return (
    <section className={s.panel} id="meeting-review">
      <div className={s.heading}>
        <h2>미분류 총회비 검토 · {rows.length}건</h2>
        <strong>{won(rows.reduce((n, r) => n + r.amount, 0))}</strong>
      </div>
      {!rows.length ? (
        <p className={s.note}>일괄 분류할 총회비 초안이 없습니다.</p>
      ) : (
        <>
          <p className={s.note}>
            출금 원본이 확인된 작성중 문서입니다. 건명과 사유, 4월 18일 전후 30일을 기준으로 추천합니다. 상환·환불,
            결재 이력, 마감월이 있는 건은 제외합니다.
          </p>
          <fieldset disabled={busy}>
            <div className={s.scroll}>
              <table className={s.table} aria-label="미분류 총회비">
                <thead>
                  <tr>
                    {admin && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="총회비 전체 선택"
                          disabled={rows.length > 100}
                          checked={picks.length === rows.length}
                          onChange={(e) => change(e.target.checked ? rows.map((r) => r.id!) : [])}
                        />
                      </th>
                    )}
                    <th>지출일</th>
                    <th>결의서</th>
                    <th>건명 · 현재 프로젝트</th>
                    <th>추천</th>
                    <th className={s.num}>금액</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id ?? i}>
                      {admin && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={r.number + " 선택"}
                            checked={selected.includes(r.id!)}
                            onChange={(e) =>
                              change(e.target.checked ? [...selected, r.id!] : selected.filter((x) => x !== r.id))
                            }
                          />
                        </td>
                      )}
                      <td>{r.date}</td>
                      <td>
                        <DocumentLink row={r} />
                      </td>
                      <td className={s.wrap}>
                        {r.subject}
                        <small>{nameOf(r.project)}</small>
                      </td>
                      <td>{r.suggestion || "확인 필요"}</td>
                      <td className={s.num}>{won(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {admin && (
              <div className={s.tools}>
                <select
                  value={project}
                  onChange={(e) => {
                    setProject(e.target.value);
                    setChecked(false);
                  }}
                  aria-label="반영할 총회"
                >
                  <option value="">총회 선택</option>
                  {meetings.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    disabled={!project || !picks.length}
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />{" "}
                  선택 {picks.length}건 · {won(total)}의 귀속을 확인했습니다.
                </label>
                <button
                  className={s.primary}
                  disabled={!checked || !picks.length || !project || picks.length > 100}
                  onClick={apply}
                >
                  {busy ? "반영 중…" : "선택한 총회에 반영"}
                </button>
              </div>
            )}
            {picks.length > 100 && <p className={s.warning}>한 번에 100건까지 선택할 수 있습니다.</p>}
            {error && (
              <p role="alert" className={s.warning}>
                {error}
              </p>
            )}
          </fieldset>
          <p className={s.note}>
            {admin
              ? "프로젝트만 지정하며 상신이나 결재는 진행하지 않습니다."
              : "관리자가 선택한 문서를 일괄 분류할 수 있습니다."}
          </p>
        </>
      )}
    </section>
  );
}
