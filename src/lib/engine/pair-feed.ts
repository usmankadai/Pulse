/**
 * Per-symbol live feed for the pair detail view: trades, order book depth and
 * 1m klines for one symbol, all funnelled through a single FrameBatcher so
 * the panel commits state at most once per animation frame. Created when a
 * pair is opened, stopped (streams unsubscribed) when it closes.
 */
import { fetchRecentKlines } from "./binance-rest";
import type { DepthUpdate, KlineUpdate, TradeUpdate } from "./binance-streams";
import { FrameBatcher } from "./raf-batcher";
import { RingBuffer } from "./ring-buffer";
import { getSocketManager } from "./socket-manager";

const TRADE_TAPE_CAPACITY = 200;
const KLINE_CAPACITY = 960; // 16 hours of 1m candles (REST backfill caps at 1000)

type PairEvent =
  | { kind: "trade"; trade: TradeUpdate }
  | { kind: "depth"; depth: DepthUpdate }
  | { kind: "kline"; kline: KlineUpdate };

export class PairFeed {
  private readonly tradeBuffer = new RingBuffer<TradeUpdate>(TRADE_TAPE_CAPACITY);
  private readonly klineBuffer = new RingBuffer<KlineUpdate>(KLINE_CAPACITY);
  private latestDepth: DepthUpdate | null = null;
  private readonly batcher = new FrameBatcher<PairEvent>();
  private readonly listeners = new Set<() => void>();
  private currentVersion = 0;
  private unsubscribers: (() => void)[] = [];
  private backfillAbort: AbortController | null = null;

  constructor(readonly symbol: string) {}

  /** Restartable: StrictMode's mount → cleanup → mount cycle must survive. */
  start(): void {
    if (this.unsubscribers.length > 0) return;
    const manager = getSocketManager();
    this.unsubscribers = [
      this.batcher.subscribe((batch) => this.apply(batch)),
      manager.subscribeTrades(this.symbol, (trade) => this.batcher.push({ kind: "trade", trade })),
      manager.subscribeDepth(this.symbol, (depth) => this.batcher.push({ kind: "depth", depth })),
      manager.subscribeKlines(this.symbol, (kline) => this.batcher.push({ kind: "kline", kline })),
    ];

    // Best-effort chart seed (snapshot + stream). If it fails or is slow the
    // chart still builds from the live stream alone, exactly as before.
    this.backfillAbort = new AbortController();
    fetchRecentKlines(this.symbol, KLINE_CAPACITY, this.backfillAbort.signal)
      .then((klines) => this.seedKlines(klines))
      .catch(() => {});
  }

  stop(): void {
    this.backfillAbort?.abort();
    this.backfillAbort = null;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
  }

  private apply(batch: readonly PairEvent[]): void {
    for (const event of batch) {
      switch (event.kind) {
        case "trade":
          this.tradeBuffer.push(event.trade);
          break;
        case "depth":
          // Only the newest book matters; batch order makes last write win.
          this.latestDepth = event.depth;
          break;
        case "kline":
          this.applyKline(event.kline);
          break;
      }
    }
    this.currentVersion++;
    for (const listener of this.listeners) listener();
  }

  /**
   * Same openTime as the newest candle updates it in place, a newer openTime
   * starts the next candle, older ones are dropped as stale.
   */
  private applyKline(kline: KlineUpdate): void {
    const last = this.klineBuffer.last();
    if (!last || kline.openTime > last.openTime) {
      this.klineBuffer.push(kline);
    } else if (kline.openTime === last.openTime) {
      this.klineBuffer.replaceLast(kline);
    }
  }

  /**
   * Merge the REST snapshot under whatever live candles arrived while the
   * fetch was in flight: history first, then live candles re-applied on top
   * (the live in-progress candle replaces the snapshot's stale copy of it).
   */
  private seedKlines(historical: KlineUpdate[]): void {
    const live = this.klineBuffer.toArray();
    this.klineBuffer.clear();
    for (const kline of historical) this.applyKline(kline);
    for (const kline of live) this.applyKline(kline);
    this.currentVersion++;
    for (const listener of this.listeners) listener();
  }

  /** Change counter for useSyncExternalStore; bumped once per applied frame. */
  get version(): number {
    return this.currentVersion;
  }

  get trades(): RingBuffer<TradeUpdate> {
    return this.tradeBuffer;
  }

  get klines(): RingBuffer<KlineUpdate> {
    return this.klineBuffer;
  }

  get depth(): DepthUpdate | null {
    return this.latestDepth;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
