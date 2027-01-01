import { memo } from "react";
import styles from "./expense-resolution-workspace.module.css";
import { isExpenseResolutionDocument, type ExpenseResolutionListItem, type ExpenseResolutionListPage } from "./expense-resolution-list";
import { expenseResolutionWorkLabel } from "./expense-resolution-insights";
import type { ReimbursementMember } from "./reimbursement-domain";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import { expenseVendorName } from "./expense-resolution-name-sort";
import { getStoredAccountTitle, getResolutionSubject } from "./expense-resolution-display";

export type ResolutionSelection = { ids: string[]; checked: string[]; disabled: boolean; set: (ids: string[]) => void };

export function Badge({ value }: { value: string }) {
  return <span className={styles.badge} data-badge={value}>{value}</span>;
}

export const ResolutionRows = memo(function ResolutionRows({
  visibleResolutions, selectedDetailId, actionableScope, viewer, processedScope, decisions, accounting, openDetailModal, drafts,
}: {
  visibleResolutions: ExpenseResolutionListItem[];
  drafts?: ResolutionSelection;
  selectedDetailId: string | null;
  actionableScope: boolean;
  viewer?: ReimbursementMember;
  processedScope: boolean;
  accounting?: ExpenseResolutionListPage["accountingLabels"];
  decisions?: ExpenseResolutionListPage["myDecisions"];
  openDetailModal: (id: string) => Promise<void>;
}) {
  return visibleResolutions.map((resolution) => {
    const selected = resolution.id === selectedDetailId;
    const selection = drafts?.ids.includes(resolution.id) ? drafts : undefined;
    const checked = selection?.checked.includes(resolution.id);
    const subject = getResolutionSubject(resolution);
    const project = resolution.projectName?.trim() || "";
    const sameProject = project === subject;
    const vendor = expenseVendorName(resolution) || "거래처 미입력";
    const account = resolution.operatingAccount || (resolution.expenseType === "운영비" ? getStoredAccountTitle(resolution) : "");
    const accountLabel = ["-", "미분류", "미지정", "운영비"].includes(account) ? "" : account;
    const decision = processedScope ? decisions?.[resolution.id] : undefined;
    const work = actionableScope && (isExpenseResolutionDocument(resolution) ? expenseResolutionWorkLabel(resolution, viewer) : resolution.workLabel);
    const status = resolution.approvalStatus;
    const paid = resolution.paymentStatus === "지급완료";
    const followUp = status !== "승인완료" ? undefined
      : !paid ? (resolution.paymentStatus !== "지급전" && resolution.paymentStatus)
      : accounting && (resolution.voucherStatus === "전표확정" || resolution.voucherStatus === "전표취소"
        ? resolution.voucherStatus : accounting[resolution.id] ?? "회계 검토");
    return (
      <tr className={`relative ${selected ? "bg-[var(--color-morning-tint)]" : "hover:bg-[var(--color-cloud-veil)]"}`} key={resolution.id}>
        <td className={`border-l-2 px-2 py-2.5 sm:px-3 ${drafts ? styles.draftCell : ""} ${selected ? "border-l-[var(--color-deep-cobalt)]" : "border-l-transparent"}`}>
          {selection && <input type="checkbox" className={`relative z-10 size-4 cursor-pointer accent-blue-800`}
            aria-label={`${resolution.resolutionNo} 상신 선택`} disabled={selection.disabled}
            checked={checked} onChange={() => selection.set(checked ? selection.checked.filter(id => id !== resolution.id) : [...selection.checked, resolution.id])} />}
          <p className="whitespace-nowrap text-xs tabular-nums">{resolution.actualExpenseDate || "—"}</p>
          <p className="truncate text-[11px] text-[var(--color-stone)]" title={resolution.resolutionNo}>{resolution.resolutionNo}</p>
        </td>
        <td className="px-2 py-2.5 sm:px-3">
          <button aria-current={selected || undefined} aria-label={`${resolution.resolutionNo} ${subject} 상세보기`} className="block w-full cursor-pointer truncate rounded text-left font-bold after:absolute after:inset-0 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-deep-cobalt)]" id={`expense-row-${resolution.id}`} onClick={() => { void openDetailModal(resolution.id); }}
            title={[subject, !sameProject && (project || "프로젝트 미지정"), vendor !== subject && vendor].filter(Boolean).join(" · ")} type="button">
            {subject}
          </button>
          {vendor !== subject || accountLabel || !sameProject ? (
            <p className={styles.rowMeta} title={[accountLabel, !sameProject && project, vendor !== subject && vendor].filter(Boolean).join(" · ")}>
              {accountLabel && <strong>{accountLabel}</strong>}
              {!sameProject && <span className={styles.inlineProject}>{project || "프로젝트 미지정"}</span>}
              {vendor !== subject && <span>{vendor}</span>}
            </p>
          ) : null}
          {work ? <p className="mt-0.5 text-xs font-semibold text-[var(--color-deep-cobalt)]">{selection && "상신 대기 · "}<span>{work}</span></p> : null}
          {decision ? <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-[var(--color-stone)]">
            <strong className="text-[var(--color-midnight-ink)]">{decision.label}</strong>
            <time dateTime={decision.actedAt}>{new Date(decision.actedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}</time>
          </p> : null}
        </td>
        <td className={styles.projectColumn} title={project || "프로젝트 미지정"}>
          {sameProject ? <span aria-label="건명과 동일">—</span> : project || "미지정"}
        </td>
        <td className="whitespace-nowrap px-2 py-2.5 text-right text-xs font-bold tabular-nums sm:px-3 sm:text-sm">{formatExpenseResolutionAmount(resolution.totalPaymentAmount)}
          {followUp && <p className={styles.followUp} data-status={followUp}>{followUp}</p>}
        </td>
        <td className="px-1 py-2.5 text-center">
          <span className={styles.status} data-status={status}>{status === "승인완료" ? "결재완료" : status === "승인대기" ? "결재진행" : status}</span>
          {resolution.expenseKind === "BANK_POST_APPROVAL" && resolution.approvalStatus !== "승인완료" &&
            <p className="mt-1 text-xs text-slate-600">{resolution.approvalStatus === "반려" ? "사후검토 필요" : "선출금"}</p>}
          {processedScope && resolution.approvalStatus === "승인대기" && resolution.currentApprover ? <p className="mt-1 text-xs text-[var(--color-stone)]">{resolution.currentApprover}</p> : null}
        </td>
      </tr>
    );
  });
});
