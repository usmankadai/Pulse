/**
 * The one REST call in the app: seed the kline chart with recent history when
 * a pair opens — snapshot + stream, the standard charting pattern. Public
 * market data, no auth, no backend. Everything live still arrives over the
 * WebSocket; this only prevents the chart from opening empty.
 */
import type { KlineUpdate } from "./binance-streams";

const REST_BASE = "https://api.binance.com";

/**
 * REST kline tuple in documented order:
 * [openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, …ignored]
 */
export type RawRestKline = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  number,
  ...unknown[],
];

export async function fetchRecentKlines(
  symbol: string,
  limit: number,
  signal?: AbortSignal,
): Promise<KlineUpdate[]> {
  const upper = symbol.toUpperCase();
  const url = `${REST_BASE}/api/v3/klines?symbol=${upper}&interval=1m&limit=${limit}`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`klines request failed: HTTP ${response.status}`);
  // Cast justified: documented response shape for this endpoint; fields are
  // converted right here and nothing else touches the raw tuples.
  const payload = (await response.json()) as RawRestKline[];
  return payload.map((raw) => ({
    symbol: upper,
    openTime: raw[0],
    closeTime: raw[6],
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
    trades: raw[8],
    // The final row is the in-progress candle; the stream immediately
    // replaces it (same openTime), so a blanket true is never visible.
    isClosed: true,
  }));
}
