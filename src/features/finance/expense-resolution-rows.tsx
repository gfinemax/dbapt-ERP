import { memo } from "react";
import styles from "./expense-resolution-workspace.module.css";
import { isExpenseResolutionDocument, type ExpenseResolutionListItem, type ExpenseResolutionListPage } from "./expense-resolution-list";
import { expenseResolutionWorkLabel } from "./expense-resolution-insights";
import type { ReimbursementMember } from "./reimbursement-domain";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { expenseVendorName } from "./expense-resolution-name-sort";
import { getStoredAccountTitle, getResolutionSubject } from "./expense-resolution-display";

export type ResolutionSelection = { ids: string[]; checked: string[]; disabled: boolean; set: (ids: string[]) => void };

export function StageSelection({ selection, rows, label, title }: {
  selection: ResolutionSelection;
  rows: ExpenseResolutionListItem[];
  label: string;
  title: string;
}) {
  const { ids, checked, disabled, set } = selection;
  const amount = rows.reduce((sum, row) => sum + (ids.includes(row.id) ? row.totalPaymentAmount : 0), 0);
  const selectedAmount = rows.reduce((sum, row) => sum + (checked.includes(row.id) ? row.totalPaymentAmount : 0), 0);
  return <div className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
    <label className="inline-flex items-center gap-2">
      <input type="checkbox" className="size-4" aria-label={label} checked={ids.length > 0 && checked.length === ids.length}
        ref={node => { if (node) node.indeterminate = checked.length > 0 && checked.length < ids.length; }}
        disabled={disabled || !ids.length} onChange={event => set(event.target.checked ? ids : [])} />
      <span>{title} {ids.length}건 · {formatExpenseResolutionAmount(amount)}</span>
    </label>
    {checked.length > 0 && <span>선택 {checked.length}건 · {formatExpenseResolutionAmount(selectedAmount)}</span>}
  </div>;
}

const statusClasses: Record<string, string> = {
  작성중: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  승인대기: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  승인완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  반려: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  지급전: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  지급대기: "bg-[var(--color-lilac-mist)] text-[var(--color-amethyst)]",
  부분지급: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  지급완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  보류: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  정상: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  주의: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  예산초과: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  "예산항목 선택 필요": "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  대기: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  결재대기: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  첨부완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  미첨부: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  미생성: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  전표초안: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  전표확정: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  전표취소: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
};

export function Badge({ value }: { value: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses[value] ?? statusClasses.작성중}`}>
      {value}
    </span>
  );
}

export const ResolutionRows = memo(function ResolutionRows({
  visibleResolutions, selectedDetailId, actionableScope, viewer, processedScope, decisions, openDetailModal, drafts, vouchers,
}: {
  visibleResolutions: ExpenseResolutionListItem[];
  drafts?: ResolutionSelection;
  vouchers?: ResolutionSelection;
  selectedDetailId: string | null;
  actionableScope: boolean;
  viewer?: ReimbursementMember;
  processedScope: boolean;
  decisions?: ExpenseResolutionListPage["myDecisions"];
  openDetailModal: (id: string) => Promise<void>;
}) {
  return visibleResolutions.map((resolution) => {
    const selected = resolution.id === selectedDetailId;
    const voucher = vouchers?.ids.includes(resolution.id);
    const selection = voucher ? vouchers : drafts?.ids.includes(resolution.id) ? drafts : undefined;
    const checked = selection?.checked.includes(resolution.id);
    const subject = getResolutionSubject(resolution);
    const vendor = expenseVendorName(resolution) || "거래처 미입력";
    const account = resolution.operatingAccount || (resolution.expenseType === "운영비" ? getStoredAccountTitle(resolution) : "");
    const accountLabel = ["-", "미분류", "미지정", "운영비"].includes(account) ? "" : account;
    const decision = processedScope ? decisions?.[resolution.id] : undefined;
    const work = actionableScope && (isExpenseResolutionDocument(resolution) ? expenseResolutionWorkLabel(resolution, viewer) : resolution.workLabel);
    const status = !processedScope && resolution.approvalStatus === "승인완료"
      ? resolution.voucherStatus ?? (resolution.paymentStatus === "지급전" ? "승인완료" : resolution.paymentStatus)
      : resolution.approvalStatus;
    return (
      <tr className={`relative ${selected ? "bg-[var(--color-morning-tint)]" : "hover:bg-[var(--color-cloud-veil)]"}`} key={resolution.id}>
        <td className={`border-l-2 px-2 py-2.5 sm:px-3 ${drafts || vouchers ? styles.draftCell : ""} ${selected ? "border-l-[var(--color-deep-cobalt)]" : "border-l-transparent"}`}>
          {selection && <input type="checkbox" className={`relative z-10 size-4 cursor-pointer ${voucher ? "accent-teal-700" : "accent-blue-800"}`}
            aria-label={`${resolution.resolutionNo} ${voucher ? "전표 확정" : "상신"} 선택`} disabled={selection.disabled}
            checked={checked} onChange={() => selection.set(checked ? selection.checked.filter(id => id !== resolution.id) : [...selection.checked, resolution.id])} />}
          <p className="whitespace-nowrap text-xs tabular-nums">{resolution.actualExpenseDate || "—"}</p>
          <p className="truncate text-[11px] text-[var(--color-stone)]" title={resolution.resolutionNo}>{resolution.resolutionNo}</p>
        </td>
        <td className="px-2 py-2.5 sm:px-3">
          <button aria-current={selected || undefined} aria-label={`${resolution.resolutionNo} ${subject} 상세보기`} className="block w-full cursor-pointer truncate rounded text-left font-bold after:absolute after:inset-0 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-deep-cobalt)]" id={`expense-row-${resolution.id}`} onClick={() => { void openDetailModal(resolution.id); }} title={subject} type="button">
            {subject}
          </button>
          {vendor !== subject || accountLabel ? (
            <p className="mt-0.5 truncate text-xs text-[var(--color-stone)]" title={[accountLabel, vendor].filter(Boolean).join(" · ")}>
              {accountLabel && <strong>{accountLabel}</strong>}
              {accountLabel && vendor !== subject && " · "}
              {vendor !== subject && vendor}
            </p>
          ) : null}
          {voucher ? <p className="mt-0.5 text-xs font-semibold text-teal-800">승인완료 · 전표 확정 대기</p>
            : work ? <p className="mt-0.5 text-xs font-semibold text-[var(--color-deep-cobalt)]">{selection && "상신 대기 · "}<span>{work}</span></p> : null}
          {decision ? <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-[var(--color-stone)]">
            <strong className="text-[var(--color-midnight-ink)]">{decision.label}</strong>
            <time dateTime={decision.actedAt}>{new Date(decision.actedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}</time>
          </p> : null}
        </td>
        <td className="whitespace-nowrap px-2 py-2.5 text-right text-xs font-bold tabular-nums sm:px-3 sm:text-sm">{formatExpenseResolutionAmount(resolution.totalPaymentAmount)}</td>
        <td className="px-1 py-2.5 text-center">
          <span className={styles.status} data-status={status}>{status}</span>
          {processedScope && resolution.approvalStatus === "승인대기" && resolution.currentApprover ? <p className="mt-1 text-xs text-[var(--color-stone)]">{resolution.currentApprover}</p> : null}
        </td>
      </tr>
    );
  });
});
