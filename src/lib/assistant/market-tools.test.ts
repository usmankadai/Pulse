import { describe, expect, it } from "vitest";
import type { DepthUpdate, KlineUpdate, MiniTickerUpdate, TradeUpdate } from "../engine/binance-streams";
import {
  candlesSummary,
  indicatorResult,
  orderBookSummary,
  roundPrice,
  shortWindow,
  symbolSnapshot,
  topMovers,
  tradesSummary,
} from "./market-tools";
import { computeIndicator, indicatorSeries } from "../indicators";

function ticker(symbol: string, open: number, last: number, quoteVolume: number): MiniTickerUpdate {
  return {
    symbol,
    eventTime: 0,
    lastPrice: last,
    openPrice: open,
    highPrice: Math.max(open, last),
    lowPrice: Math.min(open, last),
    baseVolume: 1,
    quoteVolume,
  };
}

function kline(i: number, close: number, volume = 1): KlineUpdate {
  return {
    symbol: "BTCUSDT",
    openTime: i * 60_000,
    closeTime: i * 60_000 + 59_999,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume,
    trades: 1,
    isClosed: true,
  };
}

const tickers = [
  ticker("BTCUSDT", 100, 101, 5_000), // +1%
  ticker("SOLUSDT", 100, 110, 3_000), // +10%
  ticker("ARBUSDT", 100, 90, 2_000), // -10%
  ticker("DOGEUSDT", 100, 120, 10), // +20%, but tiny volume
  ticker("ETHBTC", 100, 150, 9_000), // not USDT
];

describe("topMovers", () => {
  const noHistory = () => undefined;

  it("narrows to the most traded USDT pairs before ranking by change", () => {
    const result = topMovers(tickers, noHistory, {
      quote: "USDT",
      universe: "top50",
      rank_by: "change",
      direction: "gainers",
      limit: 2,
    });
    expect(result.rows.map((r) => r.symbol)).toEqual(["DOGEUSDT", "SOLUSDT"]);
    expect(result.symbols_considered).toBe(4);
  });

  it("ranks losers and respects quote=all", () => {
    const result = topMovers(tickers, noHistory, {
      quote: "all",
      universe: "all",
      rank_by: "change",
      direction: "losers",
      limit: 1,
    });
    expect(result.rows[0].symbol).toBe("ARBUSDT");
  });

  it("ranks by volume and adds the 2-minute change", () => {
    const result = topMovers(tickers, (s) => (s === "BTCUSDT" ? [100, 102] : undefined), {
      quote: "USDT",
      universe: "all",
      rank_by: "volume",
      direction: "gainers",
      limit: 1,
    });
    expect(result.rows[0]).toMatchObject({ symbol: "BTCUSDT", change_2m_pct: 2, change_24h_pct: 1 });
  });
});

describe("symbolSnapshot", () => {
  it("ranks volume among USDT pairs only", () => {
    expect(symbolSnapshot(tickers[1], undefined, tickers).volume_rank_among_usdt_pairs).toBe(2);
    expect(symbolSnapshot(tickers[4], undefined, tickers).volume_rank_among_usdt_pairs).toBeNull();
  });
});

describe("shortWindow", () => {
  it("needs two samples", () => {
    expect(shortWindow([5]).change_pct).toBeNull();
    expect(shortWindow([100, 90, 110])).toEqual({ samples: 3, change_pct: 10, high: 110, low: 90 });
  });
});

describe("orderBookSummary", () => {
  const depth: DepthUpdate = {
    lastUpdateId: 1,
    bids: [
      { price: 99.99, quantity: 3 },
      { price: 99.5, quantity: 1 },
      { price: 98, quantity: 4 },
    ],
    asks: [
      { price: 100.01, quantity: 1 },
      { price: 100.4, quantity: 1 },
    ],
  };

  it("computes spread, imbalance and depth bands", () => {
    const result = orderBookSummary(depth);
    expect(result).toMatchObject({
      best_bid: 99.99,
      best_ask: 100.01,
      mid: 100,
      spread_bps: 2,
      bid_qty_top_levels: 8,
      ask_qty_top_levels: 2,
      imbalance: 0.6,
      qty_within_0_1_pct: { bids: 3, asks: 1 },
      qty_within_0_5_pct: { bids: 4, asks: 2 },
    });
  });

  it("reports an empty book", () => {
    expect(orderBookSummary({ lastUpdateId: 1, bids: [], asks: [] })).toEqual({ empty: true });
  });
});

