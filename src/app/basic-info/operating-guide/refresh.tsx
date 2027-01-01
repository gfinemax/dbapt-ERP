"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RefreshGuide() {
  const router = useRouter();
  useEffect(() => {
    function refresh() {
      if (!document.querySelector("[data-guide-edit]")) router.refresh();
    }
    window.addEventListener("focus",refresh);
    return () => window.removeEventListener("focus",refresh);
  },[router]);
  return null;
}
