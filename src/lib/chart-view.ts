/**
 * Pure view-window math for the interactive kline chart: which slice of the
 * candle history is on screen, and how zoom (wheel) and pan (drag) transform
 * it. No React, no canvas — unit-tested in isolation.
 *
 * The view anchors on a candle's openTime rather than an array index, because
 * the ring buffer shifts indices as candles arrive; openTime is stable.
 * `anchorOpenTime === null` means "follow live": the window sticks to the
 * newest candle as the stream appends.
 */

export interface ChartView {
  /** Zoom level: how many candles the window spans. */
  candlesVisible: number;
  /** openTime of the rightmost visible candle; null follows the live edge. */
  anchorOpenTime: number | null;
}

export interface ViewWindow {
  startIdx: number;
  endIdx: number; // exclusive
  count: number;
}

export const MIN_VISIBLE = 15;

interface TimeStamped {
  openTime: number;
}

export function resolveWindow(klines: readonly TimeStamped[], view: ChartView): ViewWindow {
  const total = klines.length;
  let endIdx = total;
  if (view.anchorOpenTime !== null) {
    const i = klines.findIndex((k) => k.openTime === view.anchorOpenTime);
    if (i !== -1) endIdx = i + 1; // anchor gone (buffer wrapped): fall back to live
  }
  const count = Math.max(1, Math.min(view.candlesVisible, endIdx));
  return { startIdx: endIdx - count, endIdx, count };
}

/**
 * Zoom by `factor` (>1 zooms out) keeping the candle under the cursor still.
 * `cursorFraction` is the pointer's horizontal position, 0 = left edge,
 * 1 = right edge.
 */
export function zoomView(
  klines: readonly TimeStamped[],
  view: ChartView,
  cursorFraction: number,
  factor: number,
): ChartView {
  const total = klines.length;
  if (total === 0) return view;
  const { startIdx, count } = resolveWindow(klines, view);
  const f = Math.min(1, Math.max(0, cursorFraction));
  const newCount = Math.round(Math.min(Math.max(count * factor, MIN_VISIBLE), total));
  const cursorIdx = startIdx + f * count;
  let newEnd = Math.round(cursorIdx + (1 - f) * newCount);
  newEnd = Math.min(total, Math.max(newCount, newEnd));
  return {
    candlesVisible: newCount,
    anchorOpenTime: newEnd >= total ? null : klines[newEnd - 1].openTime,
  };
}

/**
 * Shift the window by `deltaCandles` (positive = toward older data, i.e. the
 * user dragged the chart to the right).
 */
export function panView(
  klines: readonly TimeStamped[],
  view: ChartView,
  deltaCandles: number,
): ChartView {
  const total = klines.length;
  if (total === 0 || deltaCandles === 0) return view;
  const { endIdx, count } = resolveWindow(klines, view);
  let newEnd = endIdx - deltaCandles;
  newEnd = Math.min(total, Math.max(Math.min(count, total), newEnd));
  return {
    candlesVisible: view.candlesVisible,
    anchorOpenTime: newEnd >= total ? null : klines[newEnd - 1].openTime,
  };
}

/**
 * A "nice" price-axis step (1/2/5 × power of ten) giving roughly
 * `targetLines` gridlines across `range`.
 */
export function niceStep(range: number, targetLines: number): number {
  if (range <= 0 || targetLines <= 0) return 1;
  const raw = range / targetLines;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / pow;
  const nice = normalized < 1.5 ? 1 : normalized < 3 ? 2 : normalized < 7 ? 5 : 10;
  return nice * pow;
}