describe("tradesSummary", () => {
  const trade = (price: number, quantity: number, isBuyerMaker: boolean, t: number): TradeUpdate => ({
    symbol: "BTCUSDT",
    tradeId: t,
    price,
    quantity,
    tradeTime: t * 1000,
    isBuyerMaker,
  });

  it("splits buys from sells by aggressor and computes VWAP", () => {
    const result = tradesSummary([trade(100, 1, false, 0), trade(110, 3, true, 10)]);
    expect(result).toMatchObject({
      count: 2,
      span_seconds: 10,
      vwap: 107.5,
      buy_share_by_size_pct: 25,
      largest_trade: { price: 110, size: 3, side: "sell" },
    });
  });

  it("handles no trades", () => {
    expect(tradesSummary([])).toEqual({ count: 0 });
  });
});

describe("candlesSummary", () => {
  it("returns the last N candles and their range", () => {
    const klines = [kline(0, 10), kline(1, 12), kline(2, 11)];
    const result = candlesSummary(klines, 2);
    expect(result).toMatchObject({ count: 2, available: 3, high: 13, low: 10, change_pct: -8.33 });
  });
});

describe("computeIndicator", () => {
  const klines = [10, 11, 12, 13, 14].map((c, i) => kline(i, c));

  it("SMA averages the last N closes", () => {
    expect(computeIndicator(klines, "sma", 3)).toBe(13);
  });

  it("EMA weights recent closes more than SMA", () => {
    const ema = computeIndicator(klines, "ema", 3);
    expect(ema).not.toBeNull();
    expect(ema!).toBeGreaterThan(12); // seed SMA(10,11,12)=11, then 12, 13
    expect(ema!).toBeCloseTo(13, 5);
  });

  it("RSI is 100 when price only rises and needs period + 1 closes", () => {
    expect(computeIndicator(klines, "rsi", 4)).toBe(100);
    expect(computeIndicator(klines, "rsi", 5)).toBeNull();
  });

  it("RSI sits at 50 for equal gains and losses", () => {
    const zigzag = [10, 11, 10, 11, 10].map((c, i) => kline(i, c));
    expect(computeIndicator(zigzag, "rsi", 4)).toBe(50);
  });

  it("VWAP weights the typical price by volume", () => {
    const weighted = [kline(0, 10, 1), kline(1, 20, 3)];
    expect(computeIndicator(weighted, "vwap", 2)).toBe(17.5);
  });

  it("explains when there isn't enough history", () => {
    expect(indicatorResult(klines, "sma", 50)).toMatchObject({ value: null });
  });
});

describe("roundPrice", () => {
  it("keeps 8 significant digits", () => {
    expect(roundPrice(97410.123456)).toBe(97410.123);
    expect(roundPrice(0.0000213456789)).toBe(0.000021345679);
  });
});

describe("indicatorSeries", () => {
  const klines = [10, 11, 12, 13, 14, 15].map((c, i) => kline(i, c, i + 1));

  it("matches computeIndicator at the latest candle", () => {
    for (const kind of ["sma", "ema", "vwap"] as const) {
      const series = indicatorSeries(klines, kind, 3);
      expect(series.at(-1)).toBeCloseTo(computeIndicator(klines, kind, 3)!, 9);
    }
  });

  it("is null until a full window has passed", () => {
    expect(indicatorSeries(klines, "sma", 3).slice(0, 3)).toEqual([null, null, 11]);
    expect(indicatorSeries(klines, "sma", 10)).toEqual(new Array(6).fill(null));
  });
});
