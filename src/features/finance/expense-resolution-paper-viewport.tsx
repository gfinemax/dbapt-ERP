"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./expense-resolution-workspace.module.css";

export function PaperZoomControls({ zoom, onChange }: { zoom: number; onChange: (value: number) => void }) {
  return (
    <div className={styles.zoom} role="group" aria-label="원본 배율">
      <button type="button" aria-label="축소" disabled={zoom <= 0.5} onClick={() => onChange(zoom - 0.25)}><Minus size={15} /></button>
      <button type="button" aria-label="너비 맞춤" onClick={() => onChange(1)}>{zoom === 1 ? "너비 맞춤" : Math.round(zoom * 100) + "%"}</button>
      <button type="button" aria-label="확대" disabled={zoom >= 3} onClick={() => onChange(zoom + 0.25)}><Plus size={15} /></button>
    </div>
  );
}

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
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      const width = element.clientWidth;
      if (!width || width === lastWidth) return;
      const sheetWidth = sheet.clientWidth;
      if (!sheetWidth) return;
      lastWidth = width;
      setFit(width / sheetWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    // Keep fit-to-width from toggling the scrollbar when the sheet just fits vertically.
    <div aria-label="결의서 원본 보기" className={className} ref={viewport} role="region" tabIndex={0}
      style={{ scrollbarGutter: "stable" }}>
      <div className="mx-auto w-[210mm] [&_.expense-resolution-document-stack]:bg-transparent [&_.expense-resolution-document-stack]:p-0" style={{ zoom: fit * zoom }}>
        {children}
      </div>
    </div>
  );
}
