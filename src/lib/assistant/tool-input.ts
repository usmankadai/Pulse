/**
 * Checks a tool call's input before the browser runs it. The API already
 * enforces the strict schemas; this is the second line, because tool input is
 * model output and the tools read live app state. Returns the typed input, or
 * an error message to send back to the model.
 */
import type { IndicatorKind, TopMoversInput } from "./market-tools";
import { TOOL_NAMES, type ToolName } from "./tool-definitions";

export type ToolCall =
  | { name: "get_top_movers"; input: TopMoversInput }
  | { name: "get_symbol_snapshot"; input: { symbol: string } }
  | { name: "get_order_book"; input: { symbol: string } }
  | { name: "get_recent_trades"; input: { symbol: string } }
  | { name: "get_candles"; input: { symbol: string; count: number } }
  | { name: "compute_indicator"; input: { symbol: string; indicator: IndicatorKind; period: number } }
  | { name: "get_portfolio"; input: Record<string, never> };

type Parsed = { ok: true; call: ToolCall } | { ok: false; error: string };

const SYMBOL = /^[A-Z0-9]{2,20}$/;

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function intIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isToolName(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

export function parseToolCall(name: string, input: unknown): Parsed {
  if (!isToolName(name)) return { ok: false, error: `Unknown tool "${name}".` };
  if (typeof input !== "object" || input === null) return { ok: false, error: "Input must be an object." };
  const r = input as Record<string, unknown>; // narrowed to a non-null object just above
  const symbol = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
  const badSymbol = { ok: false as const, error: "symbol must be a Binance symbol like BTCUSDT." };

  switch (name) {
    case "get_top_movers":
      if (
        !oneOf(r.quote, ["USDT", "all"] as const) ||
        !oneOf(r.universe, ["top50", "top200", "all"] as const) ||
        !oneOf(r.rank_by, ["change", "volume"] as const) ||
        !oneOf(r.direction, ["gainers", "losers"] as const) ||
        !intIn(r.limit, 1, 20)
      ) {
        return { ok: false, error: "Invalid get_top_movers input." };
      }
      return {
        ok: true,
        call: {
          name,
          input: { quote: r.quote, universe: r.universe, rank_by: r.rank_by, direction: r.direction, limit: r.limit },
        },
      };
    case "get_symbol_snapshot":
    case "get_order_book":
    case "get_recent_trades":
      return SYMBOL.test(symbol) ? { ok: true, call: { name, input: { symbol } } } : badSymbol;
    case "get_candles":
      if (!SYMBOL.test(symbol)) return badSymbol;
      if (!intIn(r.count, 1, 120)) return { ok: false, error: "count must be an integer from 1 to 120." };
      return { ok: true, call: { name, input: { symbol, count: r.count } } };
    case "compute_indicator":
      if (!SYMBOL.test(symbol)) return badSymbol;
      if (!oneOf(r.indicator, ["sma", "ema", "rsi", "vwap"] as const)) {
        return { ok: false, error: "indicator must be sma, ema, rsi or vwap." };
      }
      if (!intIn(r.period, 2, 500)) return { ok: false, error: "period must be an integer from 2 to 500." };
      return { ok: true, call: { name, input: { symbol, indicator: r.indicator, period: r.period } } };
    case "get_portfolio":
      return { ok: true, call: { name, input: {} } };
  }
}
