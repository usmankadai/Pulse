import { describe, expect, it } from "vitest";
import type { MiniTickerUpdate } from "./engine/binance-streams";
import { baseAsset, computePortfolio, marketSymbol, type Holding } from "./portfolio";

/** Minimal ticker with just the fields valuation reads. */
function ticker(symbol: string, lastPrice: number, openPrice: number): MiniTickerUpdate {
  return {
    symbol,
    eventTime: 0,
    lastPrice,
    openPrice,
    highPrice: lastPrice,
    lowPrice: lastPrice,
    baseVolume: 0,
    quoteVolume: 0,
  };
}

/** Build a getTicker lookup from a list of tickers. */
function market(...tickers: MiniTickerUpdate[]): (symbol: string) => MiniTickerUpdate | undefined {
  const map = new Map(tickers.map((t) => [t.symbol, t]));
  return (symbol) => map.get(symbol);
}

describe("marketSymbol", () => {
  it("appends the quote asset for base assets", () => {
    expect(marketSymbol("BTC")).toBe("BTCUSDT");
  });

  it("prices the quote asset (cash) as itself", () => {
    expect(marketSymbol("USDT")).toBe("USDT");
  });
});

describe("baseAsset", () => {
  it("strips a USDT quote", () => {
    expect(baseAsset("BTCUSDT")).toBe("BTC");
  });

  it("resolves the longest matching quote first", () => {
    expect(baseAsset("USDCUSDT")).toBe("USDC"); // not "USDCUSD" + "T"
  });

  it("handles non-USDT quotes", () => {
    expect(baseAsset("ETHBTC")).toBe("ETH");
  });

  it("returns null for an unrecognised quote", () => {
    expect(baseAsset("BTCXYZ")).toBeNull();
  });
});

describe("computePortfolio", () => {
  it("values holdings against live prices and weights them", () => {
    const holdings: Holding[] = [
      { asset: "BTC", quantity: 2, avgCost: 0 },
      { asset: "ETH", quantity: 10, avgCost: 0 },
    ];
    const summary = computePortfolio(
      holdings,
      market(ticker("BTCUSDT", 50_000, 50_000), ticker("ETHUSDT", 3_000, 3_000)),
    );

    expect(summary.totalValue).toBe(130_000); // 100k + 30k
    // sorted by value desc: BTC first
    expect(summary.positions[0].asset).toBe("BTC");
    expect(summary.positions[0].weight).toBeCloseTo(100_000 / 130_000);
    expect(summary.positions[1].weight).toBeCloseTo(30_000 / 130_000);
  });

  it("treats USDT as cash valued at 1.0 with no 24h move", () => {
    const summary = computePortfolio([{ asset: "USDT", quantity: 500, avgCost: 1 }], market());
    const cash = summary.positions[0];
    expect(cash.priced).toBe(true);
    expect(cash.value).toBe(500);
    expect(cash.change24hPct).toBe(0);
    expect(summary.dayChange).toBe(0);
  });

  it("computes 24h value change from open prices", () => {
    // held 1 BTC, price moved 40k -> 50k over 24h
    const summary = computePortfolio(
      [{ asset: "BTC", quantity: 1, avgCost: 0 }],
      market(ticker("BTCUSDT", 50_000, 40_000)),
    );
    expect(summary.dayChange).toBe(10_000);
    expect(summary.dayChangePct).toBeCloseTo(25); // 10k on a 40k base
    expect(summary.positions[0].change24hPct).toBeCloseTo(25);
  });

  it("computes unrealized P&L only when a cost basis is tracked", () => {
    const summary = computePortfolio(
      [
        { asset: "BTC", quantity: 1, avgCost: 40_000 }, // tracked
        { asset: "ETH", quantity: 10, avgCost: 0 }, // untracked
      ],
      market(ticker("BTCUSDT", 50_000, 50_000), ticker("ETHUSDT", 3_000, 3_000)),
    );

    expect(summary.totalCostBasis).toBe(40_000); // ETH excluded
    expect(summary.totalUnrealizedPnl).toBe(10_000);
    expect(summary.totalUnrealizedPnlPct).toBeCloseTo(25);
    const eth = summary.positions.find((p) => p.asset === "ETH");
    expect(eth?.unrealizedPnl).toBe(0);
  });

  it("carries assets with no live market as unpriced and excludes them from totals", () => {
    const summary = computePortfolio(
      [
        { asset: "BTC", quantity: 1, avgCost: 0 },
        { asset: "WIF", quantity: 1000, avgCost: 0 }, // no ticker supplied
      ],
      market(ticker("BTCUSDT", 50_000, 50_000)),
    );

    expect(summary.totalValue).toBe(50_000);
    expect(summary.pricedCount).toBe(1);
    expect(summary.unpricedCount).toBe(1);
    const wif = summary.positions.find((p) => p.asset === "WIF");
    expect(wif?.priced).toBe(false);
    expect(wif?.value).toBe(0);
    expect(wif?.weight).toBe(0);
    // unpriced sinks below priced regardless of quantity
    expect(summary.positions[summary.positions.length - 1].asset).toBe("WIF");
  });

  it("returns zeroed totals for an empty portfolio", () => {
    const summary = computePortfolio([], market());
    expect(summary.totalValue).toBe(0);
    expect(summary.dayChangePct).toBe(0);
    expect(summary.positions).toHaveLength(0);
  });
});
