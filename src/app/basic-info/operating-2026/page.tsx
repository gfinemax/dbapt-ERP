import Link from "next/link";
import { ErpShell } from "@/components/erp-shell";
import { readTransition } from "./actions";
import { TransitionPanel } from "./transition-panel";

export const dynamic = "force-dynamic";

export default async function OperatingTransitionPage() {
  const state = await readTransition().catch((e: unknown) => e instanceof Error ? e.message : "관리자 권한을 확인해 주세요.");
  return (
    <ErpShell activeDetailLabel="계정과목 관리" activeLabel="회계·자금" activeWorkspaceLabel="기준정보">
      <main className="mx-auto grid w-full max-w-[1440px] min-w-0 gap-5">
        <Link href="/basic-info?section=account-subjects" className="text-sm font-semibold text-blue-800">← 계정과목 관리</Link>
        <h1 className="text-2xl font-bold">2026년 운영비 예산 및 계정 전환</h1>
        {typeof state === "string" ? <p role="alert">{state}</p> : <TransitionPanel {...state} />}
      </main>
    </ErpShell>
  );
}
