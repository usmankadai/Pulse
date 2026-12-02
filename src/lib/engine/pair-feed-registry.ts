/**
 * One PairFeed per symbol, shared by everything that needs it: the pair
 * detail panel and the assistant's tools. Reference-counted so the streams
 * for a symbol run while anyone holds them and stop when the last holder
 * lets go, and so the assistant reading BTC while BTC is open reuses the
 * panel's feed instead of opening the same streams twice.
 */
import { PairFeed } from "./pair-feed";

interface Entry {
  feed: PairFeed;
  refs: number;
}

class PairFeedRegistry {
  private readonly entries = new Map<string, Entry>();

  /** The feed for a symbol, created (not started) if needed. Safe to call during render. */
  feedFor(symbol: string): PairFeed {
    const key = symbol.toUpperCase();
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { feed: new PairFeed(key), refs: 0 };
      this.entries.set(key, entry);
    }
    return entry.feed;
  }

  /**
   * Start (if first holder) and hold a feed; returns the release function.
   * Takes the feed object rather than a symbol so a component re-mounting
   * under StrictMode restarts the exact feed it rendered with.
   */
  retain(feed: PairFeed): () => void {
    let entry = this.entries.get(feed.symbol);
    if (!entry || entry.feed !== feed) {
      entry = { feed, refs: 0 };
      this.entries.set(feed.symbol, entry);
    }
    entry.refs++;
    if (entry.refs === 1) feed.start();
    const held = entry;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      held.refs--;
      if (held.refs > 0) return;
      feed.stop();
      if (this.entries.get(feed.symbol) === held) this.entries.delete(feed.symbol);
    };
  }
}

export const pairFeeds = new PairFeedRegistry();

/**
 * Resolve once `ready(feed)` is true, checking on every applied frame, or
 * resolve false after `timeoutMs`.
 */
export function waitForFeed(
  feed: PairFeed,
  ready: (feed: PairFeed) => boolean,
  timeoutMs: number,
): Promise<boolean> {
  if (ready(feed)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (value: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const unsubscribe = feed.subscribe(() => {
      if (ready(feed)) finish(true);
    });
  });
}
