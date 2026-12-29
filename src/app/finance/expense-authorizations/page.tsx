import { ErpShell } from "@/components/erp-shell";
import {
  expenseDb,
  requireExpenseActor,
} from "@/features/finance/expense-authorization";
import { listExpenseResolutionsFromSupabase } from "@/features/finance/expense-resolution-repository";
import { ExpenseAuthorizationPage } from "@/features/finance/expense-authorization-page";
import { ReimbursementLogin } from "@/features/finance/reimbursement-login";
import { BankDraftSubmissionPreparation, type BankDraftPreparation } from "@/features/finance/bank-draft-submission-preparation";
import { canPrepareBankDraftSubmissions } from "@/features/finance/bank-draft-submission";
import { isIsoDay, seoulToday } from "@/features/approval/approval-effective-policy";
import { normalizeFinanceMonth } from "@/features/finance/expense-resolution-list";
import { prepareBankDraftSubmissionsAction } from "./submission-preparation-actions";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; from?: string; through?: string; month?: string }> }) {
  const query = await searchParams;
  let actor;
  try {
    actor = await requireExpenseActor("MANAGE");
  } catch (error) {
    return (
      <ReimbursementLogin
        title="작성자·결재선 계정 연결"
        description="관리자 계정으로 로그인해줘."
        error={
          error instanceof Error ? error.message : "권한 확인이 필요합니다."
        }
      />
    );
  }
  let records: Awaited<ReturnType<typeof listExpenseResolutionsFromSupabase>> =
    [];
  let members: {
    user_id: string;
    display_name: string;
    permissions: string[];
  }[] = [];
  let message = "";
  const canPrepare = canPrepareBankDraftSubmissions(actor) && !query.id;
  const today = seoulToday();
  const currentMonth = today.slice(0, 7);
  const requestedMonth = normalizeFinanceMonth(query.month);
  const month = requestedMonth && requestedMonth < currentMonth ? requestedMonth : currentMonth;
  const [yearNumber, monthNumber] = month.split("-").map(Number);
  const hasExplicitRange = isIsoDay(query.from ?? "") && isIsoDay(query.through ?? "");
  const initialRange = {
    from: hasExplicitRange ? query.from! : `${month}-01`,
    through: hasExplicitRange ? query.through! : month === currentMonth ? today : new Date(Date.UTC(yearNumber, monthNumber, 0)).toISOString().slice(0, 10),
  };
  const preparation: Promise<BankDraftPreparation | undefined> = canPrepare && (hasExplicitRange || requestedMonth)
    ? prepareBankDraftSubmissionsAction(initialRange).catch((error: unknown) => {
        console.warn("[expense-authorization] Could not load the initial preparation", error);
        return undefined;
      })
    : Promise.resolve(undefined);
  try {
    records = (await listExpenseResolutionsFromSupabase(actor)) ?? [];
    const { data, error } = await expenseDb()
      .schema("finance")
      .from("reimbursement_members")
      .select("user_id,display_name,permissions")
      .eq("organization_id", actor.organization_id)
      .eq("active", true)
      .order("display_name");
    if (error)
      throw new Error("같은 조합의 사용자 목록을 불러오지 못했습니다.");
    members = data ?? [];
  } catch (error) {
    message =
      error instanceof Error ? error.message : "자료를 불러오지 못했습니다.";
  }
  const initialResult = await preparation;
  const content = message ? (
    <p role="alert">{message}</p>
  ) : (
    <ExpenseAuthorizationPage records={records ?? []} members={members} initialId={query.id} />
  );
  return (
    <ErpShell
      activeLabel="회계·자금"
      activeWorkspaceLabel="전표·증빙"
      activeDetailLabel="지출결의서 관리"
      userLabel={actor.display_name}
    >
      <div className="mx-auto max-w-5xl p-5">
        {canPrepare ? <BankDraftSubmissionPreparation key={`${initialRange.from}:${initialRange.through}`} initialRange={initialRange} initialResult={initialResult} /> : null}
        {content}
      </div>
    </ErpShell>
  );
}
