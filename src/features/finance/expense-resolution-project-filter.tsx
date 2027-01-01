import { useRef, useState } from "react";
import { listExpenseProjectNames } from "@/app/finance/expense-resolutions/project-names";
import { projectNameOptions } from "./expense-resolution-options";
import type { ExpenseResolutionListItem } from "./expense-resolution-list";
import styles from "./expense-resolution-workspace.module.css";

// Project names are trimmed. Reserve a space for "all" so "" can select unassigned rows.
const allProjects = " ";

export function ResolutionProjectFilter({ rows, value, disabled, onChange }: {
  rows: ExpenseResolutionListItem[];
  value?: string;
  disabled: boolean;
  onChange: (project?: string) => void;
}) {
  const [saved, setSaved] = useState<string[] | null>([]);
  const requested = useRef(false);
  function loadNames() {
    if (requested.current) return;
    requested.current = true;
    listExpenseProjectNames().then(setSaved, () => {
      requested.current = false;
      setSaved(null);
    });
  }

  const names = new Set([...projectNameOptions, ...saved ?? []]);
  for (const row of rows) {
    const name = row.projectName?.trim();
    if (name) names.add(name);
  }
  if (value) names.add(value);
  return <>
    <select aria-label="프로젝트 필터" className={styles.projectFilter} disabled={disabled}
      onFocus={loadNames} onPointerEnter={loadNames} value={value ?? allProjects}
      title={value === undefined ? "전체 프로젝트" : value || "프로젝트 미지정"}
      onChange={event => onChange(event.target.value === allProjects ? undefined : event.target.value)}>
      <option value={allProjects}>전체 프로젝트</option>
      <option value="">프로젝트 미지정</option>
      {[...names].map(name => <option key={name}>{name}</option>)}
    </select>
    {!saved && <span role="status" className="text-xs text-amber-800">저장된 프로젝트를 불러오지 못했습니다. 검색창에 프로젝트명을 입력해 주세요.</span>}
  </>;
}
