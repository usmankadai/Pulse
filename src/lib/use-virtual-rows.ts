"use client";

/**
 * Fixed-row-height list virtualisation: tracks scroll position and container
 * size, returns the index range worth rendering. Shared by the market grid
 * (2,000+ rows) and the trade tape (200 rows).
 */
import { useEffect, useRef, useState, type UIEvent } from "react";

export function useVirtualRows(rowCount: number, rowHeight: number, overscan = 6) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setViewportHeight(el.clientHeight));
    observer.observe(el);
    setViewportHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);

  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);

  return {
    containerRef,
    onScroll: (event: UIEvent<HTMLDivElement>) => setScrollTop(event.currentTarget.scrollTop),
    start,
    end,
    totalHeight: rowCount * rowHeight,
  };
}
