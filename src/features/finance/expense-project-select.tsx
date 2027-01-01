"use client";

import { useEffect, useId, useState } from "react";
import { listExpenseProjectNames } from "@/app/finance/expense-resolutions/project-names";
import { normalizeExpenseProjectName, projectNameOptions } from "./expense-resolution-options";
import { projectFundingSource, standardProject } from "./expense-project";

export function ExpenseProjectSelect({ id, className, placeholder, value, onChange, year }: {
  year: string;
  id?: string;
  className: string;
  placeholder: string;
  value: string;
  onChange: (name: string) => void;
}) {
  const [saved, setSaved] = useState<string[] | null>([]);
  const [adding, setAdding] = useState(false);
  const [original, setOriginal] = useState<string | null>(null);
  const fieldId = useId();
  const editing = original !== null;
  useEffect(() => {
    listExpenseProjectNames().then(setSaved, () => setSaved(null));
  }, []);

  const options = new Set([...projectNameOptions(year), ...saved ?? []]);
  const source = year === "2026" && value.trim() && projectFundingSource({ projectName: value, createdAt: year });
  if (value && !adding) options.add(value);
  // A blank space cannot be a normalized project name.
  const create = " ";
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <label htmlFor={id ?? fieldId}>프로젝트/사업과제</label>
      {!adding && (editing || value) && <button type="button" className="text-xs font-semibold text-blue-800 underline"
        onClick={() => {
          if (editing) {
            onChange(original);
            setOriginal(null);
          } else setOriginal(value);
        }}>{editing ? "수정 취소" : "프로젝트명 수정"}</button>}
    </div>
    {!editing && <select id={id ?? fieldId} className={className} value={adding ? create : value} onChange={event => {
        const name = event.target.value;
        setAdding(name === create);
        onChange(name === create ? "" : name);
      }}>
        <option value="">{saved ? placeholder : "목록 조회 실패 · 직접 입력 가능"}</option>
        <option value={create}>＋ 새 프로젝트 추가</option>
        {[...options].map(name => <option key={name}>{name}</option>)}
      </select>}
    {(adding || editing) && <input autoFocus id={editing ? id ?? fieldId : undefined} className={className}
      aria-label={editing ? "수정할 프로젝트명" : "새 프로젝트명"} maxLength={100}
      placeholder={editing ? "프로젝트명 입력" : "새 프로젝트명 입력 · 저장 후 목록에 추가"}
      defaultValue={original ?? ""} onChange={event => onChange(event.target.value)}
      onBlur={event => {
        const name = normalizeExpenseProjectName(event.target.value);
        event.target.value = standardProject(name, year) || name;
        onChange(event.target.value);
      }} />}
    {source && <p className="mt-1 text-xs font-semibold text-slate-700" aria-live="polite">프로젝트 재원 · {source}</p>}
    {editing && <p className="mt-1 text-xs font-normal text-slate-600">저장하는 결의서에만 적용됩니다.</p>}
  </div>;
}
