"use client";

import { LoaderCircle, LogOut } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { requestLogout } from "@/features/attendance/attendance-events";

const endpoint = "/api/auth/logout";

export function LogoutButton({ fallbackAction }: { fallbackAction?: () => Promise<void> }) {
  const locked = useRef(false);
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");
  const pending = status === "pending";
  const label = pending ? "나가는 중…" : "나가기";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!locked.current) requestLogout(logout);
  }

  async function logout() {
    if (locked.current) return;
    locked.current = true;
    setStatus("pending");
    try {
      // Avoid queuing behind unrelated server actions or re-rendering the signed-in page.
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status !== 204) throw new Error("Logout failed");
      try { sessionStorage.removeItem("erp-clock-notice"); } catch { /* Optional login reminder. */ }
      window.location.replace("/");
    } catch {
      locked.current = false;
      setStatus("failed");
    }
  }

  return (
    <form className="relative" action={fallbackAction ?? endpoint} method={fallbackAction ? undefined : "post"} onSubmit={submit}>
      <button
        type="submit"
        aria-label={pending ? label : "로그아웃"}
        aria-busy={pending}
        title={label}
        disabled={pending}
        className="flex h-10 w-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-blue-200 bg-white text-sm font-semibold text-blue-700 transition-colors hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:bg-blue-800 disabled:cursor-wait disabled:border-blue-600 disabled:bg-blue-600 disabled:text-white sm:w-28"
      >
        {pending ? <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> : <LogOut aria-hidden className="size-4" />}
        <span className="hidden sm:inline">{label}</span>
      </button>
      {status === "failed" && (
        <p role="alert" className="absolute top-full right-0 mt-2 w-64 rounded-xl border border-red-200 bg-white p-3 text-sm text-red-800 shadow-lg">
          로그아웃을 완료하지 못했습니다. 다시 시도해 주세요.
        </p>
      )}
    </form>
  );
}
