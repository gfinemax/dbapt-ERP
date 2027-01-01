import { salaryDetail, selectSalaryRecipient } from "./expense-salary";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { ResolutionFormState } from "./expense-resolution-types";

export default function SalaryField({ form, options, replace }: {
  form: ResolutionFormState; options: ExpenseResolutionFormOptions; replace: (form: ResolutionFormState) => void;
}) {
  const name = form.accountAllocations[0].salaryRecipientName ?? "";
  const people = options.salaryRecipients ?? [];
  const selected = salaryDetail(options, name, form.budgetPeriod);
  return <div id="expense-budget-link" className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
    <label className="grid gap-1 font-bold">급여 지급 대상자
      <select className="h-10 min-w-0 rounded-lg border bg-white px-2" aria-label="급여 지급 대상자"
        disabled={!people.length} value={selected?.id === form.expenseDetailId ? name : ""}
        onChange={event => replace(selectSalaryRecipient(form, options, event.target.value))}>
        <option value="">미확인 · 급여로 임시저장</option>
        {people.map((person, i) => {
          const detail = salaryDetail(options, person.name, form.budgetPeriod);
          return <option key={i} value={person.name} disabled={!detail}>
            {person.name} {person.title} · {detail?.name ?? "귀속 기준 확인 필요"}
          </option>;
        })}
      </select>
    </label>
    <p role="status" className="text-xs text-slate-700">{!people.length ? "급여대장 권한과 지급 대상자 등록을 확인해 주세요."
      : selected && selected.id === form.expenseDetailId ? "급여 · " + form.budgetPeriod + " · " + selected.budgetItem.replaceAll(">", " › ")
      : "대상자를 선택하면 해당 월의 직책별 예산이 연결됩니다."}</p>
  </div>;
}
