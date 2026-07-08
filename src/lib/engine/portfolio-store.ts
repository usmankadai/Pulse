/**
 * The user's holdings: the one piece of app state that is entered rather than
 * streamed. Persisted to localStorage (the scope bans a backend), read via the
 * same useSyncExternalStore contract as the market store — a version counter
 * bumped on every edit. Valuation is NOT here: this module owns only the
 * holdings; portfolio.ts values them against the live market snapshot.
 *
 * First run seeds a demo book so the panel has something to show; from then on
 * the persisted set wins.
 */
import type { Holding } from "../portfolio";

const STORAGE_KEY = "pulse.portfolio.v1";

/** Seed book for a first-time visitor — plausible sizes, editable, resettable. */
const DEMO_HOLDINGS: readonly Holding[] = [
  { asset: "BTC", quantity: 0.75, avgCost: 51_200 },
  { asset: "ETH", quantity: 6, avgCost: 2_650 },
  { asset: "SOL", quantity: 140, avgCost: 96 },
  { asset: "BNB", quantity: 12, avgCost: 430 },
  { asset: "XRP", quantity: 5_000, avgCost: 0.48 },
  { asset: "USDT", quantity: 3_000, avgCost: 1 },
];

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
  private holdings: Holding[] = [...DEMO_HOLDINGS];
  private readonly listeners = new Set<() => void>();
  private currentVersion = 0;
  private loaded = false;

  /**
   * Idempotent; called from the panel's mount effect (browser only — the
   * server render uses the demo seed via the initial field value above).
   */
  load(): void {
    if (this.loaded || typeof window === "undefined") return;
    this.loaded = true;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw !== null) this.holdings = sanitize(JSON.parse(raw));
    } catch {
      // Corrupt/blocked storage: keep the demo seed rather than crash.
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

  /** Restore the demo book (the panel's "reset" action). */
  reset(): void {
    this.holdings = [...DEMO_HOLDINGS];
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
