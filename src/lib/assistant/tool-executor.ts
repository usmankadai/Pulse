/**
 * Runs a checked tool call against the app's live state and returns the
 * JSON string sent back to the model. Read tools query the stores; action
 * tools dispatch the same viewStore commands the UI's own controls use.
 * Refuses while the market feed isn't live, so the assistant can never answer
 * from stale prices, and asks the user before reading their holdings.
 */
import { marketStore } from "../engine/market-store";
import { pairFeeds, waitForFeed } from "../engine/pair-feed-registry";
import type { PairFeed } from "../engine/pair-feed";
import { portfolioStore } from "../engine/portfolio-store";
import { getSocketManager } from "../engine/socket-manager";
import { selectRows } from "../grid-rows";
import { computePortfolio } from "../portfolio";
import { settingsStore } from "../settings-store";
import { viewStore, type RowLimit, type ViewState } from "../view-store";
import {
  candlesSummary,
  indicatorResult,
  orderBookSummary,
  round,
  roundPrice,
  symbolSnapshot,
  topMovers,
  tradesSummary,
} from "./market-tools";
import type { ToolCall } from "./tool-input";

export interface ToolResult {
  content: string;
  isError: boolean;
}

export interface ToolContext {
  /** Shows the consent card and resolves with the user's answer. */
  requestHoldingsAccess: () => Promise<boolean>;
}

/** How long to wait for a pair's first book or candles when its feed starts cold. */
const FEED_WARMUP_MS = 5_000;
/** Keep a feed the assistant started running briefly, so follow-up calls on the same pair are instant. */
const FEED_LINGER_MS = 30_000;

const ok = (data: object): ToolResult => ({
  content: JSON.stringify({ as_of: new Date().toISOString(), ...data }),
  isError: false,
});
const fail = (error: string, detail?: string): ToolResult => ({
  content: JSON.stringify({ error, ...(detail ? { detail } : {}) }),
  isError: true,
});

/** Hold a pair's feed until it has what `ready` needs, run `read`, then let it linger and release. */
async function withFeed(
  symbol: string,
  ready: (feed: PairFeed) => boolean,
  read: (feed: PairFeed) => ToolResult,
): Promise<ToolResult> {
  const feed = pairFeeds.feedFor(symbol);
  const release = pairFeeds.retain(feed);
  try {
    const warm = await waitForFeed(feed, ready, FEED_WARMUP_MS);
    if (!warm) return fail("no_data", `No data arrived for ${symbol} within ${FEED_WARMUP_MS / 1000}s.`);
    return read(feed);
  } finally {
    setTimeout(release, FEED_LINGER_MS);
  }
}

