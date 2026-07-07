/**
 * Binance spot WebSocket market stream contracts: wire types exactly as
 * Binance sends them (single-letter keys, numeric values as strings), domain
 * types the rest of the app consumes, and the parsers between them.
 * Hand-written from the Binance API docs; no codegen, no `any`.
 */

// ---------------------------------------------------------------------------
// Wire types (payloads as documented at binance-docs.github.io)
// ---------------------------------------------------------------------------

/** One element of a `!miniTicker@arr` push (24hr rolling-window mini-ticker). */
export interface RawMiniTicker {
  e: "24hrMiniTicker";
  E: number; // event time (ms epoch)
  s: string; // symbol, e.g. "BTCUSDT"
  c: string; // latest price
  o: string; // open price 24h ago
  h: string; // 24h high
  l: string; // 24h low
  v: string; // 24h base asset volume
  q: string; // 24h quote asset volume
}

/** `<symbol>@trade`: one executed trade. */
export interface RawTrade {
  e: "trade";
  E: number; // event time (ms epoch)
  s: string; // symbol
  t: number; // trade id
  p: string; // price
  q: string; // quantity
  T: number; // trade time (ms epoch)
  m: boolean; // buyer is the market maker (true => sell-side aggressor)
}

/**
 * `<symbol>@depth20@100ms`: partial book depth snapshot.
 * Unlike the other streams this payload carries no `e` or `s` field, which is
 * one reason the manager uses the combined-stream endpoint: the envelope's
 * stream name is the only way to attribute this message to a symbol.
 */
export interface RawDepth {
  lastUpdateId: number;
  bids: [price: string, quantity: string][]; // best (highest) bid first
  asks: [price: string, quantity: string][]; // best (lowest) ask first
}

/** `<symbol>@kline_1m`: the in-progress (or just-closed) candlestick. */
export interface RawKline {
  e: "kline";
  E: number; // event time (ms epoch)
  s: string; // symbol
  k: {
    t: number; // kline open time
    T: number; // kline close time
    s: string; // symbol
    i: string; // interval, e.g. "1m"
    o: string; // open
    c: string; // close
    h: string; // high
    l: string; // low
    v: string; // base asset volume
    n: number; // number of trades
    x: boolean; // is this kline closed?
    q: string; // quote asset volume
  };
}

/** Envelope used by the combined-stream endpoint (`/stream?streams=`). */
export interface CombinedStreamMessage {
  stream: string;
  data: unknown;
}

// ---------------------------------------------------------------------------
// Domain types (what the rest of the app consumes)
// ---------------------------------------------------------------------------

export interface MiniTickerUpdate {
  symbol: string;
  eventTime: number;
  lastPrice: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  baseVolume: number;
  quoteVolume: number;
}

export interface TradeUpdate {
  symbol: string;
  tradeId: number;
  price: number;
  quantity: number;
  tradeTime: number;
  /** true => the aggressor was a seller (tape convention: paint it red). */
  isBuyerMaker: boolean;
}

export interface DepthLevel {
  price: number;
  quantity: number;
}

export interface DepthUpdate {
  lastUpdateId: number;
  bids: DepthLevel[]; // best bid first
  asks: DepthLevel[]; // best ask first
}

export interface KlineUpdate {
  symbol: string;
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades: number;
  isClosed: boolean;
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

export function parseMiniTicker(raw: RawMiniTicker): MiniTickerUpdate {
  return {
    symbol: raw.s,
    eventTime: raw.E,
    lastPrice: Number(raw.c),
    openPrice: Number(raw.o),
    highPrice: Number(raw.h),
    lowPrice: Number(raw.l),
    baseVolume: Number(raw.v),
    quoteVolume: Number(raw.q),
  };
}

export function parseTrade(raw: RawTrade): TradeUpdate {
  return {
    symbol: raw.s,
    tradeId: raw.t,
    price: Number(raw.p),
    quantity: Number(raw.q),
    tradeTime: raw.T,
    isBuyerMaker: raw.m,
  };
}

export function parseDepth(raw: RawDepth): DepthUpdate {
  return {
    lastUpdateId: raw.lastUpdateId,
    bids: raw.bids.map(([price, quantity]) => ({ price: Number(price), quantity: Number(quantity) })),
    asks: raw.asks.map(([price, quantity]) => ({ price: Number(price), quantity: Number(quantity) })),
  };
}

export function parseKline(raw: RawKline): KlineUpdate {
  const k = raw.k;
  return {
    symbol: raw.s,
    openTime: k.t,
    closeTime: k.T,
    open: Number(k.o),
    high: Number(k.h),
    low: Number(k.l),
    close: Number(k.c),
    volume: Number(k.v),
    trades: k.n,
    isClosed: k.x,
  };
}

// ---------------------------------------------------------------------------
// Stream names
// ---------------------------------------------------------------------------

export const streamNames = {
  allMiniTickers: "!miniTicker@arr",
  trade: (symbol: string) => `${symbol.toLowerCase()}@trade`,
  depth20: (symbol: string) => `${symbol.toLowerCase()}@depth20@100ms`,
  kline1m: (symbol: string) => `${symbol.toLowerCase()}@kline_1m`,
};
