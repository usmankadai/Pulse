import { describe, expect, it } from "vitest";
import { initialViewState, reduceView, ViewStore } from "./view-store";

describe("reduceView", () => {
  it("opens a pair, normalising the symbol", () => {
    const next = reduceView(initialViewState, { type: "openPair", symbol: " solusdt " });
    expect(next.selectedSymbol).toBe("SOLUSDT");
  });

  it("returns the same object for no-op commands", () => {
    const open = reduceView(initialViewState, { type: "openPair", symbol: "BTCUSDT" });
    expect(reduceView(open, { type: "openPair", symbol: "btcusdt" })).toBe(open);
    expect(reduceView(initialViewState, { type: "closePair" })).toBe(initialViewState);
    expect(reduceView(initialViewState, { type: "openPair", symbol: "  " })).toBe(initialViewState);
    expect(reduceView(initialViewState, { type: "setQuote", quote: "USDT" })).toBe(initialViewState);
    expect(reduceView(initialViewState, { type: "setLimit", limit: 50 })).toBe(initialViewState);
    expect(reduceView(initialViewState, { type: "closePortfolio" })).toBe(initialViewState);
    expect(
      reduceView(initialViewState, { type: "setSort", key: "volume", dir: "desc" }),
    ).toBe(initialViewState);
  });

  it("opens the portfolio with an optional asset and closes it", () => {
    const withAsset = reduceView(initialViewState, { type: "openPortfolio", asset: "sol" });
    expect(withAsset.portfolio).toEqual({ open: true, initialAsset: "SOL" });
    const blank = reduceView(initialViewState, { type: "openPortfolio", asset: "" });
    expect(blank.portfolio).toEqual({ open: true, initialAsset: null });
    expect(reduceView(withAsset, { type: "closePortfolio" }).portfolio).toEqual({ open: false });
  });

  it("opens and closes settings, ignoring repeats", () => {
    const open = reduceView(initialViewState, { type: "openSettings" });
    expect(open.settingsOpen).toBe(true);
    expect(reduceView(open, { type: "openSettings" })).toBe(open);
    expect(reduceView(open, { type: "closeSettings" }).settingsOpen).toBe(false);
    expect(reduceView(initialViewState, { type: "closeSettings" })).toBe(initialViewState);
  });

  it("opens and closes What's new", () => {
    const open = reduceView(initialViewState, { type: "openWhatsNew" });
    expect(open.whatsNewOpen).toBe(true);
    expect(reduceView(open, { type: "openWhatsNew" })).toBe(open);
    expect(reduceView(open, { type: "closeWhatsNew" }).whatsNewOpen).toBe(false);
  });

  it("toggles and closes the assistant", () => {
    const open = reduceView(initialViewState, { type: "toggleAssistant" });
    expect(open.assistantOpen).toBe(true);
    expect(reduceView(open, { type: "toggleAssistant" }).assistantOpen).toBe(false);
    expect(reduceView(initialViewState, { type: "closeAssistant" })).toBe(initialViewState);
  });

  it("keeps the pair and the portfolio independent", () => {
    let state = reduceView(initialViewState, { type: "openPair", symbol: "ETHUSDT" });
    state = reduceView(state, { type: "openPortfolio", asset: null });
    state = reduceView(state, { type: "closePortfolio" });
    expect(state.selectedSymbol).toBe("ETHUSDT");
  });

  it("toggleSort flips the active column and resets a new column to descending", () => {
    const flipped = reduceView(initialViewState, { type: "toggleSort", key: "volume" });
    expect([flipped.sortKey, flipped.sortDir]).toEqual(["volume", "asc"]);
    const switched = reduceView(flipped, { type: "toggleSort", key: "change" });
    expect([switched.sortKey, switched.sortDir]).toEqual(["change", "desc"]);
  });

  it("setSort sets key and direction directly", () => {
    const next = reduceView(initialViewState, { type: "setSort", key: "change", dir: "asc" });
    expect([next.sortKey, next.sortDir]).toEqual(["change", "asc"]);
  });

  it("does not mutate the previous state", () => {
    const before = { ...initialViewState };
    reduceView(initialViewState, { type: "setQuery", query: "eth" });
    expect(initialViewState).toEqual(before);
  });
});

