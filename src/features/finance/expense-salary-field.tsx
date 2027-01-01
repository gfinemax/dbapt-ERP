import { salaryDetail, salaryName, selectSalaryRecipient } from "./expense-salary";
import type { ExpenseResolutionFormOptions } from "./expense-resolution-form-options";
import type { ResolutionFormState } from "./expense-resolution-types";

export default function SalaryField({ form, options, replace }: {
  form: ResolutionFormState; options: ExpenseResolutionFormOptions; replace: (form: ResolutionFormState) => void;
}) {
  const name = form.accountAllocations[0].salaryRecipientName ?? "";
  const people = options.salaryRecipients ?? [];
  const selected = salaryDetail(options, name, form.budgetPeriod);
  const named = salaryName(form.subject, people);
  return <div id="expense-budget-link" className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
    <label className="grid gap-1 font-bold">급여 지급 대상자
      <select className="h-10 min-w-0 rounded-lg border bg-white px-2" aria-label="급여 지급 대상자"
        disabled={!people.length} value={selected?.id === form.expenseDetailId ? name : ""}
        onChange={event => replace(selectSalaryRecipient(form, options, event.target.value, !event.target.value))}>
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
      : named && name && named !== name ? "건명과 지급 대상자가 다릅니다. 이름을 확인해 주세요."
      : selected && selected.id === form.expenseDetailId ? "급여 · " + form.budgetPeriod + " · " + selected.budgetItem.replaceAll(">", " › ")
      : named && !form.accountAllocations[0].salaryRecipientDeferred ? named + "님의 귀속월과 급여 예산 연결 기준을 확인해 주세요."
      : "건명에 이름과 급여를 입력하거나 지급 대상자를 선택하세요."}</p>
  </div>;
}
