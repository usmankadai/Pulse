/**
 * Which tickers the market grid shows, in order: search, quote filter, sort
 * and row limit applied to the live snapshot. Pure, so the grid and the
 * assistant (which needs to know whether a row it highlights is on screen)
 * agree on exactly the same rows.
 */
import type { MiniTickerUpdate } from "./engine/binance-streams";
import { changePercent } from "./format";
import type { QuoteFilter, RowLimit, SortDir, SortKey } from "./view-store";

export interface GridQuery {
  readonly query: string;
  readonly quote: QuoteFilter;
  readonly limit: RowLimit;
  readonly sortKey: SortKey;
  readonly sortDir: SortDir;
}

function metric(ticker: MiniTickerUpdate, key: SortKey): number {
  switch (key) {
    case "price":
      return ticker.lastPrice;
    case "change":
      return changePercent(ticker);
    case "volume":
      return ticker.quoteVolume;
  }
}

export function selectRows(tickers: Iterable<MiniTickerUpdate>, grid: GridQuery): MiniTickerUpdate[] {
  let rows = [...tickers];
  const needle = grid.query.trim().toUpperCase();
  if (needle !== "") {
    // A search means "find this symbol, wherever it is": it overrides the
    // quote filter and the row limit rather than hiding matches.
    rows = rows.filter((t) => t.symbol.includes(needle));
  } else if (grid.quote !== "all") {
    rows = rows.filter((t) => t.symbol.endsWith(grid.quote));
  }
  const dir = grid.sortDir === "desc" ? -1 : 1;
  rows.sort((a, b) => dir * (metric(a, grid.sortKey) - metric(b, grid.sortKey)));
  if (needle !== "" || grid.limit === "all") return rows;
  return rows.slice(0, grid.limit);
}