describe("chart, overlays, highlights and restore", () => {
  const open = reduceView(initialViewState, { type: "openPair", symbol: "BTCUSDT" });

  it("expands the chart only with a pair open, and resets it with the pair", () => {
    expect(reduceView(initialViewState, { type: "setChartExpanded", expanded: true })).toBe(initialViewState);
    const expanded = reduceView(open, { type: "setChartExpanded", expanded: true });
    expect(expanded.chartExpanded).toBe(true);
    expect(reduceView(expanded, { type: "openPair", symbol: "ETHUSDT" }).chartExpanded).toBe(false);
    expect(reduceView(expanded, { type: "closePair" }).chartExpanded).toBe(false);
  });

  it("adds overlays without duplicates, keeps the newest three, and removes them", () => {
    let state = open;
    for (const period of [10, 20, 30, 40]) {
      state = reduceView(state, { type: "addOverlay", overlay: { indicator: "sma", period } });
    }
    expect(state.overlays.map((o) => o.period)).toEqual([20, 30, 40]);
    expect(reduceView(state, { type: "addOverlay", overlay: { indicator: "sma", period: 30 } })).toBe(state);
    state = reduceView(state, { type: "removeOverlay", overlay: { indicator: "sma", period: 30 } });
    expect(state.overlays.map((o) => o.period)).toEqual([20, 40]);
    expect(reduceView(state, { type: "openPair", symbol: "ETHUSDT" }).overlays).toEqual([]);
    expect(
      reduceView(initialViewState, { type: "addOverlay", overlay: { indicator: "vwap", period: 20 } }),
    ).toBe(initialViewState);
  });

  it("normalises, dedupes and caps highlights", () => {
    const state = reduceView(initialViewState, { type: "setHighlights", symbols: ["solusdt", "SOLUSDT", " eth "] });
    expect(state.highlighted).toEqual(["SOLUSDT", "ETH"]);
    expect(reduceView(state, { type: "setHighlights", symbols: ["SOLUSDT", "ETH"] })).toBe(state);
    const many = Array.from({ length: 15 }, (_, i) => `S${i}USDT`);
    expect(reduceView(initialViewState, { type: "setHighlights", symbols: many }).highlighted).toHaveLength(10);
  });

  it("restore puts the view back but keeps panels as they are now", () => {
    const before = reduceView(initialViewState, { type: "setLimit", limit: 200 });
    let after = reduceView(before, { type: "openPair", symbol: "SOLUSDT" });
    after = reduceView(after, { type: "toggleAssistant" });
    const restored = reduceView(after, { type: "restore", state: before });
    expect(restored.selectedSymbol).toBeNull();
    expect(restored.limit).toBe(200);
    expect(restored.assistantOpen).toBe(true);
  });
});

describe("ViewStore", () => {
  it("notifies subscribers on change only, and stops after unsubscribe", () => {
    const store = new ViewStore();
    let calls = 0;
    const unsubscribe = store.subscribe(() => calls++);

    store.dispatch({ type: "setLimit", limit: 200 });
    store.dispatch({ type: "setLimit", limit: 200 }); // no-op: no notification
    expect(calls).toBe(1);
    expect(store.getSnapshot().limit).toBe(200);

    unsubscribe();
    store.dispatch({ type: "setLimit", limit: "all" });
    expect(calls).toBe(1);
  });

  it("keeps the snapshot identity stable between changes", () => {
    const store = new ViewStore();
    const first = store.getSnapshot();
    store.dispatch({ type: "closePair" });
    expect(store.getSnapshot()).toBe(first);
    store.dispatch({ type: "setQuery", query: "btc" });
    expect(store.getSnapshot()).not.toBe(first);
  });
});
