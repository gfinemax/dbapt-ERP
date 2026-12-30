"use client";

import { useEffect, useState } from "react";
import { listExpenseProjectNames } from "@/app/finance/expense-resolutions/project-names";
import { normalizeExpenseProjectName, projectNameOptions } from "./expense-resolution-options";

export function ExpenseProjectSelect({ id, className, placeholder, value, onChange }: {
  id?: string;
  className: string;
  placeholder: string;
  value: string;
  onChange: (name: string) => void;
}) {
  const [saved, setSaved] = useState<string[] | null>([]);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    listExpenseProjectNames().then(setSaved, () => setSaved(null));
  }, []);

  const options = new Set([...projectNameOptions, ...saved ?? []]);
  if (value && !adding) options.add(value);
  // A blank space cannot be a normalized project name.
  const create = " ";
  return <div className="min-w-0">
    <label>프로젝트/사업과제
      <select id={id} className={className} value={adding ? create : value} onChange={event => {
        const name = event.target.value;
        setAdding(name === create);
        onChange(name === create ? "" : name);
      }}>
        <option value="">{saved ? placeholder : "목록 조회 실패 · 직접 입력 가능"}</option>
        <option value={create}>＋ 새 프로젝트 추가</option>
        {[...options].map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    {adding && <input autoFocus className={className} aria-label="새 프로젝트명" maxLength={100}
      placeholder="새 프로젝트명 입력 · 저장 후 목록에 추가"
      value={value} onChange={event => onChange(event.target.value)}
      onBlur={() => onChange(normalizeExpenseProjectName(value))} />}
  </div>;
}
