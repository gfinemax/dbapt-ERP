import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { DraftGroup } from "@/app/finance/expense-resolutions/draft-preview";
import { parseBankDraftSupplement, salaryReasons, type BankDraftSupplement } from "./bank-draft-supplement";
import type { BankDraftPreparationSelection } from "./bank-draft-submission";
import { expenseResolutionHref } from "./expense-entry";
import { formatExpenseResolutionAmount as money } from "./expense-resolution-data";
import { approvalSkipReasons } from "./expense-resolution-options";
import { ExpenseProjectSelect } from "./expense-project-select";

export type SupplementRequest = {
  group: DraftGroup;
  expected: BankDraftPreparationSelection[];
  fields: BankDraftSupplement;
};

export function DraftSupplementForm({ group, onSave }: {
  group: DraftGroup;
  onSave: (request: SupplementRequest) => void;
}) {
  const rows = group.supplements;
  const payroll = rows.every(row => row.salary);
  const autofill = payroll && group.fillReasons !== false;
  const [ids, setIds] = useState<string[]>(() => autofill ? rows.map(row => row.id) : []);
  const [fields, setFields] = useState<BankDraftSupplement>({
    projectName: "",
    approvalSkipReason: "",
    postApprovalReason: group.fillReasons === false ? "" : "통장 출금내역을 확인하여 사후결의함.",
    missingEvidenceReason: group.fillReasons === false ? "" : "영수증 대신 연결된 통장 출금내역을 대체증빙으로 사용함.",
    ...(autofill ? salaryReasons : {}),
  });
  const selected = rows.filter(row => ids.includes(row.id));
  const all = selected.length === rows.length;
  const office = selected.length > 0 && selected.every(row => row.office);
  const [edited, setEdited] = useState(false);
  const year = group.range.from.slice(0, 4);
  const suggested = selected[0]?.project;
  const projectName = office ? year + "년 일반운영" : suggested && selected.every(row => row.project === suggested) ? suggested : "";
  const targets = selected.length ? selected : rows;
  const keepSkip = payroll && targets.every(row => row.salary?.hasSkip);
  const keepPost = payroll && targets.every(row => row.salary?.hasPost);
  const applied = payroll ? {
    ...fields, projectName: year + "년 일반운영",
    approvalSkipReason: keepSkip ? salaryReasons.approvalSkipReason : fields.approvalSkipReason,
    postApprovalReason: keepPost ? salaryReasons.postApprovalReason : fields.postApprovalReason,
  } : edited ? fields : { ...fields, projectName, approvalSkipReason: office ? "승인 예산 내 일상 지출" : "" };
  const values = parseBankDraftSupplement(applied);
  const control = "mt-1 block w-full rounded-md border border-amber-300 bg-white px-2 py-2 text-slate-900";
  return <details open className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
    <summary className="cursor-pointer font-bold">{payroll ? autofill ? "급여 사유 자동 입력" : "급여 사유 보완" : "필수 항목 일괄 보완"} · {rows.length}건</summary>
    <p className="my-2">{payroll
      ? "급여 이체 내역을 대체증빙으로 사용할 문서와 사유를 확인하세요. 빈 항목만 저장합니다."
      : "같은 프로젝트와 사유가 적용되는 문서만 선택하세요. 자동 입력된 사유를 확인하고 필요하면 수정하세요. 영수증이 있다면 개별 수정에서 첨부하세요."}</p>
    <label className="flex items-center gap-2 font-semibold">
      <input type="checkbox" checked={all} onChange={() => setIds(all ? [] : rows.map(row => row.id))} />
      {payroll ? "급여 보완 대상 전체 선택" : "보완 대상 전체 선택"}
    </label>
    <ul className="my-2 max-h-44 divide-y divide-amber-200 overflow-y-auto rounded-md bg-white px-2">
      {rows.map(row => <li key={row.id} className="flex items-center gap-2 py-2">
        <input type="checkbox" checked={ids.includes(row.id)} aria-label={row.number + " 보완 선택"}
          onChange={() => setIds(current => current.includes(row.id) ? current.filter(id => id !== row.id) : [...current, row.id])} />
        <span className="min-w-0 flex-1 break-all">{row.number} {row.subject}</span>
        <span className="tabular-nums">{money(row.amount)}</span>
        <a className="text-blue-800 underline" target="_blank" rel="noopener noreferrer"
          href={expenseResolutionHref({ resolutionId: row.id, mode: "edit" })}>개별 수정</a>
      </li>)}
    </ul>
    <div className="grid gap-2 sm:grid-cols-2">
      {payroll ? <label>프로젝트/사업과제<input className={control} readOnly value={applied.projectName} /></label>
        : <ExpenseProjectSelect year={year} className={control} placeholder="프로젝트 선택" value={applied.projectName}
          onChange={projectName => { setEdited(true); setFields({ ...applied, projectName }); }} />}
      {keepSkip ? <p>기안 생략 사유 · 기존 입력 유지</p> : <label>기안 생략 사유
        <select className={control} value={applied.approvalSkipReason} onChange={e => { setEdited(true); setFields({ ...(payroll ? fields : applied), approvalSkipReason: e.target.value }); }}>
          <option value="">근거 선택</option>
          {approvalSkipReasons.map(reason => <option key={reason}>{reason}</option>)}
        </select>
      </label>}
      {keepPost ? <p>사후결의 사유 · 기존 입력 유지</p> : <label>사후결의 사유
        <textarea className={control} maxLength={500} value={fields.postApprovalReason} placeholder="지출 후 결의를 올리는 경위"
          onChange={e => setFields({ ...fields, postApprovalReason: e.target.value })} />
      </label>}
      <label>증빙 미첨부 사유
        <textarea className={control} maxLength={500} value={fields.missingEvidenceReason} placeholder="영수증을 첨부하지 못한 이유"
          onChange={e => setFields({ ...fields, missingEvidenceReason: e.target.value })} />
      </label>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span>선택 {selected.length}건 · {money(selected.reduce((sum, row) => sum + row.amount, 0))}</span>
      <Button type="button" disabled={!values || !selected.length || selected.length > 500}
        onClick={() => values && onSave({ group, fields: values, expected: selected.map(({ id, version, updatedAt, referenceDate }) =>
          ({ id, version, updatedAt, referenceDate })) })}>보완 저장 및 재검증</Button>
    </div>
    <p className="mt-1 text-xs">{selected.length > 500 ? "한 번에 최대 500건까지 선택하세요." : "저장 후 상신 대상을 다시 확인하고 별도로 상신합니다."}</p>
  </details>;
}
