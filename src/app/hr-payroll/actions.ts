"use server";

import { revalidatePath } from "next/cache";
import { checkNotice } from "@/features/hr-payroll/settlement";
import { payrollContext, readPayroll } from "@/features/hr-payroll/payroll-repository";
import { classify, draftCheck, type Command, type Result } from "@/features/hr-payroll/hr-payroll-data";

export async function payrollAction(year: number, revision: number, input: Command): Promise<Result> {
  const fail = (message: string) => ({ ok: false, message });
  try {
    const context = await payrollContext();
    if (!Number.isInteger(year) || year < 2000 || year > 2099 || !Number.isSafeInteger(revision)
      || !input || typeof input.op !== "string" || JSON.stringify(input).length > 12000) return fail("입력값을 확인해 주세요.");
    if (input.op==="notice") {
      const issue=checkNotice(input);
      if(issue || !input.month.startsWith(year+"-")) return fail(issue || "귀속연도를 확인하세요.");
    }
    if (input.op === "match" || input.op === "review" || input.op === "draft" || input.op === "unmatch" || input.op==="remit") {
      const data = await readPayroll(context, year);
      const bank = data.bank.find(s => s.id === input.id);
      if (!bank || bank.stamp !== input.stamp || data.revision !== revision) return fail("자료가 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
      if (input.op !== "unmatch" && classify(bank, data.people).loan) return fail("차입금 상환은 급여에 연결할 수 없습니다.");
      if (input.op === "draft") {
        const issue = draftCheck(data, bank);
        if (issue) return fail(issue);
        const { savePayrollDraft } = await import("@/features/hr-payroll/payroll-draft");
        const result = await savePayrollDraft(context, year, data, bank);
        if (result.ok) {
          revalidatePath("/hr-payroll");
          revalidatePath("/finance/expense-resolutions");
        }
        return result;
      }
    }
    const { error } = await context.db.rpc("payroll_change", { ...context.args, p_revision: revision, p_input: input });
    if (error) {
      if (error.code === "23505") return fail("이미 등록된 임직원, 귀속월 또는 지급 회차입니다.");
      return fail(error.code === "P0001" ? error.message : "입력 금액, 공제액, 귀속월과 필수 항목을 확인해 주세요.");
    }
    revalidatePath("/hr-payroll");
    return { ok: true, message: "급여대장에 저장했습니다." };
  } catch {
    return fail("처리 결과를 확인하지 못했습니다. 권한과 최신 내역을 확인해 주세요.");
  }
}
