/**
 * Technical indicators over 1-minute candles: the latest value (for the
 * assistant's compute_indicator tool) and the full series (for drawing an
 * overlay on the chart). Pure and unit-tested; both use the same maths, so
 * the number the assistant quotes matches the line on the chart.
 */
import type { KlineUpdate } from "./engine/binance-streams";

export type IndicatorKind = "sma" | "ema" | "rsi" | "vwap";

/** Indicator value as of the latest candle, or null when there aren't enough candles. */
export function computeIndicator(
  klines: readonly KlineUpdate[],
  kind: IndicatorKind,
  period: number,
): number | null {
  const closes = klines.map((k) => k.close);
  switch (kind) {
    case "sma": {
      if (closes.length < period) return null;
      const window = closes.slice(-period);
      return window.reduce((a, b) => a + b, 0) / period;
    }
    case "ema": {
      if (closes.length < period) return null;
      // Seeded with the SMA of the first `period` closes, then smoothed forward.
      const k = 2 / (period + 1);
      let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
      for (let i = period; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
      return ema;
    }
    case "rsi": {
      if (closes.length < period + 1) return null;
      // Wilder's smoothing: simple average for the first period, then smoothed.
      let gain = 0;
      let loss = 0;
      for (let i = 1; i <= period; i++) {
        const diff = closes[i] - closes[i - 1];
        if (diff > 0) gain += diff;
        else loss -= diff;
      }
      gain /= period;
      loss /= period;
      for (let i = period + 1; i < closes.length; i++) {
        const diff = closes[i] - closes[i - 1];
        gain = (gain * (period - 1) + Math.max(diff, 0)) / period;
        loss = (loss * (period - 1) + Math.max(-diff, 0)) / period;
      }
      if (loss === 0) return 100;
      return 100 - 100 / (1 + gain / loss);
    }
    case "vwap": {
      if (klines.length < period) return null;
      let pv = 0;
      let volume = 0;
      for (const k of klines.slice(-period)) {
        pv += ((k.high + k.low + k.close) / 3) * k.volume;
        volume += k.volume;
      }
      return volume === 0 ? null : pv / volume;
    }
  }
}

/**
 * An indicator's value at every candle, for drawing it as a line: null until
 * enough candles have passed. SMA and VWAP are rolling windows of `period`
 * candles; EMA is seeded with the first SMA and smoothed forward, matching
 * computeIndicator's latest value.
 */
export function indicatorSeries(
  klines: readonly KlineUpdate[],
  kind: "sma" | "ema" | "vwap",
  period: number,
): (number | null)[] {
  const out: (number | null)[] = new Array(klines.length).fill(null);
  if (klines.length < period || period < 1) return out;
  switch (kind) {
    case "sma": {
      let sum = 0;
      for (let i = 0; i < klines.length; i++) {
        sum += klines[i].close;
        if (i >= period) sum -= klines[i - period].close;
        if (i >= period - 1) out[i] = sum / period;
      }
      return out;
    }
    case "ema": {
      const k = 2 / (period + 1);
      let ema = 0;
      for (let i = 0; i < period; i++) ema += klines[i].close;
      ema /= period;
      out[period - 1] = ema;
      for (let i = period; i < klines.length; i++) {
        ema = klines[i].close * k + ema * (1 - k);
        out[i] = ema;
      }
      return out;
    }
    case "vwap": {
      let pv = 0;
      let volume = 0;
      for (let i = 0; i < klines.length; i++) {
        const add = klines[i];
        pv += ((add.high + add.low + add.close) / 3) * add.volume;
        volume += add.volume;
        if (i >= period) {
          const drop = klines[i - period];
          pv -= ((drop.high + drop.low + drop.close) / 3) * drop.volume;
          volume -= drop.volume;
        }
        if (i >= period - 1) out[i] = volume > 0 ? pv / volume : null;
      }
      return out;
    }
  }
}
