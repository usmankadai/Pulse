"use client";

/**
 * Per-row canvas sparkline drawn from a symbol's price ring buffer.
 * Canvas, not SVG/DOM: every visible row redraws on every applied frame, and
 * a single stroked path is the cheapest way to do that.
 */
import { useEffect, useRef } from "react";
import styled from "styled-components";
import type { RingBuffer } from "@/lib/engine/ring-buffer";
import { useCanvasPalette } from "@/lib/canvas-palette";

const Canvas = styled.canvas`
  display: block;
  width: 100%;
  height: 22px;
`;

const V_PAD = 3; // keep the stroke inside the canvas at min/max

export default function Sparkline({ history }: { history: RingBuffer<number> | undefined }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // A theme change re-renders this component, and the effect below redraws.
  const palette = useCanvasPalette();

  // No dependency array: redraw after every render. The parent row is
  // memoized and only re-renders when its ticker changes, so this runs at
  // most once per applied frame per visible row.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !history || history.size < 2) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const deviceWidth = Math.round(width * dpr);
    const deviceHeight = Math.round(height * dpr);
    if (canvas.width !== deviceWidth || canvas.height !== deviceHeight) {
      canvas.width = deviceWidth;
      canvas.height = deviceHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const prices = history.toArray();
    let min = Infinity;
    let max = -Infinity;
    for (const p of prices) {
      if (p < min) min = p;
      if (p > max) max = p;
    }
    const range = max - min;

    ctx.strokeStyle = prices[prices.length - 1] >= prices[0] ? palette.up : palette.down;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const stepX = width / (prices.length - 1);
    for (let i = 0; i < prices.length; i++) {
      const x = i * stepX;
      const y =
        range === 0
          ? height / 2
          : height - V_PAD - ((prices[i] - min) / range) * (height - 2 * V_PAD);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });

  return <Canvas ref={canvasRef} />;
}
