/**
 * Portfolio valuation: pure functions that value a set of holdings against the
 * live market snapshot. No React, no I/O, no clock — just arithmetic over the
 * data the app already streams, so the whole thing is unit-testable and the
 * component around it is only presentation (the same split as chart-view.ts).
 *
 * The reporting currency is USDT: an asset A is priced from its `A + USDT`
 * miniTicker, and USDT itself is cash held at 1.0. Anything without a live
 * USDT market is carried as "unpriced" (shown, but excluded from totals)
 * rather than silently dropped — in a money UI a missing price must not read
 * as a zero balance.
 */
import type { MiniTickerUpdate } from "./engine/binance-streams";

/** The reporting/quote currency every holding is valued in. */
export const QUOTE_ASSET = "USDT";

/** A user's stake in one asset. `avgCost` of 0 means "cost not tracked". */
export interface Holding {
  asset: string; // base asset symbol, uppercase, e.g. "BTC"
  quantity: number;
  avgCost: number; // average entry price per unit, in USDT
}

export interface Position {
  asset: string;
  /** The USDT market used to price it, e.g. "BTCUSDT"; "USDT" for cash. */
  symbol: string;
  quantity: number;
  price: number; // current price in USDT (0 when unpriced)
  value: number; // quantity × price
  weight: number; // share of total portfolio value, 0..1
  change24hPct: number; // the asset's own 24h price move
  dayChange: number; // change in this position's value over 24h, in USDT
  costBasis: number; // quantity × avgCost (0 when cost untracked)
  unrealizedPnl: number; // value − costBasis (0 when cost untracked)
  unrealizedPnlPct: number;
  priced: boolean; // false when no live USDT market exists for the asset
}

export interface PortfolioSummary {
  positions: Position[]; // priced first (value desc), unpriced last
  totalValue: number;
  totalCostBasis: number; // only positions with a tracked cost
  totalUnrealizedPnl: number;
  totalUnrealizedPnlPct: number;
  dayChange: number; // 24h change in total value, USDT
  dayChangePct: number; // relative to total value 24h ago
  pricedCount: number;
  unpricedCount: number;
}

/** The miniTicker symbol that prices an asset in USDT. */
export function marketSymbol(asset: string): string {
  return asset === QUOTE_ASSET ? QUOTE_ASSET : `${asset}${QUOTE_ASSET}`;
}

/**
 * Quote currencies Binance concatenates onto a base asset, longest/stablecoins
 * first so "XXXUSDT" resolves to USDT rather than a shorter suffix. Used to
 * recover the base asset from a market symbol for the grid's quick-add.
 */
const KNOWN_QUOTES = [
  "USDT",
  "FDUSD",
  "USDC",
  "TUSD",
  "BUSD",
  "DAI",
  "BTC",
  "ETH",
  "BNB",
  "EUR",
  "TRY",
  "BRL",
  "GBP",
  "AUD",
];

/**
 * The base asset of a market symbol, e.g. "BTCUSDT" → "BTC", "ETHBTC" → "ETH".
 * Returns null when no known quote suffix matches, so callers can hide the
 * quick-add on symbols we can't confidently attribute to a base asset.
 */
export function baseAsset(symbol: string): string | null {
  for (const quote of KNOWN_QUOTES) {
    if (symbol.length > quote.length && symbol.endsWith(quote)) {
      return symbol.slice(0, -quote.length);
    }
  }
  return null;
}

/**
 * Value `holdings` against the current market. `getTicker` is the store's
 * lookup passed in as a dependency, keeping this function pure and testable
 * with a plain map.
 */
export function computePortfolio(
  holdings: readonly Holding[],
  getTicker: (symbol: string) => MiniTickerUpdate | undefined,
): PortfolioSummary {
  const positions: Position[] = [];
  let totalValue = 0;
  let totalCostBasis = 0;
  let totalUnrealizedPnl = 0;
  let dayChange = 0;

  for (const holding of holdings) {
    const { asset, quantity } = holding;
    const avgCost = Math.max(0, holding.avgCost);
    const symbol = marketSymbol(asset);

    // USDT is cash: priced at 1.0 with no 24h move. Everything else needs a
    // live USDT market; without one the position is carried unpriced.
    let price = 0;
    let openPrice = 0;
    let priced = false;
    if (asset === QUOTE_ASSET) {
      price = 1;
      openPrice = 1;
      priced = true;
    } else {
      const ticker = getTicker(symbol);
      if (ticker) {
        price = ticker.lastPrice;
        openPrice = ticker.openPrice;
        priced = true;
      }
    }

    const value = quantity * price;
    const costBasis = quantity * avgCost;
    // P&L only means something when a cost was actually recorded.
    const unrealizedPnl = avgCost > 0 && priced ? value - costBasis : 0;
    const change24hPct = openPrice > 0 ? ((price - openPrice) / openPrice) * 100 : 0;
    const positionDayChange = priced ? quantity * (price - openPrice) : 0;

    if (priced) {
      totalValue += value;
      dayChange += positionDayChange;
      if (avgCost > 0) {
        totalCostBasis += costBasis;
        totalUnrealizedPnl += unrealizedPnl;
      }
    }

    positions.push({
      asset,
      symbol,
      quantity,
      price,
      value,
      weight: 0, // filled once totalValue is known
      change24hPct,
      dayChange: positionDayChange,
      costBasis,
      unrealizedPnl,
      unrealizedPnlPct: avgCost > 0 && costBasis > 0 ? (unrealizedPnl / costBasis) * 100 : 0,
      priced,
    });
  }

  for (const position of positions) {
    position.weight = totalValue > 0 && position.priced ? position.value / totalValue : 0;
  }

  // Priced holdings by value desc; unpriced sink to the bottom, ordered by name
  // so the list is stable frame to frame (value ties don't reshuffle).
  positions.sort((a, b) => {
    if (a.priced !== b.priced) return a.priced ? -1 : 1;
    if (b.value !== a.value) return b.value - a.value;
    return a.asset.localeCompare(b.asset);
  });

  const valueDayAgo = totalValue - dayChange;
  return {
    positions,
    totalValue,
    totalCostBasis,
    totalUnrealizedPnl,
    totalUnrealizedPnlPct: totalCostBasis > 0 ? (totalUnrealizedPnl / totalCostBasis) * 100 : 0,
    dayChange,
    dayChangePct: valueDayAgo > 0 ? (dayChange / valueDayAgo) * 100 : 0,
    pricedCount: positions.filter((p) => p.priced).length,
    unpricedCount: positions.filter((p) => !p.priced).length,
  };
}
