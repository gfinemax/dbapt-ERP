import { useEffect, useState } from "react";

export function useMemberCount(enabled: boolean) {
  const [value, setValue] = useState("조회 중…");
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    let timer: number | undefined;
    let nextRead = 0;
    async function update() {
      if (pending || document.hidden || Date.now() < nextRead) return;
      pending = true;
      try {
        const response = await fetch("/api/dashboard/registered-members", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const { count, refreshing } = await response.json();
        if (!Number.isSafeInteger(count) || count < 0) throw new Error();
        if (!controller.signal.aborted) setValue(count.toLocaleString("ko-KR") + "명");
        nextRead = Date.now() + (refreshing ? 20_000 : 300_000);
      } catch {
        if (!controller.signal.aborted) setValue("조회 불가");
        nextRead = Date.now() + 30_000;
      } finally {
        pending = false;
        if (!controller.signal.aborted) {
          window.clearTimeout(timer);
          timer = window.setTimeout(update, Math.max(0, nextRead - Date.now()));
        }
      }
    }
    void update();
    document.addEventListener("visibilitychange", update);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled]);
  return enabled ? value : undefined;
}
