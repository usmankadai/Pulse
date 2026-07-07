/**
 * The rAF batching layer: accumulates items pushed at wire speed and delivers
 * them to subscribers at most once per animation frame. This is what turns
 * thousands of market updates/sec into ≤60 UI state commits/sec — the heart
 * of the codebase.
 *
 * The scheduler is injectable so the flush logic is unit-testable without a
 * browser, and so the class is SSR-safe (falls back to setTimeout).
 */
import { engineCounters } from "./metrics";

type Scheduler = (flush: () => void) => void;

const defaultScheduler: Scheduler =
  typeof requestAnimationFrame === "function"
    ? (flush) => requestAnimationFrame(() => flush())
    : (flush) => setTimeout(flush, 16);

export class FrameBatcher<T> {
  private pending: T[] = [];
  private scheduled = false;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly subscribers = new Set<(batch: readonly T[]) => void>();

  constructor(private readonly schedule: Scheduler = defaultScheduler) {}

  /** Called from the hot path (per parsed update). Never triggers work synchronously. */
  push(item: T): void {
    this.pending.push(item);
    this.scheduleFlush();
  }

  /** Batch variant for streams that already arrive as arrays (miniTicker@arr). */
  pushMany(items: readonly T[]): void {
    if (items.length === 0) return;
    for (const item of items) this.pending.push(item);
    this.scheduleFlush();
  }

  /** Subscribers receive each frame's batch, in arrival order. Returns unsubscribe. */
  subscribe(fn: (batch: readonly T[]) => void): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private scheduleFlush(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    // Browsers suspend rAF entirely for hidden tabs, but the stream keeps
    // pushing — without a fallback the pending array grows unbounded (rule 3).
    // Timers still run hidden (throttled to ~1/sec), which is exactly the
    // flush rate a hidden tab deserves. When hidden, skip rAF entirely so
    // its callbacks don't pile up for one burst on refocus.
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      this.fallbackTimer = setTimeout(() => this.flush(), 250);
      return;
    }
    this.schedule(() => this.flush());
    this.fallbackTimer = setTimeout(() => this.flush(), 1000);
  }

  private flush(): void {
    this.scheduled = false;
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.pending.length === 0) return;
    const batch = this.pending;
    this.pending = [];
    engineCounters.flushes++;
    for (const fn of this.subscribers) fn(batch);
  }
}
