"use client";

import Link from "next/link";
import { Suspense, use, useEffect } from "react";

const tabs = [["all", "전체"], ["general", "기안"], ["expense", "지출결의"], ["small", "소액지출"]];
export type Counts = Record<string, number | null>;

export function InboxCount({ counts, name }: { counts: Counts | Promise<Counts>; name: string }) {
  const result = "then" in counts ? use(counts as Promise<Counts>) : counts as Counts;
  return <span className="tabular-nums">{result[name] ?? "—"}</span>;
}

export function InboxTabs({ type, counts, preference, expense }: {
  type: string; counts: Counts | Promise<Counts>; preference: string; expense: string;
}) {
  useEffect(() => {
    document.cookie = preference + "=" + encodeURIComponent(type + "|" + expense) + "; Path=/approval/inbox; SameSite=Lax";
  }, [preference, type, expense]);
  return <nav aria-label="결재 유형" className="flex gap-4 overflow-x-auto border-t border-slate-100 sm:gap-7">
    {tabs.map(([key, label]) => (
      <Link key={key} prefetch={false} aria-current={type === key ? "page" : undefined}
        className={"flex shrink-0 items-center gap-1.5 border-b-2 py-3 text-sm font-semibold " +
          (type === key ? "border-[#23466e] text-[#23466e]" : "border-transparent text-slate-500 hover:text-slate-900")}
        href={"/approval/inbox?type=" + key + (key === "expense" ? expense : "")}>
        {label}<span className={"rounded-full px-2 text-xs leading-5 " + (type === key ? "bg-[#23466e] text-white" : "bg-slate-100 text-slate-600")}>
          <Suspense fallback="…"><InboxCount counts={counts} name={key}/></Suspense>
        </span>
      </Link>
    ))}
  </nav>;
}
