/**
 * The read-only tools Pulse Assistant can call, as sent to the API. Shared by
 * the server route (which fixes the tool list) and the browser (which runs
 * them). Every schema is strict with all fields required, so the API
 * guarantees well-formed input. Strict schemas can't express numeric ranges,
 * so those live in the descriptions and are enforced by tool-input.ts before
 * anything runs.
 */
import type Anthropic from "@anthropic-ai/sdk";

export const TOOL_NAMES = [
  "get_top_movers",
  "get_symbol_snapshot",
  "get_order_book",
  "get_recent_trades",
  "get_candles",
  "compute_indicator",
  "get_portfolio",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

const symbol = {
  type: "string",
  description: "Binance spot symbol in upper case, base + quote, e.g. BTCUSDT.",
} as const;

export const toolDefinitions: Anthropic.Beta.BetaTool[] = [
  {
    name: "get_top_movers",
    description:
      "Rank symbols by 24h price change or 24h quote volume, from the live 1Hz ticker. Each row also has the change over the last ~2 minutes. Use this for 'what's moving' questions.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        quote: {
          type: "string",
          enum: ["USDT", "all"],
          description: "USDT pairs only (comparable volumes), or every pair.",
        },
        universe: {
          type: "string",
          enum: ["top50", "top200", "all"],
          description: "First narrow to the N most traded pairs by 24h quote volume, or use all.",
        },
        rank_by: { type: "string", enum: ["change", "volume"] },
        direction: {
          type: "string",
          enum: ["gainers", "losers"],
          description: "For rank_by=change: biggest rises or biggest falls. For volume: highest first either way.",
        },
        limit: { type: "integer", description: "How many rows, 1 to 20." },
      },
      required: ["quote", "universe", "rank_by", "direction", "limit"],
    },
  },
  {
    name: "get_symbol_snapshot",
    description:
      "Live 24h ticker for one symbol (last, open, high, low, change, volume, volume rank among USDT pairs) plus its ~2 minute price history summary.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { symbol },
      required: ["symbol"],
    },
  },
  {
    name: "get_order_book",
    description:
      "Current top-20 order book for one symbol: best bid/ask, spread, size on each side, imbalance, depth within 0.1% and 0.5% of mid, and the top 5 levels. Only the current book is available, not its history.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { symbol },
      required: ["symbol"],
    },
  },
  {
    name: "get_recent_trades",
    description:
      "Summary of the most recent trades for one symbol (up to 200): count, time span, buy share by size, VWAP and the largest trade.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { symbol },
      required: ["symbol"],
    },
  },
  {
    name: "get_candles",
    description:
      "The most recent 1-minute candles for one symbol (up to 120), with a summary of the range. About 16 hours of 1m history exists; nothing older and no other timeframe.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        symbol,
        count: { type: "integer", description: "How many candles, 1 to 120." },
      },
      required: ["symbol", "count"],
    },
  },
  {
    name: "compute_indicator",
    description:
      "Compute SMA, EMA, RSI or VWAP over a symbol's 1-minute candles, as of the latest candle (which may still be in progress).",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        symbol,
        indicator: { type: "string", enum: ["sma", "ema", "rsi", "vwap"] },
        period: {
          type: "integer",
          description: "Number of 1m candles, 2 to 500, e.g. 14 for RSI, 20 for SMA.",
        },
      },
      required: ["symbol", "indicator", "period"],
    },
  },
  {
    name: "get_portfolio",
    description:
      "The user's own holdings valued at live prices: total value, 24h change, unrealised P&L and each position. The user is asked for permission first and may refuse.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {},
      required: [],
    },
  },
];
