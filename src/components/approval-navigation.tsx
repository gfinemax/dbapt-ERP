"use client";

import { createContext, useContext } from "react";
import Link from "next/link";
import { Archive, ChevronDown, FilePenLine, Inbox, ListChecks, Plus, Settings } from "lucide-react";

const ApprovalAccess = createContext<string[]>([]);
export function ApprovalProvider({ permissions, children }: { permissions: string[]; children: React.ReactNode }) {
  return <ApprovalAccess.Provider value={permissions}>{children}</ApprovalAccess.Provider>;
}

const groups = [
  ["결재 업무", [
    ["통합 결재함", "/approval/inbox", Inbox],
    ["내가 처리한 문서", "/approval/documents?scope=processed", ListChecks],
  ]],
  ["문서 관리", [
    ["내 작성문서", "/approval/documents?scope=mine", FilePenLine],
    ["전체 문서함", "/approval/documents", Archive],
  ]],
] as const;

export function ApprovalNavigation({ active, count }: { active?: string; count?: React.ReactNode }) {
  const permissions = useContext(ApprovalAccess);
  const general = permissions.some(p => ["ADMIN", "APPROVE", "PAY"].includes(p));
  const link = "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 aria-[current=page]:bg-[#eaf1f9] aria-[current=page]:text-[#23466e]";
  return <>
    <details className="mb-4" open={active === "새 기안"}>
      <summary className="flex cursor-pointer list-none items-center justify-center gap-2 rounded-lg bg-[#23466e] px-3 py-3 text-sm font-bold text-white hover:bg-[#193653]">
        <Plus size={17} />새 문서<ChevronDown size={15} />
      </summary>
      <div className="mt-1 border-l border-slate-200 pl-2">
        {(general || active === "새 기안") && <Link className={link} aria-current={active === "새 기안" ? "page" : undefined} href="/approval/new">새 기안</Link>}
        {(general || permissions.includes("EXPENSE_EDIT")) && <Link className={link} href="/finance/expense-entry">지출결의서 작성</Link>}
        <Link className={link} href="/finance/expenses/small">소액지출 등록·보완</Link>
      </div>
    </details>
    {groups.map(([title, items]) => <div key={title} className="space-y-1 pb-4">
      <p className="px-3 py-1 text-xs font-semibold text-slate-500">{title}</p>
      {items.map(([label, href, Icon]) => <Link key={href} className={link} href={href}
        aria-current={active === label || (active === "기안 목록" && label === "전체 문서함") ? "page" : undefined}>
        <Icon size={16} />{label}
        {label === "통합 결재함" && !!count && <span className="ml-auto rounded-full bg-[#23466e] px-2 text-xs leading-5 text-white">{count}</span>}
      </Link>)}
    </div>)}
    {permissions.includes("ADMIN") && <div className="border-t border-slate-200 pt-3">
      <Link className={link} aria-current={active === "결재 설정" ? "page" : undefined} href="/basic-info/approval"><Settings size={16}/>결재 설정</Link>
    </div>}
  </>;
}
