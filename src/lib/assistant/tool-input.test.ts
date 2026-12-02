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

  it("checks every get_top_movers field", () => {
    const valid = { quote: "USDT", universe: "top50", rank_by: "change", direction: "gainers", limit: 5 };
    expect(parseToolCall("get_top_movers", valid)).toMatchObject({ ok: true });
    expect(parseToolCall("get_top_movers", { ...valid, limit: 0 })).toMatchObject({ ok: false });
    expect(parseToolCall("get_top_movers", { ...valid, universe: "top10" })).toMatchObject({ ok: false });
  });
});
