import Link from "next/link";
import type { ReactNode } from "react";

type FinancePageHeaderProps = {
  breadcrumb: ReactNode;
  children?: ReactNode;
  title: string;
};

export function FinancePageHeader({ breadcrumb, children, title }: FinancePageHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="mr-auto">
        <p className="hidden text-xs font-semibold text-[var(--color-stone)] @lg:block">{breadcrumb}</p>
        <h1 className="text-lg font-bold @min-[21rem]:text-xl @lg:text-2xl">{title}</h1>
      </div>
      {children}
    </header>
  );
}

export type FinanceStatusTab = {
  active: boolean;
  count?: number;
  href: string;
  label: string;
};

export function FinanceStatusTabs({ items, label }: { items: FinanceStatusTab[]; label: string }) {
  return (
    <nav aria-label={label} className="overflow-x-auto rounded-t-xl border-b border-[var(--color-soft-border)] bg-white">
      <div className="flex min-w-max items-center px-3 @max-[35rem]:min-w-full @max-[35rem]:justify-between @max-[35rem]:px-1">
        {items.map((item) => (
          <Link
            aria-current={item.active ? "page" : undefined}
            className={`flex min-h-11 items-center gap-1.5 border-b-2 px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-deep-cobalt)] @max-[35rem]:flex-1 @max-[35rem]:flex-col @max-[35rem]:gap-1 @max-[35rem]:px-0 @max-[35rem]:py-2 @max-[35rem]:text-xs ${item.active ? "border-[var(--color-deep-cobalt)] text-[var(--color-deep-cobalt)]" : "border-transparent text-[var(--color-stone)] hover:text-[var(--color-midnight-ink)]"}`}
            href={item.href}
            key={item.label}
          >
            <span>{item.label}</span>
            <span className={`rounded-full px-1.5 py-0.5 text-[11px] ${item.active ? "bg-[var(--color-morning-tint)]" : "bg-[var(--color-cloud-veil)]"}`}>
              {item.count?.toLocaleString("ko-KR") ?? "—"}
            </span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function FinanceToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="border-b bg-white px-3 py-2 @min-[60rem]:py-2.5">
      {children}
    </div>
  );
}

export function FinanceDataTable({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="@min-[60rem]:max-h-[65vh] @min-[60rem]:overflow-auto">
      <table aria-label={label} className="w-full table-fixed text-left text-sm @max-[60rem]:block">{children}</table>
    </div>
  );
}

type FinancePaginationProps = {
  compact?: boolean;
  hrefForPage: (page: number) => string;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
};

export function FinancePagination({ compact = false, hrefForPage, page, pageSize, totalCount, totalPages }: FinancePaginationProps) {
  const from = totalCount ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, totalCount);
  const linkClass = compact
    ? "rounded-md border border-[var(--color-soft-border)] bg-white px-2.5 py-1.5 text-xs font-semibold"
    : "rounded-lg border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm font-semibold";
  const disabledClass = `${linkClass} pointer-events-none text-[var(--color-stone)] opacity-40`;

  return (
    <nav aria-label="거래내역 페이지 이동" className={`flex items-center justify-between gap-2 ${compact ? "text-xs" : "text-sm"}`}>
      {page > 1 ? <Link className={linkClass} href={hrefForPage(page - 1)}>이전</Link> : <span className={disabledClass}>이전</span>}
      <span className="whitespace-nowrap font-semibold text-[var(--color-stone)]">
        {totalCount ? `${from}–${to}건 · ${page}/${totalPages}` : "표시할 거래 없음"}
      </span>
      {page < totalPages ? <Link className={linkClass} href={hrefForPage(page + 1)}>다음</Link> : <span className={disabledClass}>다음</span>}
    </nav>
  );
}
