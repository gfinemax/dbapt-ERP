"use client";

import { GripVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./expense-resolution-workspace.module.css";

const storageKey = "erp.expense-resolution.list-ratio";

function bounds(width: number) {
  const middle = Math.round(width * 0.45);
  return { min: Math.min(400, middle), max: Math.max(middle, width - 460) };
}

export function ExpenseResolutionSplitter() {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; start: number } | null>(null);
  const ratio = useRef<number | null>(null);
  const [range, setRange] = useState({ min: 0, max: 0, value: 0 });

  function resize(requested?: number) {
    const bar = handle.current;
    const grid = bar?.parentElement;
    if (!grid || !bar || !bar.offsetWidth) return;
    const width = grid.clientWidth - bar.offsetWidth;
    if (width <= 0) return;
    const { min, max } = bounds(width);
    const preferred = ratio.current === null ? Math.min(672, Math.max(464, width * 0.41)) : width * ratio.current;
    const value = Math.round(Math.max(min, Math.min(max, requested ?? preferred)));
    if (requested !== undefined) ratio.current = value / width;
    // Keep pointer movement local to the divider and let the paper's ResizeObserver refit it.
    grid.style.setProperty("--resolution-list-width", `${value}px`);
    setRange({ min, max, value });
  }

  useEffect(() => {
    const bar = handle.current!;
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (saved > 0 && saved < 1) ratio.current = saved;
    } catch { /* Resizing also works when browser storage is disabled. */ }
    const measure = () => resize();
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(bar.parentElement!);
    observer?.observe(bar);
    return () => observer?.disconnect();
  }, []);

  function save() {
    try {
      if (ratio.current === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(ratio.current));
    } catch { /* Keep the in-memory width. */ }
  }

  function reset() {
    ratio.current = null;
    resize();
    save();
  }

  return (
    <div
      ref={handle}
      role="separator"
      aria-label="지출결의서 목록 너비"
      aria-controls="expense-resolution-list"
      aria-orientation="vertical"
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={range.value}
      aria-valuetext={`목록 너비 ${range.value}픽셀`}
      title="좌우로 끌거나 방향키로 너비 조절 · 두 번 클릭하면 기본 너비로 복원"
      className={`${styles.splitter} hidden xl:grid`}
      tabIndex={0}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, start: range.value };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (start?.id === event.pointerId) resize(start.start + event.clientX - start.x);
      }}
      onLostPointerCapture={event => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        save();
      }}
      onDoubleClick={reset}
      onKeyDown={event => {
        switch (event.key) {
          case "ArrowLeft": resize(range.value - 24); break;
          case "ArrowRight": resize(range.value + 24); break;
          case "Home": resize(range.min); break;
          case "End": resize(range.max); break;
          case "Enter": event.preventDefault(); reset(); return;
          default: return;
        }
        event.preventDefault();
        save();
      }}
    >
      <GripVertical aria-hidden="true" size={14} strokeWidth={2.5} />
    </div>
  );
}
