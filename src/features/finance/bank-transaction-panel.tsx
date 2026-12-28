"use client";

import { ChartColumn, ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  label: string;
  variant?: "compact" | "summary";
};

export function BankTransactionPanel({ label, children, variant = "compact" }: Props) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const isSummary = variant === "summary";

  return (
    <>
      <button
        aria-controls={id}
        aria-expanded={expanded}
        className={`flex min-h-10 cursor-pointer items-center justify-between text-sm font-semibold ${isSummary
          ? "gap-1 rounded-lg border bg-white px-2 hover:bg-[var(--color-cloud-veil)] @lg:gap-2 @lg:px-3"
          : "w-full @min-[60rem]:hidden"}`}
        onClick={() => setExpanded(!expanded)}
        type="button"
      >
        {isSummary && <ChartColumn aria-hidden="true" className="hidden size-4 text-[var(--color-deep-cobalt)] @lg:block" />}
        {label}
        <ChevronDown aria-hidden="true" className={`size-4 ${expanded ? "rotate-180" : ""}`} />
      </button>
      <div
        className={isSummary ? "order-last basis-full" : expanded ? undefined : "@max-[60rem]:hidden"}
        hidden={isSummary && !expanded}
        id={id}
      >
        {children}
      </div>
    </>
  );
}