export async function executeTool(call: ToolCall, context: ToolContext): Promise<ToolResult> {
  const connection = getSocketManager().getState();
  if (connection !== "connected") {
    return fail(
      "feed_not_live",
      `The market feed is ${connection}. Prices on screen may be stale, so no market data is available right now.`,
    );
  }

  if ("symbol" in call.input && !marketStore.getTicker(call.input.symbol)) {
    return fail("unknown_symbol", `${call.input.symbol} is not a live Binance spot symbol.`);
  }

  const history = (symbol: string) => marketStore.getPriceHistory(symbol)?.toArray();

  switch (call.name) {
    case "get_top_movers":
      return ok(topMovers(marketStore.getAll().values(), history, call.input));

    case "get_symbol_snapshot": {
      const ticker = marketStore.getTicker(call.input.symbol);
      if (!ticker) return fail("unknown_symbol");
      return ok(symbolSnapshot(ticker, history(ticker.symbol), marketStore.getAll().values()));
    }

    case "get_order_book":
      return withFeed(
        call.input.symbol,
        (feed) => feed.depth !== null,
        (feed) => (feed.depth ? ok(orderBookSummary(feed.depth)) : fail("no_data")),
      );

    case "get_recent_trades":
      return withFeed(
        call.input.symbol,
        (feed) => feed.trades.size > 0,
        (feed) => ok(tradesSummary(feed.trades.toArray())),
      );

    case "get_candles": {
      const { count } = call.input;
      return withFeed(
        call.input.symbol,
        (feed) => feed.klines.size >= Math.min(count, 2),
        (feed) => ok(candlesSummary(feed.klines.toArray(), count)),
      );
    }

    case "compute_indicator": {
      const { indicator, period } = call.input;
      return withFeed(
        call.input.symbol,
        // The REST seed brings ~960 candles; wait for it rather than answer from a handful of live ones.
        (feed) => feed.klines.size > period,
        (feed) => ok(indicatorResult(feed.klines.toArray(), indicator, period)),
      );
    }

    case "get_dashboard_state":
      return ok(dashboardState(viewStore.getSnapshot()));

    case "open_pair":
      viewStore.dispatch({ type: "openPair", symbol: call.input.symbol });
      return done();

    case "close_pair":
      viewStore.dispatch({ type: "closePair" });
      return done();

    case "set_chart_view":
      if (viewStore.getSnapshot().selectedSymbol === null) {
        return fail("no_pair_open", "Open a pair first with open_pair.");
      }
      viewStore.dispatch({ type: "setChartExpanded", expanded: call.input.mode === "full" });
      return done();

    case "set_grid_view": {
      const { quote, rows, sort_by, sort_dir } = call.input;
      const view = viewStore.getSnapshot();
      if (quote !== "keep") viewStore.dispatch({ type: "setQuote", quote });
      if (rows !== "keep") viewStore.dispatch({ type: "setLimit", limit: LIMITS[rows] });
      if (sort_by !== "keep" || sort_dir !== "keep") {
        viewStore.dispatch({
          type: "setSort",
          key: sort_by === "keep" ? view.sortKey : sort_by,
          dir: sort_dir === "keep" ? view.sortDir : sort_dir,
        });
      }
      return done();
    }

    case "search_symbols":
      viewStore.dispatch({ type: "setQuery", query: call.input.query });
      return done();

    case "highlight_rows": {
      const unknown = call.input.symbols.filter((s) => !marketStore.getTicker(s));
      if (unknown.length > 0) return fail("unknown_symbol", `Not live Binance spot symbols: ${unknown.join(", ")}.`);
      viewStore.dispatch({ type: "setHighlights", symbols: call.input.symbols });
      const visible = new Set(visibleSymbols(viewStore.getSnapshot()));
      const hidden = call.input.symbols.filter((s) => !visible.has(s));
      return done(
        hidden.length > 0
          ? { not_visible_with_current_filters: hidden, hint: "Use set_grid_view or search_symbols to bring them into view." }
          : {},
      );
    }

    case "add_chart_overlay":
      if (viewStore.getSnapshot().selectedSymbol === null) {
        return fail("no_pair_open", "Open a pair first with open_pair.");
      }
      viewStore.dispatch({ type: "addOverlay", overlay: call.input });
      return done();

    case "clear_chart_overlays":
      viewStore.dispatch({ type: "clearOverlays" });
      return done();

    case "get_portfolio": {
      if (settingsStore.getSnapshot().holdingsAccess === "never") {
        return fail("not_allowed", "The user has turned off holdings access in Settings.");
      }
      const allowed = await context.requestHoldingsAccess();
      if (!allowed) return fail("not_allowed", "The user declined to share their holdings in this chat.");
      portfolioStore.load();
      const summary = computePortfolio(portfolioStore.getHoldings(), (symbol) =>
        marketStore.getTicker(symbol),
      );
      return ok({
        currency: "USDT",
        total_value: round(summary.totalValue, 2),
        day_change: round(summary.dayChange, 2),
        day_change_pct: round(summary.dayChangePct, 2),
        unrealized_pnl: round(summary.totalUnrealizedPnl, 2),
        ...(summary.positions.length === 0 && {
          note: "No holdings have been added in Pulse's Portfolio panel yet. Holdings are entered by hand; Pulse isn't linked to any exchange account.",
        }),
        positions: summary.positions.map((p) => ({
          asset: p.asset,
          quantity: p.quantity,
          priced: p.priced,
          price: roundPrice(p.price),
          value: round(p.value, 2),
          weight_pct: round(p.weight * 100, 1),
          change_24h_pct: round(p.change24hPct, 2),
          day_change: round(p.dayChange, 2),
          unrealized_pnl: p.costBasis > 0 ? round(p.unrealizedPnl, 2) : null,
        })),
      });
    }
  }
}

const LIMITS: Record<"top50" | "top200" | "all", RowLimit> = { top50: 50, top200: 200, all: "all" };

/** The top of the grid as the user sees it now (rows beyond the first screens add nothing for the model). */
function visibleSymbols(view: ViewState): string[] {
  return selectRows(marketStore.getAll().values(), view).map((t) => t.symbol);
}

function dashboardState(view: ViewState) {
  const rows = visibleSymbols(view);
  return {
    open_pair: view.selectedSymbol,
    chart_mode: view.selectedSymbol === null ? null : view.chartExpanded ? "full" : "compact",
    chart_overlays: view.overlays,
    grid: {
      quote: view.quote,
      rows: view.limit,
      rows_meaning: "the first N rows of the current sort, after the quote filter",
      sort_by: view.sortKey,
      sort_dir: view.sortDir,
      search: view.query === "" ? null : view.query,
      row_count: rows.length,
      top_symbols: rows.slice(0, 15),
    },
    highlighted_rows: view.highlighted,
  };
}

/** Result for an action tool: what the dashboard shows after the change. */
function done(extra: object = {}): ToolResult {
  return ok({ applied: true, ...extra, dashboard: dashboardState(viewStore.getSnapshot()) });
}
