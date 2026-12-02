"use client";

/**
 * Allocation donut on canvas: one arc segment per holding, sized by portfolio
 * weight. Canvas for the same reason as the sparkline — it repaints on every
 * applied frame as live prices shift the weights. Colour carries identity but
 * never alone: every segment is 2px-gapped from its neighbours and labelled in
 * the legend and positions table beside it (the dataviz secondary-encoding
 * rule for a categorical palette in the CVD floor band).
 */
import { useEffect, useRef } from "react";
import styled from "styled-components";
import { useCanvasPalette } from "@/lib/canvas-palette";

export interface DonutSlice {
  asset: string;
  weight: number; // 0..1, share of total value
  color: string;
}

const Wrap = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
`;

const Canvas = styled.canvas`
  display: block;
  width: 100%;
  height: 100%;
`;

const Center = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  text-align: center;
`;

const THICKNESS = 0.28; // ring thickness as a fraction of the radius
const GAP_PX = 2; // surface gap between segments

export default function AllocationDonut({
  slices,
  children,
}: {
  slices: DonutSlice[];
  children?: React.ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const palette = useCanvasPalette();

  // No dependency array: repaint after every render. The parent panel only
  // re-renders on an applied frame, so this tracks the live weights.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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

    const cx = width / 2;
    const cy = height / 2;
    const outerR = Math.min(width, height) / 2 - 2;
    const thickness = outerR * THICKNESS;
    const midR = outerR - thickness / 2;
    if (midR <= 0) return;

    const drawable = slices.filter((s) => s.weight > 0);
    if (drawable.length === 0) {
      // Empty book: a recessive track ring so the widget still reads as a donut.
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.arc(cx, cy, midR, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }

    const gapAngle = drawable.length > 1 ? GAP_PX / midR : 0;
    ctx.lineWidth = thickness;
    ctx.lineCap = "butt";

    let start = -Math.PI / 2; // 12 o'clock
    for (const slice of drawable) {
      const sweep = slice.weight * Math.PI * 2;
      const end = start + sweep;
      // Inset each arc by half the gap on both ends so neighbours never touch;
      // clamp so a hairline slice still draws a dot rather than inverting.
      const a0 = start + gapAngle / 2;
      const a1 = Math.max(a0, end - gapAngle / 2);
      ctx.strokeStyle = slice.color;
      ctx.beginPath();
      ctx.arc(cx, cy, midR, a0, a1);
      ctx.stroke();
      start = end;
    }
  });

  return (
    <Wrap>
      <Canvas ref={canvasRef} />
      <Center>{children}</Center>
    </Wrap>
  );
}
