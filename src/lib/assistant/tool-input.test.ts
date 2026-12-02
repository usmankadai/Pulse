import { describe, expect, it } from "vitest";
import { parseToolCall } from "./tool-input";

describe("parseToolCall", () => {
  it("accepts valid input and normalises symbols", () => {
    expect(parseToolCall("get_order_book", { symbol: " btcusdt " })).toEqual({
      ok: true,
      call: { name: "get_order_book", input: { symbol: "BTCUSDT" } },
    });
    expect(
      parseToolCall("compute_indicator", { symbol: "ETHUSDT", indicator: "rsi", period: 14 }),
    ).toMatchObject({ ok: true });
  });

  it("rejects unknown tools, bad symbols and out-of-range numbers", () => {
    expect(parseToolCall("place_order", {})).toMatchObject({ ok: false });
    expect(parseToolCall("get_order_book", { symbol: "btc/usdt" })).toMatchObject({ ok: false });
    expect(parseToolCall("get_candles", { symbol: "BTCUSDT", count: 500 })).toMatchObject({ ok: false });
    expect(parseToolCall("get_candles", { symbol: "BTCUSDT", count: 2.5 })).toMatchObject({ ok: false });
    expect(
      parseToolCall("compute_indicator", { symbol: "BTCUSDT", indicator: "macd", period: 14 }),
    ).toMatchObject({ ok: false });
    expect(parseToolCall("get_symbol_snapshot", null)).toMatchObject({ ok: false });
  });

  it("checks the action tools", () => {
    expect(parseToolCall("set_chart_view", { mode: "full" })).toMatchObject({ ok: true });
    expect(parseToolCall("set_chart_view", { mode: "5m" })).toMatchObject({ ok: false });
    expect(
      parseToolCall("set_grid_view", { quote: "keep", rows: "top200", sort_by: "change", sort_dir: "desc" }),
    ).toMatchObject({ ok: true });
    expect(parseToolCall("search_symbols", { query: " sol " })).toEqual({
      ok: true,
      call: { name: "search_symbols", input: { query: "SOL" } },
    });
    expect(parseToolCall("search_symbols", { query: "<script>" })).toMatchObject({ ok: false });
    expect(parseToolCall("highlight_rows", { symbols: ["solusdt"] })).toMatchObject({ ok: true });
    expect(parseToolCall("highlight_rows", { symbols: new Array(11).fill("BTCUSDT") })).toMatchObject({ ok: false });
    expect(parseToolCall("add_chart_overlay", { indicator: "rsi", period: 14 })).toMatchObject({ ok: false });
  });

  it("checks every get_top_movers field", () => {
    const valid = { quote: "USDT", universe: "top50", rank_by: "change", direction: "gainers", limit: 5 };
    expect(parseToolCall("get_top_movers", valid)).toMatchObject({ ok: true });
    expect(parseToolCall("get_top_movers", { ...valid, limit: 0 })).toMatchObject({ ok: false });
    expect(parseToolCall("get_top_movers", { ...valid, universe: "top10" })).toMatchObject({ ok: false });
  });
});
