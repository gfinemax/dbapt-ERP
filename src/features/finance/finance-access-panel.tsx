import { ErpShell } from "@/components/erp-shell";
import { ReimbursementLogin } from "./reimbursement-login";
import { financeFailure, FinanceAccessError } from "./finance-access-error";
import { RetryRead } from "./retry-read";

export function FinanceAccessPanel({ error, title, userLabel, section = "회계·자금", workspace = "거래·대사" }: {
  error: unknown;
  title: string;
  userLabel?: string;
  section?: string;
  workspace?: string;
}) {
  const failure = financeFailure(error);
  return (
    <ErpShell userLabel={userLabel} activeDetailLabel={title} activeLabel={section} activeWorkspaceLabel={workspace}>
      {failure === "AUTH_REQUIRED" ? (
        <ReimbursementLogin
          title={title}
          description="본인 계정으로 로그인해 주세요. 로그인하면 선택한 조회 조건으로 다시 불러옵니다."
          error="정산 업무 로그인이 필요합니다."
        />
      ) : (
        <section role="alert" className="mx-auto max-w-xl space-y-4 rounded-2xl border bg-white p-6">
          <h1 className="text-xl font-bold">{title}</h1>
          {failure === "FORBIDDEN" && error instanceof FinanceAccessError
            ? <p>{error.message} 관리자에게 권한을 확인해 주세요.</p>
            : <p>자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>}
          <RetryRead />
        </section>
      )}
    </ErpShell>
  );
}
