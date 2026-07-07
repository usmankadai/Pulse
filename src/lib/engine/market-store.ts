/**
 * Live market state for every symbol: the miniTicker firehose flows through
 * the FrameBatcher into one Map, and UI subscribers are notified at most once
 * per animation frame, after a consistent snapshot has been applied.
 * Together with the socket manager and batcher, this module IS the app's
 * state management for market data — deliberately no Redux/Zustand.
 */
import type { MiniTickerUpdate } from "./binance-streams";
import { FrameBatcher } from "./raf-batcher";
import { RingBuffer } from "./ring-buffer";
import { getSocketManager } from "./socket-manager";

/** ~2 minutes of sparkline history at the stream's 1Hz per-symbol cadence. */
const SPARKLINE_CAPACITY = 120;

class MarketStore {
  private readonly tickers = new Map<string, MiniTickerUpdate>();
  private readonly priceHistory = new Map<string, RingBuffer<number>>();
  private readonly batcher = new FrameBatcher<MiniTickerUpdate>();
  private readonly listeners = new Set<() => void>();
  private currentVersion = 0;
  private started = false;

  /** Idempotent; the first client component that needs market data calls it. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.batcher.subscribe((batch) => {
      // Last write per symbol wins within a frame; the Map after this loop is
      // the snapshot subscribers read.
      for (const update of batch) {
        this.tickers.set(update.symbol, update);
        let history = this.priceHistory.get(update.symbol);
        if (!history) {
          history = new RingBuffer<number>(SPARKLINE_CAPACITY);
          this.priceHistory.set(update.symbol, history);
        }
        history.push(update.lastPrice);
      }
      this.currentVersion++;
      for (const listener of this.listeners) listener();
    });
    getSocketManager().subscribeMiniTickers((updates) => this.batcher.pushMany(updates));
  }

  /**
   * Monotonic change counter, bumped once per applied frame. This is the
   * snapshot value for useSyncExternalStore: the maps mutate in place, so
   * their identity can't signal change — the version does.
   */
  get version(): number {
    return this.currentVersion;
  }

  get symbolCount(): number {
    return this.tickers.size;
  }

  /** Rolling price history for sparklines; undefined until a symbol first ticks. */
  getPriceHistory(symbol: string): RingBuffer<number> | undefined {
    return this.priceHistory.get(symbol);
  }

  getTicker(symbol: string): MiniTickerUpdate | undefined {
    return this.tickers.get(symbol);
  }

  /** Live view of the snapshot; read-only for callers. */
  getAll(): ReadonlyMap<string, MiniTickerUpdate> {
    return this.tickers;
  }

  /** Listener fires at most once per animation frame. Returns unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const marketStore = new MarketStore();
