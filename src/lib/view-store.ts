/**
 * View state: what the dashboard is showing (open pair, open panel, grid
 * filters, sort, search), as opposed to what the market is doing. Every change
 * goes through one typed command and a pure reducer, so the UI controls and,
 * later, the assistant's UI tools drive the dashboard through the same door.
 *
 * Deliberately not rAF-batched: commands come from clicks and keystrokes, a
 * few per second at most, so subscribers are notified synchronously. The hot
 * path (market data) never touches this module.
 */

export type QuoteFilter = "USDT" | "all";
export type RowLimit = 50 | 200 | "all";
export type SortKey = "price" | "change" | "volume";
export type SortDir = "asc" | "desc";

/** An indicator line drawn over the open pair's chart. */
export interface ChartOverlay {
  readonly indicator: "sma" | "ema" | "vwap";
  readonly period: number;
}

/** At most this many overlays at once; adding another drops the oldest. */
export const MAX_OVERLAYS = 3;
/** At most this many highlighted grid rows. */
export const MAX_HIGHLIGHTS = 10;

export interface ViewState {
  /** Pair shown in the detail panel, or null when it is closed. */
  readonly selectedSymbol: string | null;
  /** Full-chart mode for the open pair. Resets when the pair changes. */
  readonly chartExpanded: boolean;
  /** Indicator lines on the open pair's chart. Reset when the pair changes. */
  readonly overlays: readonly ChartOverlay[];
  /** Grid rows marked by Pulse Assistant. */
  readonly highlighted: readonly string[];
  readonly portfolio: { readonly open: false } | { readonly open: true; readonly initialAsset: string | null };
  readonly settingsOpen: boolean;
  readonly assistantOpen: boolean;
  readonly whatsNewOpen: boolean;
  /** Global symbol search; when non-empty it overrides quote filter and limit. */
  readonly query: string;
  readonly quote: QuoteFilter;
  readonly limit: RowLimit;
  readonly sortKey: SortKey;
  readonly sortDir: SortDir;
}

export type ViewCommand =
  | { readonly type: "openPair"; readonly symbol: string }
  | { readonly type: "closePair" }
  | { readonly type: "openPortfolio"; readonly asset: string | null }
  | { readonly type: "closePortfolio" }
  | { readonly type: "openSettings" }
  | { readonly type: "closeSettings" }
  | { readonly type: "openWhatsNew" }
  | { readonly type: "closeWhatsNew" }
  | { readonly type: "toggleAssistant" }
  | { readonly type: "closeAssistant" }
  | { readonly type: "setQuery"; readonly query: string }
  | { readonly type: "setQuote"; readonly quote: QuoteFilter }
  | { readonly type: "setLimit"; readonly limit: RowLimit }
  /** Column-header click: same key flips direction, new key starts descending. */
  | { readonly type: "toggleSort"; readonly key: SortKey }
  | { readonly type: "setSort"; readonly key: SortKey; readonly dir: SortDir }
  | { readonly type: "setChartExpanded"; readonly expanded: boolean }
  | { readonly type: "addOverlay"; readonly overlay: ChartOverlay }
  | { readonly type: "removeOverlay"; readonly overlay: ChartOverlay }
  | { readonly type: "clearOverlays" }
  | { readonly type: "setHighlights"; readonly symbols: readonly string[] }
  /** Put back an earlier state wholesale: the assistant's undo. Panels stay as they are now. */
  | { readonly type: "restore"; readonly state: ViewState };

export const initialViewState: ViewState = {
  selectedSymbol: null,
  chartExpanded: false,
  overlays: [],
  highlighted: [],
  portfolio: { open: false },
  settingsOpen: false,
  assistantOpen: false,
  whatsNewOpen: false,
  query: "",
  quote: "USDT",
  limit: 50,
  sortKey: "volume",
  sortDir: "desc",
};

/**
 * Pure: returns the next state, or the same object when nothing changed so
 * subscribers can skip re-rendering on no-op commands.
 */
