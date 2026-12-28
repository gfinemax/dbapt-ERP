"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function RetryRead() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <button type="button" disabled={pending} className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50"
    onClick={() => start(() => router.refresh())}>{pending ? "조회 중…" : "다시 조회"}</button>;
}
