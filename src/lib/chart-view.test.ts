import { describe, expect, it } from "vitest";
import {
  MIN_VISIBLE,
  niceStep,
  panView,
  resolveWindow,
  zoomView,
  type ChartView,
} from "./chart-view";

/** 100 candles with openTime 0, 60_000, 120_000, … */
const klines = Array.from({ length: 100 }, (_, i) => ({ openTime: i * 60_000 }));

const follow = (candlesVisible: number): ChartView => ({ candlesVisible, anchorOpenTime: null });

describe("resolveWindow", () => {
  it("follows the live edge when unanchored", () => {
    expect(resolveWindow(klines, follow(30))).toEqual({ startIdx: 70, endIdx: 100, count: 30 });
  });

  it("pins the window to the anchored candle", () => {
    const view: ChartView = { candlesVisible: 20, anchorOpenTime: klines[49].openTime };
    expect(resolveWindow(klines, view)).toEqual({ startIdx: 30, endIdx: 50, count: 20 });
  });

  it("falls back to live when the anchor has left the buffer", () => {
    const view: ChartView = { candlesVisible: 20, anchorOpenTime: -999 };
    expect(resolveWindow(klines, view)).toEqual({ startIdx: 80, endIdx: 100, count: 20 });
  });

  it("clamps the window to available history", () => {
    expect(resolveWindow(klines.slice(0, 5), follow(30))).toEqual({
      startIdx: 0,
      endIdx: 5,
      count: 5,
    });
  });
});

describe("zoomView", () => {
  it("zooming out grows the window and stays live at the right edge", () => {
    const next = zoomView(klines, follow(30), 1, 1.2);
    expect(next.candlesVisible).toBe(36);
    expect(next.anchorOpenTime).toBeNull();
  });

  it("zooming in respects the minimum", () => {
    const next = zoomView(klines, follow(MIN_VISIBLE), 0.5, 1 / 1.2);
    expect(next.candlesVisible).toBe(MIN_VISIBLE);
  });

  it("zooming out never exceeds available history", () => {
    const next = zoomView(klines, follow(90), 0.5, 10);
    expect(next.candlesVisible).toBe(100);
  });

  it("keeps the candle under the cursor fixed when anchored", () => {
    // Window [30, 50), cursor in the middle (candle ~40): zoom in 2x.
    const view: ChartView = { candlesVisible: 20, anchorOpenTime: klines[49].openTime };
    const next = zoomView(klines, view, 0.5, 0.75);
    const window = resolveWindow(klines, next);
    const cursorIdx = window.startIdx + 0.5 * window.count;
    expect(Math.abs(cursorIdx - 40)).toBeLessThanOrEqual(1);
  });
});

describe("niceStep", () => {
  it("picks 1/2/5 steps at the right magnitude", () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(1, 5)).toBe(0.2);
    expect(niceStep(0.0004, 4)).toBe(0.0001);
    expect(niceStep(700, 5)).toBeCloseTo(100);
  });

  it("survives degenerate ranges", () => {
    expect(niceStep(0, 5)).toBe(1);
    expect(niceStep(-1, 5)).toBe(1);
  });
});

describe("panView", () => {
  it("panning toward older data anchors the view", () => {
    const next = panView(klines, follow(30), 10);
    expect(next.anchorOpenTime).toBe(klines[89].openTime);
    expect(resolveWindow(klines, next)).toEqual({ startIdx: 60, endIdx: 90, count: 30 });
  });

  it("panning back to the newest candle resumes following live", () => {
    const anchored: ChartView = { candlesVisible: 30, anchorOpenTime: klines[89].openTime };
    const next = panView(klines, anchored, -10);
    expect(next.anchorOpenTime).toBeNull();
  });

  it("cannot pan past the oldest candle", () => {
    const next = panView(klines, follow(30), 999);
    expect(resolveWindow(klines, next).startIdx).toBe(0);
  });

  it("cannot pan past the newest candle", () => {
    const next = panView(klines, follow(30), -999);
    expect(next.anchorOpenTime).toBeNull();
  });
});