export function reduceView(state: ViewState, command: ViewCommand): ViewState {
  switch (command.type) {
    case "openPair": {
      const symbol = command.symbol.trim().toUpperCase();
      if (symbol === "" || symbol === state.selectedSymbol) return state;
      return { ...state, selectedSymbol: symbol, chartExpanded: false, overlays: [] };
    }
    case "closePair":
      return state.selectedSymbol === null
        ? state
        : { ...state, selectedSymbol: null, chartExpanded: false, overlays: [] };
    case "openPortfolio": {
      const asset = command.asset === null ? null : command.asset.trim().toUpperCase() || null;
      if (state.portfolio.open && state.portfolio.initialAsset === asset) return state;
      return { ...state, portfolio: { open: true, initialAsset: asset } };
    }
    case "closePortfolio":
      return state.portfolio.open ? { ...state, portfolio: { open: false } } : state;
    case "openSettings":
      return state.settingsOpen ? state : { ...state, settingsOpen: true };
    case "closeSettings":
      return state.settingsOpen ? { ...state, settingsOpen: false } : state;
    case "openWhatsNew":
      return state.whatsNewOpen ? state : { ...state, whatsNewOpen: true };
    case "closeWhatsNew":
      return state.whatsNewOpen ? { ...state, whatsNewOpen: false } : state;
    case "toggleAssistant":
      return { ...state, assistantOpen: !state.assistantOpen };
    case "closeAssistant":
      return state.assistantOpen ? { ...state, assistantOpen: false } : state;
    case "setQuery":
      return command.query === state.query ? state : { ...state, query: command.query };
    case "setQuote":
      return command.quote === state.quote ? state : { ...state, quote: command.quote };
    case "setLimit":
      return command.limit === state.limit ? state : { ...state, limit: command.limit };
    case "toggleSort":
      if (command.key === state.sortKey) {
        return { ...state, sortDir: state.sortDir === "desc" ? "asc" : "desc" };
      }
      return { ...state, sortKey: command.key, sortDir: "desc" };
    case "setSort":
      if (command.key === state.sortKey && command.dir === state.sortDir) return state;
      return { ...state, sortKey: command.key, sortDir: command.dir };
    case "setChartExpanded":
      if (state.selectedSymbol === null || command.expanded === state.chartExpanded) return state;
      return { ...state, chartExpanded: command.expanded };
    case "addOverlay": {
      if (state.selectedSymbol === null) return state;
      if (state.overlays.some((o) => sameOverlay(o, command.overlay))) return state;
      return { ...state, overlays: [...state.overlays, command.overlay].slice(-MAX_OVERLAYS) };
    }
    case "removeOverlay": {
      const overlays = state.overlays.filter((o) => !sameOverlay(o, command.overlay));
      return overlays.length === state.overlays.length ? state : { ...state, overlays };
    }
    case "clearOverlays":
      return state.overlays.length === 0 ? state : { ...state, overlays: [] };
    case "setHighlights": {
      const symbols = [...new Set(command.symbols.map((s) => s.trim().toUpperCase()).filter((s) => s !== ""))].slice(
        0,
        MAX_HIGHLIGHTS,
      );
      if (symbols.length === state.highlighted.length && symbols.every((s, i) => s === state.highlighted[i])) {
        return state;
      }
      return { ...state, highlighted: symbols };
    }
    case "restore":
      // Which panels are open stays as it is now: undo puts the view back, it
      // doesn't pop the assistant or settings closed under the user.
      return {
        ...command.state,
        portfolio: state.portfolio,
        settingsOpen: state.settingsOpen,
        assistantOpen: state.assistantOpen,
        whatsNewOpen: state.whatsNewOpen,
      };
  }
}

function sameOverlay(a: ChartOverlay, b: ChartOverlay): boolean {
  return a.indicator === b.indicator && a.period === b.period;
}

/** Holds the current ViewState and notifies subscribers when a command changes it. */
export class ViewStore {
  private state: ViewState;
  private readonly listeners = new Set<() => void>();

  constructor(initial: ViewState = initialViewState) {
    this.state = initial;
  }

  /** Stable between changes, as useSyncExternalStore requires. */
  getSnapshot = (): ViewState => this.state;

  dispatch = (command: ViewCommand): void => {
    const next = reduceView(this.state, command);
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export const viewStore = new ViewStore();
