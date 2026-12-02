/**
 * Pure calculations behind the assistant's read tools. Each takes data the
 * app already holds (tickers, sparkline history, the top-20 book, the trade
 * and candle ring buffers) and returns a small, JSON-ready summary for the
 * model. No React, no I/O, no clock, so every number the assistant quotes is
 * unit-tested here.
 */
import type {
  DepthUpdate,
  KlineUpdate,
  MiniTickerUpdate,
  TradeUpdate,
} from "../engine/binance-streams";
import { changePercent } from "../format";

/** Round to a fixed number of decimals; keeps tool results short for the model. */
export function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Prices keep 8 significant digits: enough for 0.00002134, short for 97410.5. */
export function roundPrice(value: number): number {
  return Number(value.toPrecision(8));
}

function pctChange(from: number, to: number): number | null {
  return from === 0 ? null : round(((to - from) / from) * 100, 2);
}

/** Change over the sparkline window (~2 minutes at the 1Hz ticker cadence). */
export function shortWindow(history: readonly number[] | undefined): {
  samples: number;
  change_pct: number | null;
  high: number | null;
  low: number | null;
} {
  if (!history || history.length < 2) return { samples: history?.length ?? 0, change_pct: null, high: null, low: null };
  return {
    samples: history.length,
    change_pct: pctChange(history[0], history[history.length - 1]),
    high: roundPrice(Math.max(...history)),
    low: roundPrice(Math.min(...history)),
  };
}

export interface TopMoversInput {
  quote: "USDT" | "all";
  universe: "top50" | "top200" | "all";
  rank_by: "change" | "volume";
  direction: "gainers" | "losers";
  limit: number;
}

const UNIVERSE_SIZE = { top50: 50, top200: 200, all: Infinity } as const;

export function topMovers(
  tickers: Iterable<MiniTickerUpdate>,
  historyFor: (symbol: string) => readonly number[] | undefined,
  input: TopMoversInput,
) {
  let rows = [...tickers];
  if (input.quote === "USDT") rows = rows.filter((t) => t.symbol.endsWith("USDT"));
  const scanned = rows.length;
  rows.sort((a, b) => b.quoteVolume - a.quoteVolume);
  rows = rows.slice(0, UNIVERSE_SIZE[input.universe]);
  if (input.rank_by === "change") {
    const sign = input.direction === "gainers" ? -1 : 1;
    rows.sort((a, b) => sign * (changePercent(a) - changePercent(b)));
  }
  return {
    scope: `${input.quote === "USDT" ? "USDT pairs" : "all pairs"}, ${input.universe} by 24h quote volume`,
    symbols_considered: Math.min(scanned, UNIVERSE_SIZE[input.universe]),
    rows: rows.slice(0, input.limit).map((t) => ({
      symbol: t.symbol,
      last_price: roundPrice(t.lastPrice),
      change_24h_pct: round(changePercent(t), 2),
      quote_volume_24h: Math.round(t.quoteVolume),
      change_2m_pct: shortWindow(historyFor(t.symbol)).change_pct,
    })),
  };
}

export function symbolSnapshot(
  ticker: MiniTickerUpdate,
  history: readonly number[] | undefined,
  allTickers: Iterable<MiniTickerUpdate>,
) {
  let volumeRank: number | null = null;
  if (ticker.symbol.endsWith("USDT")) {
    volumeRank = 1;
    for (const other of allTickers) {
      if (other.symbol.endsWith("USDT") && other.quoteVolume > ticker.quoteVolume) volumeRank++;
    }
  }
  return {
    symbol: ticker.symbol,
    last_price: roundPrice(ticker.lastPrice),
    open_24h: roundPrice(ticker.openPrice),
    high_24h: roundPrice(ticker.highPrice),
    low_24h: roundPrice(ticker.lowPrice),
    change_24h_pct: round(changePercent(ticker), 2),
    base_volume_24h: round(ticker.baseVolume, 4),
    quote_volume_24h: Math.round(ticker.quoteVolume),
    volume_rank_among_usdt_pairs: volumeRank,
    last_2_minutes: shortWindow(history),
  };
}

