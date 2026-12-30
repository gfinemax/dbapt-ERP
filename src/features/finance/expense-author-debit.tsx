"use client";

import { useEffect, useState } from "react";
import type { DraftDebitInput, previewDraftDebit } from "@/app/finance/expense-resolutions/debit-preview";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import type { ReimbursementMember } from "./reimbursement-domain";

type Loader = typeof previewDraftDebit;
type Result = Awaited<ReturnType<Loader>>;

export default function DebitPreview({args}: {args: Parameters<typeof authorDebitPreview>}) {
  return authorDebitPreview(...args);
}

export function authorDebitPreview(
  load: Loader | undefined, viewer: ReimbursementMember | undefined,
  draft: ManagedExpenseResolution | undefined, form: DraftDebitInput | null = null,
) {
  if (!load || !viewer?.active || (!draft && !form)) return null;
  if (draft && (draft.authorization?.author_user_id !== viewer.user_id ||
    !["작성중", "반려"].includes(draft.approvalStatus) || draft.expenseKind !== "BANK_POST_APPROVAL")) return null;
  const id = draft?.id ?? null;
  return <Preview key={JSON.stringify([id, viewer.user_id, draft?.authorization?.version, form])}
    id={id} form={form} load={load} />;
}

function Preview({ id, form, load }: { id: string | null; form: DraftDebitInput | null; load: Loader }) {
  const [result, setResult] = useState<Result>(null);
  const [input] = useState(form);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      load(id, input).then(data => { if (current) setResult(data); },
        () => { if (current) setResult({ status: "unavailable" }); });
    }, input ? 300 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [id, input, load]);
  if (!result) return null;
  const matched = result.status === "automatic" || result.status === "linked";
  return <section aria-label="작성자 차변 확인" className={`rounded-lg px-4 py-3 text-sm ${matched ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-700"}`}>
    {result.status === "automatic" ? <>
      <strong>차변 자동 연결 예정 · {result.name}</strong>
      <p>예산 · {result.budget}{result.detail && " > " + result.detail}</p>
    </> : result.status === "linked" ? <strong>연결된 차변 계정 · {result.name}</strong>
      : result.status === "budget" ? "예산을 연결하면 차변 계정을 확인할 수 있습니다."
      : result.status === "check" ? "차변 계정을 자동으로 정할 수 없습니다. 계정과목과 통장 분류를 확인해 주세요."
      : "차변 계정을 조회하지 못했습니다."}
  </section>;
}
