"use client";

/**
 * Interactive price chart on canvas, in two variants sharing one set of
 * interactions (crosshair, cursor-anchored zoom, drag/scroll pan, right-hand
 * price axis with gridlines):
 * - "area": gradient-filled close-price line — the compact panel's overview
 * - "candles": full OHLC candlesticks with volume bars — full-chart mode
 * The feed seeds ~16h of 1m candles via one REST call (snapshot + stream);
 * the newest candle updates live.
 *
 * All view-window math lives in lib/chart-view.ts (pure, unit-tested); this
 * component is the canvas painting and pointer plumbing around it.
 */
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import {
  niceStep,
  panView,
  resolveWindow,
  zoomView,
  type ChartView,
} from "@/lib/chart-view";
import type { PairFeed } from "@/lib/engine/pair-feed";
import { formatDayMonth, formatPrice, formatQuantity, formatTimeHm, isMidnight } from "@/lib/format";
import type { TimeZoneSetting } from "@/lib/settings-store";
import { useSettings } from "@/lib/use-settings";
import { indicatorSeries } from "@/lib/indicators";
import { useCanvasPalette, withAlpha } from "@/lib/canvas-palette";
import { colors, fonts } from "@/styles/theme";

const DEFAULT_VISIBLE = 180; // 3h of 1m candles on open
const V_PAD = 14;
const AXIS_WIDTH = 64; // right gutter for the price scale
const TIME_AXIS_HEIGHT = 14;
const PRICE_AREA = 0.78; // top fraction for candles; volume below
const GRID_TARGET_LINES = 5;
const FONT = "10px ui-monospace, monospace";

const Wrap = styled.div`
  position: relative;
  height: 100%;
  min-height: 0;
`;

const Canvas = styled.canvas`
  display: block;
  width: 100%;
  height: 100%;
  cursor: crosshair;
  touch-action: none;
`;

const Note = styled.p`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.textDim};
  pointer-events: none;
`;

const LiveButton = styled.button`
  position: absolute;
  top: 8px;
  right: ${AXIS_WIDTH + 8}px;
  font-family: ${fonts.mono};
  font-size: 10px;
  letter-spacing: 0.08em;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid ${colors.accent};
  background: ${colors.surface};
  color: ${colors.textPrimary};
  cursor: pointer;
`;

interface Hover {
  x: number;
  y: number;
}

/** Day boundaries label as "7 Jul", everything else as HH:MM. */
function timeAxisLabel(msEpoch: number, zone: TimeZoneSetting): string {
  return isMidnight(msEpoch, zone) ? formatDayMonth(msEpoch, zone) : formatTimeHm(msEpoch, zone);
}

export type ChartVariant = "area" | "candles";

/** An indicator line to draw over the price, with its colour (canvas needs a literal). */
export interface ChartOverlayLine {
  indicator: "sma" | "ema" | "vwap";
  period: number;
  color: string;
}

interface KlineChartProps {
  feed: PairFeed;
  variant?: ChartVariant;
  overlays?: readonly ChartOverlayLine[];
}

const NO_OVERLAYS: readonly ChartOverlayLine[] = [];