export function orderBookSummary(depth: DepthUpdate) {
  const bestBid = depth.bids[0];
  const bestAsk = depth.asks[0];
  if (!bestBid || !bestAsk) return { empty: true as const };
  const mid = (bestBid.price + bestAsk.price) / 2;
  const sum = (levels: DepthUpdate["bids"], within: number | null) =>
    levels
      .filter((l) => within === null || Math.abs(l.price - mid) / mid <= within)
      .reduce((total, l) => total + l.quantity, 0);
  const bidQty = sum(depth.bids, null);
  const askQty = sum(depth.asks, null);
  const spread = bestAsk.price - bestBid.price;
  return {
    best_bid: roundPrice(bestBid.price),
    best_ask: roundPrice(bestAsk.price),
    mid: roundPrice(mid),
    spread: roundPrice(spread),
    // Significant digits, not decimals: BTC trades at ~0.002 bps, which 2dp would round to 0.
    spread_bps: Number(((spread / mid) * 10_000).toPrecision(3)),
    levels_per_side: Math.min(depth.bids.length, depth.asks.length),
    bid_qty_top_levels: round(bidQty, 6),
    ask_qty_top_levels: round(askQty, 6),
    /** -1 (all asks) … +1 (all bids). */
    imbalance: bidQty + askQty === 0 ? 0 : round((bidQty - askQty) / (bidQty + askQty), 3),
    qty_within_0_1_pct: { bids: round(sum(depth.bids, 0.001), 6), asks: round(sum(depth.asks, 0.001), 6) },
    qty_within_0_5_pct: { bids: round(sum(depth.bids, 0.005), 6), asks: round(sum(depth.asks, 0.005), 6) },
    top_bids: depth.bids.slice(0, 5).map((l) => [roundPrice(l.price), l.quantity]),
    top_asks: depth.asks.slice(0, 5).map((l) => [roundPrice(l.price), l.quantity]),
  };
}

export function tradesSummary(trades: readonly TradeUpdate[]) {
  if (trades.length === 0) return { count: 0 };
  let buyQty = 0;
  let totalQty = 0;
  let notional = 0;
  let largest = trades[0];
  for (const t of trades) {
    totalQty += t.quantity;
    notional += t.price * t.quantity;
    // isBuyerMaker: the buyer rested on the book, so the seller was the aggressor.
    if (!t.isBuyerMaker) buyQty += t.quantity;
    if (t.quantity > largest.quantity) largest = t;
  }
  const first = trades[0];
  const last = trades[trades.length - 1];
  return {
    count: trades.length,
    span_seconds: round((last.tradeTime - first.tradeTime) / 1000, 1),
    last_price: roundPrice(last.price),
    vwap: totalQty === 0 ? null : roundPrice(notional / totalQty),
    buy_share_by_size_pct: totalQty === 0 ? null : round((buyQty / totalQty) * 100, 1),
    total_size: round(totalQty, 6),
    largest_trade: {
      price: roundPrice(largest.price),
      size: largest.quantity,
      side: largest.isBuyerMaker ? "sell" : "buy",
      time: new Date(largest.tradeTime).toISOString(),
    },
  };
}

export function candlesSummary(klines: readonly KlineUpdate[], count: number) {
  const recent = klines.slice(-count);
  if (recent.length === 0) return { count: 0 };
  return {
    interval: "1m",
    count: recent.length,
    available: klines.length,
    from: new Date(recent[0].openTime).toISOString(),
    to: new Date(recent[recent.length - 1].closeTime).toISOString(),
    high: roundPrice(Math.max(...recent.map((k) => k.high))),
    low: roundPrice(Math.min(...recent.map((k) => k.low))),
    change_pct: pctChange(recent[0].open, recent[recent.length - 1].close),
    total_volume: round(
      recent.reduce((total, k) => total + k.volume, 0),
      4,
    ),
    columns: ["open_time", "open", "high", "low", "close", "volume"],
    candles: recent.map((k) => [
      new Date(k.openTime).toISOString().slice(11, 16),
      roundPrice(k.open),
      roundPrice(k.high),
      roundPrice(k.low),
      roundPrice(k.close),
      round(k.volume, 4),
    ]),
  };
}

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

export function indicatorResult(klines: readonly KlineUpdate[], kind: IndicatorKind, period: number) {
  const value = computeIndicator(klines, kind, period);
  const last = klines[klines.length - 1];
  return {
    indicator: kind,
    period,
    interval: "1m",
    candles_available: klines.length,
    value: value === null ? null : kind === "rsi" ? round(value, 2) : roundPrice(value),
    last_close: last ? roundPrice(last.close) : null,
    as_of_candle: last ? new Date(last.openTime).toISOString() : null,
    note:
      value === null
        ? `Not enough candles: needs ${kind === "rsi" ? period + 1 : period}, has ${klines.length}.`
        : "Includes the latest candle, which may still be in progress.",
  };
}
