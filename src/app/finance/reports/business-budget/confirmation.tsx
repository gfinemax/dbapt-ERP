"use client";

import { useActionState } from "react";
import { confirmExternalFunding } from "./actions";

export function FundingConfirmation({ revision, floor }: { revision: number; floor: number }) {
  const [message, submit, pending] = useActionState(confirmExternalFunding.bind(null, revision), "");
  return <details className="mt-4 border-t pt-3">
    <summary className="cursor-pointer font-bold text-blue-900">ERP 외 배정·사용액 {revision ? "다시 확인" : "확인 등록"}</summary>
    <form action={submit} className="mt-3 grid gap-3 text-sm">
      <p>기존 예산변경에서 확인된 금액은 {floor.toLocaleString("ko-KR")}원입니다. 확인 결과 이미 배정하거나 사용한 금액이 없는 경우에만 0원을 입력하세요. 입력자와 확인 이력이 남습니다.</p>
      <label>ERP 외 배정·사용 누계(원)
        <input className="mt-1 block w-full rounded-lg border p-2" name="amount" type="number" min={floor} max={1_000_000_000} step="1" required />
      </label>
      <label>확인 근거
        <input className="mt-1 block w-full rounded-lg border p-2" name="basis" maxLength={500} placeholder="확인한 장부, 기준일 또는 근거 문서" required />
      </label>
      <label><input type="checkbox" name="confirmed" required /> ERP에 집계된 프로젝트와 예산변경 금액을 중복 산입하지 않았습니다.</label>
      <button disabled={pending} className="justify-self-start rounded-lg bg-blue-950 px-4 py-2 text-white disabled:opacity-50">확인액 저장</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