export default function KlineChart({ feed, variant = "candles", overlays = NO_OVERLAYS }: KlineChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // Canvas can't read var(); a theme change re-renders and the paint effect redraws.
  const palette = useCanvasPalette();
  const { timeZone } = useSettings();
  const [view, setView] = useState<ChartView>({
    candlesVisible: DEFAULT_VISIBLE,
    anchorOpenTime: null,
  });
  const [hover, setHover] = useState<Hover | null>(null);
  const [, setResizeTick] = useState(0);
  const drag = useRef<{
    pointerId: number;
    lastX: number;
    startX: number;
    startY: number;
    moved: boolean;
    type: string;
  } | null>(null);
  // Touch pinch-zoom: all active pointers, and the finger distance from the
  // previous move so each event applies an incremental zoom factor.
  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistance = useRef<number | null>(null);
  // Touch has no hover, so inspection gets its own gestures: long-press
  // summons the crosshair (then scrubbing moves it instead of panning),
  // and a quick tap peeks at a candle.
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inspecting = useRef(false);

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };
  const viewRef = useRef(view);
  const scrollRemainder = useRef(0); // fractional candles from horizontal scroll
  // A trackpad swipe is never perfectly horizontal: individual wheel events
  // inside one gesture flip between deltaX- and deltaY-dominant, so deciding
  // pan-vs-zoom per event makes the chart zoom mid-pan. Lock the axis at
  // gesture start and keep it while events keep streaming in.
  const wheelGesture = useRef<{ axis: "pan" | "zoom"; lastTime: number } | null>(null);
  const empty = feed.klines.size === 0;

  // Mirror the view into a ref for the manually-attached wheel listener,
  // which lives outside React's render cycle.
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Wheel needs preventDefault (stop page scroll/zoom), which React's
  // synthetic handler can't guarantee — attach non-passive ourselves.
  // Vertical scroll / pinch zooms around the cursor; horizontal scroll pans
  // the timeline (the TradingView conventions).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const GESTURE_GAP_MS = 150;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const plotWidth = rect.width - AXIS_WIDTH;
      const klines = feed.klines.toArray();

      const now = performance.now();
      const previous = wheelGesture.current;
      let axis: "pan" | "zoom";
      if (event.ctrlKey) {
        axis = "zoom"; // pinch always zooms, even mid-pan
      } else if (previous && now - previous.lastTime < GESTURE_GAP_MS) {
        axis = previous.axis;
      } else {
        axis = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? "pan" : "zoom";
      }
      wheelGesture.current = { axis, lastTime: now };

      if (axis === "pan") {
        const { count } = resolveWindow(klines, viewRef.current);
        const slotWidth = plotWidth / count;
        // Swiping left (deltaX > 0) moves toward newer data; accumulate
        // fractions so slow trackpad swipes still move the chart.
        scrollRemainder.current += -event.deltaX / slotWidth;
        const whole = Math.trunc(scrollRemainder.current);
        if (whole !== 0) {
          scrollRemainder.current -= whole;
          setView((v) => panView(klines, v, whole));
        }
        return;
      }

      // Exponential factor: mouse-wheel notches (|deltaY| ~100) zoom ~16%,
      // trackpad pinches (|deltaY| ~2-10) zoom smoothly.
      const factor = Math.exp(event.deltaY * 0.0015);
      const fraction = (event.clientX - rect.left) / plotWidth;
      setView((v) => zoomView(klines, v, fraction, factor));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [feed]);

  // Redraw when the container resizes (e.g. full-chart mode toggles).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => setResizeTick((t) => t + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const pinchGap = () => {
    const [a, b] = [...activePointers.current.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.current.size === 2) {
      // Second finger down: this is a pinch, not a pan or an inspect.
      pinchDistance.current = pinchGap();
      cancelLongPress();
      inspecting.current = false;
      drag.current = null;
      setHover(null);
      return;
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer can vanish between event and capture (pen lift, synthetic
      // events); the drag still works, it just loses outside-canvas tracking.
    }
    drag.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      type: event.pointerType,
    };
    if (event.pointerType === "touch") {
      // Hold still ~300ms => crosshair at the finger; moving first => pan.
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const pointerId = event.pointerId;
      longPressTimer.current = setTimeout(() => {
        longPressTimer.current = null;
        if (drag.current?.pointerId === pointerId && !drag.current.moved) {
          inspecting.current = true;
          drag.current = null;
          setHover({ x, y });
        }
      }, 300);
    } else {
      setHover(null); // mouse: pressing starts a drag, hide the crosshair
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();

    if (activePointers.current.has(event.pointerId)) {
      activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }

    if (pinchDistance.current !== null && activePointers.current.size >= 2) {
      const gap = pinchGap();
      const factor = pinchDistance.current / gap; // fingers spreading => factor < 1 => zoom in
      pinchDistance.current = gap;
      const [a, b] = [...activePointers.current.values()];
      const midFraction = ((a.x + b.x) / 2 - rect.left) / (rect.width - AXIS_WIDTH);
      setView((v) => zoomView(feed.klines.toArray(), v, midFraction, factor));
      return;
    }

    // Long-press active: the finger scrubs the crosshair, not the chart.
    if (inspecting.current && activePointers.current.has(event.pointerId)) {
      setHover({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      return;
    }

    const active = drag.current;
    if (active && active.pointerId === event.pointerId) {
      if (!active.moved) {
        const distance = Math.hypot(event.clientX - active.startX, event.clientY - active.startY);
        if (distance > 8) {
          active.moved = true; // committed to a pan
          cancelLongPress();
          if (active.type === "touch") setHover(null);
        } else if (active.type === "touch") {
          return; // finger resting within slop: not a pan yet, maybe a press
        }
      }
      const klines = feed.klines.toArray();
      const { count } = resolveWindow(klines, view);
      const slotWidth = (rect.width - AXIS_WIDTH) / count;
      const deltaCandles = Math.trunc((event.clientX - active.lastX) / slotWidth);
      if (deltaCandles !== 0) {
        active.lastX += deltaCandles * slotWidth;
        setView((v) => panView(klines, v, deltaCandles));
      }
      return;
    }
    setHover({ x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLCanvasElement>) => {
    cancelLongPress();
    activePointers.current.delete(event.pointerId);
    if (activePointers.current.size < 2) pinchDistance.current = null;

    if (inspecting.current) {
      // Crosshair stays after the finger lifts; next pan or tap replaces it.
      inspecting.current = false;
    } else if (drag.current?.pointerId === event.pointerId && drag.current.type === "touch" && !drag.current.moved) {
      // Quick tap: peek at the candle under the finger.
      const rect = event.currentTarget.getBoundingClientRect();
      setHover({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    }

    if (drag.current?.pointerId === event.pointerId) {
      event.currentTarget.releasePointerCapture(event.pointerId);
      drag.current = null;
    }
  };

  // No dependency array: repaint after every commit (feed frames, hover,
  // view, resize). One pass over ≤ candlesVisible candles is trivial work.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || feed.klines.size === 0) return;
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

    const klines = feed.klines.toArray();
    const { startIdx, endIdx, count } = resolveWindow(klines, view);
    const visible = klines.slice(startIdx, endIdx);
    const plotWidth = width - AXIS_WIDTH;

    let min = Infinity;
    let max = -Infinity;
    let maxVolume = 0;
    for (const k of visible) {
      // The area variant plots closes only; scaling on high/low would leave
      // the line floating in dead space.
      const lo = variant === "area" ? k.close : k.low;
      const hi = variant === "area" ? k.close : k.high;
      if (lo < min) min = lo;
      if (hi > max) max = hi;
      if (k.volume > maxVolume) maxVolume = k.volume;
    }
    const range = max - min || max * 0.001 || 1;
    // Without a volume strip the area line gets the full height.
    const priceBottom =
      variant === "area" ? height - TIME_AXIS_HEIGHT - 6 : height * PRICE_AREA;
    const trendColor =
      visible[visible.length - 1].close >= visible[0].close ? palette.up : palette.down;
    const y = (price: number) => V_PAD + ((max - price) / range) * (priceBottom - 2 * V_PAD);
    const priceAt = (yPx: number) => max - ((yPx - V_PAD) / (priceBottom - 2 * V_PAD)) * range;
    const volumeTop = priceBottom + 6;
    const volumeBottom = height - TIME_AXIS_HEIGHT;

    const slotWidth = plotWidth / count;
    const bodyWidth = Math.max(1, Math.min(slotWidth * 0.6, 24));
    const labelEvery = Math.ceil(count / 5);

    ctx.font = FONT;

    // price axis: gridlines at nice levels, labels in the right gutter
    const step = niceStep(range, GRID_TARGET_LINES);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let price = Math.ceil(min / step) * step; price <= max; price += step) {
      const gy = y(price);
      ctx.strokeStyle = withAlpha(palette.border, 0.55);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(plotWidth, gy);
      ctx.stroke();
      ctx.fillStyle = palette.textDim;
      ctx.fillText(formatPrice(price), plotWidth + 6, gy);
    }

    if (variant === "candles") {
      for (let i = 0; i < visible.length; i++) {
        const k = visible[i];
        const x = i * slotWidth + slotWidth / 2;
        const color = k.close >= k.open ? palette.up : palette.down;

        // wick
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y(k.high));
        ctx.lineTo(x, y(k.low));
        ctx.stroke();

        // body
        const top = Math.min(y(k.open), y(k.close));
        const bodyHeight = Math.max(1, Math.abs(y(k.open) - y(k.close)));
        ctx.fillStyle = color;
        ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyHeight);

        // volume bar
        if (maxVolume > 0) {
          const vh = (k.volume / maxVolume) * (volumeBottom - volumeTop);
          ctx.globalAlpha = 0.35;
          ctx.fillRect(x - bodyWidth / 2, volumeBottom - vh, bodyWidth, vh);
          ctx.globalAlpha = 1;
        }
      }
    } else {
      // area: gradient fill under the close-price line, then the line itself
      const pointX = (i: number) => i * slotWidth + slotWidth / 2;
      const tracePath = () => {
        ctx.beginPath();
        ctx.moveTo(pointX(0), y(visible[0].close));
        for (let i = 1; i < visible.length; i++) ctx.lineTo(pointX(i), y(visible[i].close));
      };

      const gradient = ctx.createLinearGradient(0, V_PAD, 0, priceBottom);
      gradient.addColorStop(
        0,
        withAlpha(trendColor, 0.22),
      );
      gradient.addColorStop(1, withAlpha(palette.background, 0));
      tracePath();
      ctx.lineTo(pointX(visible.length - 1), priceBottom);
      ctx.lineTo(pointX(0), priceBottom);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      tracePath();
      ctx.strokeStyle = trendColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineWidth = 1;

      // live-edge dot
      if (view.anchorOpenTime === null) {
        ctx.beginPath();
        ctx.arc(pointX(visible.length - 1), y(visible[visible.length - 1].close), 3, 0, Math.PI * 2);
        ctx.fillStyle = trendColor;
        ctx.fill();
      }
    }

    // indicator overlays: computed over all candles (EMA and rolling windows
    // need the history before the view), drawn for the visible slice only,
    // clipped to the price area so an off-scale line can't cover the axes
    if (overlays.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotWidth, priceBottom);
      ctx.clip();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      for (const overlay of overlays) {
        const values = indicatorSeries(klines, overlay.indicator, overlay.period).slice(startIdx, endIdx);
        ctx.strokeStyle = overlay.color;
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i < values.length; i++) {
          const value = values[i];
          if (value === null) {
            drawing = false;
            continue;
          }
          const x = i * slotWidth + slotWidth / 2;
          if (drawing) ctx.lineTo(x, y(value));
          else ctx.moveTo(x, y(value));
          drawing = true;
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // time axis: HH:MM, or the date at midnight boundaries (both variants)
    for (let i = 0; i < visible.length; i++) {
      const x = i * slotWidth + slotWidth / 2;
      if ((startIdx + i) % labelEvery === 0 && x < plotWidth - 24) {
        ctx.fillStyle = palette.textDim;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(timeAxisLabel(visible[i].openTime, timeZone), x, height - 2);
      }
    }

    // live last-price marker (only meaningful at the live edge)
    if (view.anchorOpenTime === null) {
      const last = visible[visible.length - 1];
      const lastY = y(last.close);
      const color = last.close >= last.open ? palette.up : palette.down;
      ctx.strokeStyle = palette.border;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, lastY);
      ctx.lineTo(plotWidth, lastY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = palette.surface;
      ctx.fillRect(plotWidth, lastY - 8, AXIS_WIDTH, 16);
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(formatPrice(last.close), plotWidth + 6, lastY);
    }

    // crosshair + tooltip
    if (hover && hover.x < plotWidth) {
      const idx = Math.floor(hover.x / slotWidth);
      if (idx >= 0 && idx < visible.length) {
        const k = visible[idx];
        const cx = idx * slotWidth + slotWidth / 2;

        ctx.strokeStyle = palette.textDim;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, volumeBottom);
        if (variant === "candles") {
          // free horizontal crosshair only makes sense with OHLC bars;
          // the area variant snaps to the line instead
          ctx.moveTo(0, hover.y);
          ctx.lineTo(plotWidth, hover.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (variant === "area") {
          // marker dot snapped to the line, gutter tag at the point's value
          const dotY = y(k.close);
          ctx.beginPath();
          ctx.arc(cx, dotY, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = trendColor;
          ctx.fill();
          ctx.fillStyle = palette.surface;
          ctx.fillRect(plotWidth, dotY - 8, AXIS_WIDTH, 16);
          ctx.fillStyle = palette.textPrimary;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(formatPrice(k.close), plotWidth + 6, dotY);
        } else if (hover.y <= priceBottom) {
          // exact price under the horizontal crosshair, in the gutter
          ctx.fillStyle = palette.surface;
          ctx.fillRect(plotWidth, hover.y - 8, AXIS_WIDTH, 16);
          ctx.fillStyle = palette.textPrimary;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(formatPrice(priceAt(hover.y)), plotWidth + 6, hover.y);
        }

        // tooltip: price + time for the area overview, full OHLC for candles
        const changePct = k.open === 0 ? 0 : ((k.close - k.open) / k.open) * 100;
        const lines: [string, string, string][] =
          variant === "area"
            ? [
                ["price", formatPrice(k.close), trendColor],
                [
                  "time",
                  `${formatDayMonth(k.openTime, timeZone)} ${formatTimeHm(k.openTime, timeZone)}`,
                  palette.textPrimary,
                ],
              ]
            : [
                [
                  "time",
                  `${formatDayMonth(k.openTime, timeZone)} ${formatTimeHm(k.openTime, timeZone)}`,
                  palette.textPrimary,
                ],
                ["open", formatPrice(k.open), palette.textPrimary],
                ["high", formatPrice(k.high), palette.textPrimary],
                ["low", formatPrice(k.low), palette.textPrimary],
                ["close", formatPrice(k.close), palette.textPrimary],
                [
                  "chg",
                  `${changePct > 0 ? "+" : ""}${changePct.toFixed(2)}%`,
                  changePct >= 0 ? palette.up : palette.down,
                ],
                ["vol", formatQuantity(k.volume), palette.textPrimary],
              ];
        const lineHeight = 14;
        const padding = 8;
        let valueWidth = 0;
        for (const [, value] of lines) {
          valueWidth = Math.max(valueWidth, ctx.measureText(value).width);
        }
        const boxWidth = 38 + valueWidth + padding * 2;
        const boxHeight = lines.length * lineHeight + padding * 2 - 4;
        let boxX = hover.x + 14;
        if (boxX + boxWidth > plotWidth - 4) boxX = hover.x - 14 - boxWidth;
        const boxY = Math.min(
          Math.max(4, hover.y - boxHeight / 2),
          height - boxHeight - TIME_AXIS_HEIGHT - 2,
        );

        ctx.fillStyle = withAlpha(palette.background, 0.92);
        ctx.strokeStyle = palette.border;
        ctx.fillRect(boxX, boxY, boxWidth, boxHeight);
        ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);
        ctx.textBaseline = "top";
        lines.forEach(([label, value, color], i) => {
          const lineY = boxY + padding + i * lineHeight;
          ctx.fillStyle = palette.textSecondary;
          ctx.textAlign = "left";
          ctx.fillText(label, boxX + padding, lineY);
          ctx.fillStyle = color;
          ctx.textAlign = "right";
          ctx.fillText(value, boxX + boxWidth - padding, lineY);
        });
        ctx.textAlign = "left";
      }
    }
  });

  return (
    <Wrap>
      <Canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        // Touch pointers "leave" the moment the finger lifts, which would
        // instantly erase the tap/long-press crosshair we just showed.
        onPointerLeave={(e) => e.pointerType !== "touch" && setHover(null)}
      />
      {empty && <Note>waiting for candles…</Note>}
      {view.anchorOpenTime !== null && (
        <LiveButton onClick={() => setView((v) => ({ ...v, anchorOpenTime: null }))}>
          LIVE →
        </LiveButton>
      )}
    </Wrap>
  );
}
