"use client";

import { useEffect } from "react";

const key = "erp:bank-query";

export function BankQueryTiming() {
  useEffect(() => {
    // A GET form submission replaces the document. Carry only the start time.
    try {
      const start = Number(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
      const duration = Date.now() - start;
      if (duration > 0 && duration < 120000) performance.measure?.(key, { start: 0, duration });
    } catch { /* Storage may be disabled. */ }
    const form = document.querySelector("form[data-bank-query]");
    const mark = () => {
      try { sessionStorage.setItem(key, String(Date.now())); } catch { /* Optional timing. */ }
    };
    form?.addEventListener("submit", mark);
    return () => form?.removeEventListener("submit", mark);
  }, []);
  return null;
}
