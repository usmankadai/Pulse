/**
 * The user's holdings: the one piece of app state that is entered rather than
 * streamed. In a real institutional context this would be a positions feed off
 * the trading backend; here it is the user's own book, persisted to
 * localStorage (the scope bans a backend). Read via the same
 * useSyncExternalStore contract as the market store — a version counter bumped
 * on every edit. Valuation is NOT here: this module owns only the holdings;
 * portfolio.ts values them against the live market snapshot.
 *
 * Empty by default — a first-time visitor adds assets from the market grid.
 */
import type { Holding } from "../portfolio";

const STORAGE_KEY = "pulse.portfolio.v1";

/** Accept only well-formed holdings from storage; drop anything malformed. */
function sanitize(raw: unknown): Holding[] {
  if (!Array.isArray(raw)) return [];
  const out: Holding[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const asset = typeof record.asset === "string" ? record.asset.trim().toUpperCase() : "";
    const quantity = typeof record.quantity === "number" ? record.quantity : NaN;
    const avgCost = typeof record.avgCost === "number" ? record.avgCost : 0;
    if (asset === "" || !Number.isFinite(quantity) || quantity <= 0) continue;
    out.push({ asset, quantity, avgCost: Number.isFinite(avgCost) && avgCost > 0 ? avgCost : 0 });
  }
  return out;
}

class PortfolioStore {
  private holdings: Holding[] = [];
  private readonly listeners = new Set<() => void>();
  private currentVersion = 0;
  private loaded = false;

  /**
   * Idempotent; called from a mount effect (browser only — SSR renders the
   * empty initial set). Reads the persisted book into memory.
   */
  load(): void {
    if (this.loaded || typeof window === "undefined") return;
    this.loaded = true;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw !== null) this.holdings = sanitize(JSON.parse(raw));
    } catch {
      // Corrupt/blocked storage: fall back to an empty book rather than crash.
    }
    // Bump so a component that subscribed before load() re-reads the persisted set.
    this.bump();
  }

  /** Change counter for useSyncExternalStore; bumped on every edit. */
  get version(): number {
    return this.currentVersion;
  }

  getHoldings(): readonly Holding[] {
    return this.holdings;
  }

  /** Whether an asset is currently in the book (drives the grid's add/remove toggle). */
  has(asset: string): boolean {
    const key = asset.trim().toUpperCase();
    return this.holdings.some((h) => h.asset === key);
  }

  /**
   * Add or replace a holding by asset (case-insensitive). A quantity of 0 or
   * less removes it, so the same control both edits and deletes.
   */
  upsertHolding(asset: string, quantity: number, avgCost: number): void {
    const key = asset.trim().toUpperCase();
    if (key === "") return;
    const next = this.holdings.filter((h) => h.asset !== key);
    if (quantity > 0) {
      next.push({ asset: key, quantity, avgCost: Math.max(0, avgCost) });
    }
    this.holdings = next;
    this.commit();
  }

  removeHolding(asset: string): void {
    const key = asset.trim().toUpperCase();
    const next = this.holdings.filter((h) => h.asset !== key);
    if (next.length === this.holdings.length) return;
    this.holdings = next;
    this.commit();
  }

  /** Empty the whole book (the panel's "clear all" action). */
  clear(): void {
    if (this.holdings.length === 0) return;
    this.holdings = [];
    this.commit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(): void {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.holdings));
      } catch {
        // Storage full or blocked (private mode): the in-memory set still works
        // for the session; persistence is best-effort.
      }
    }
    this.bump();
  }

  private bump(): void {
    this.currentVersion++;
    for (const listener of this.listeners) listener();
  }
}

export const portfolioStore = new PortfolioStore();
