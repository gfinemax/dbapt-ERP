"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function ExpenseResolutionPaperViewport({ children, className, zoom = 1 }: {
  children: ReactNode;
  className?: string;
  zoom?: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);

  useEffect(() => {
    const element = viewport.current;
    const sheet = element?.firstElementChild;
    if (!element || !sheet || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth && sheet.clientWidth) setFit(element.clientWidth / sheet.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div aria-label="결의서 원본 보기" className={className} ref={viewport} role="region" tabIndex={0}>
      <div className="mx-auto w-[210mm] [&_.expense-resolution-document-stack]:bg-transparent [&_.expense-resolution-document-stack]:p-0" style={{ zoom: fit * zoom }}>
        {children}
      </div>
    </div>
  );
}
