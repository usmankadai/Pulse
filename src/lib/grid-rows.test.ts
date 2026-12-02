import { describe, expect, it } from "vitest";
import type { MiniTickerUpdate } from "./engine/binance-streams";
import { selectRows, type GridQuery } from "./grid-rows";

const t = (symbol: string, open: number, last: number, quoteVolume: number): MiniTickerUpdate => ({
  symbol,
  eventTime: 0,
  lastPrice: last,
  openPrice: open,
  highPrice: last,
  lowPrice: last,
  baseVolume: 1,
  quoteVolume,
});

const tickers = [t("BTCUSDT", 100, 101, 900), t("SOLUSDT", 10, 12, 300), t("ETHBTC", 1, 0.9, 999), t("ARBUSDT", 1, 0.8, 100)];
const base: GridQuery = { query: "", quote: "USDT", limit: 50, sortKey: "volume", sortDir: "desc" };

describe("selectRows", () => {
  it("filters by quote and sorts by volume", () => {
    expect(selectRows(tickers, base).map((r) => r.symbol)).toEqual(["BTCUSDT", "SOLUSDT", "ARBUSDT"]);
  });

  it("sorts by change in either direction", () => {
    const up = selectRows(tickers, { ...base, sortKey: "change", sortDir: "desc" });
    expect(up[0].symbol).toBe("SOLUSDT");
    const down = selectRows(tickers, { ...base, sortKey: "change", sortDir: "asc" });
    expect(down[0].symbol).toBe("ARBUSDT");
  });

  it("search overrides the quote filter and the limit", () => {
    expect(selectRows(tickers, { ...base, query: "eth", limit: 50 }).map((r) => r.symbol)).toEqual(["ETHBTC"]);
  });
});
