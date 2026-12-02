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

export interface ViewState {
  /** Pair shown in the detail panel, or null when it is closed. */
  readonly selectedSymbol: string | null;
  readonly portfolio: { readonly open: false } | { readonly open: true; readonly initialAsset: string | null };
  readonly settingsOpen: boolean;
  readonly assistantOpen: boolean;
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
  | { readonly type: "toggleAssistant" }
  | { readonly type: "closeAssistant" }
  | { readonly type: "setQuery"; readonly query: string }
  | { readonly type: "setQuote"; readonly quote: QuoteFilter }
  | { readonly type: "setLimit"; readonly limit: RowLimit }
  /** Column-header click: same key flips direction, new key starts descending. */
  | { readonly type: "toggleSort"; readonly key: SortKey }
  | { readonly type: "setSort"; readonly key: SortKey; readonly dir: SortDir };

export const initialViewState: ViewState = {
  selectedSymbol: null,
  portfolio: { open: false },
  settingsOpen: false,
  assistantOpen: false,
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
      return { ...state, selectedSymbol: symbol };
    }
    case "closePair":
      return state.selectedSymbol === null ? state : { ...state, selectedSymbol: null };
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
  }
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
