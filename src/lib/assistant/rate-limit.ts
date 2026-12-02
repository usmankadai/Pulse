/**
 * Fixed-window counter per key (the client IP). In-memory, so on Vercel each
 * serverless instance keeps its own counts: a best-effort guard against one
 * visitor draining the demo key, not an exact global quota. The hard ceiling
 * is the spend limit on the Anthropic account.
 */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Uses one unit if available. Returns whether it was allowed and how many remain. */
  take(key: string): { allowed: boolean; remaining: number } {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs) {
      window = { start: now, count: 0 };
      this.windows.set(key, window);
      this.prune(now);
    }
    if (window.count >= this.limit) return { allowed: false, remaining: 0 };
    window.count++;
    return { allowed: true, remaining: this.limit - window.count };
  }

  /** Give back a unit used in the current window, e.g. when the upstream call failed. */
  refund(key: string): void {
    const window = this.windows.get(key);
    if (window && window.count > 0 && this.now() - window.start < this.windowMs) window.count--;
  }

  /** Remaining units without using one. */
  peek(key: string): number {
    const window = this.windows.get(key);
    if (!window || this.now() - window.start >= this.windowMs) return this.limit;
    return Math.max(0, this.limit - window.count);
  }

  /** Drop expired windows so the map can't grow without bound. */
  private prune(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}
