/**
 * Number formatting for terminal cells. Formatter instances are module-level:
 * constructing Intl.NumberFormat is expensive and these run for every visible
 * cell on every applied frame.
 */
import type { MiniTickerUpdate } from "./engine/binance-streams";

const price2dp = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Sub-1 prices (SHIB at 0.00001234) need significant digits, not fixed decimals.
const priceSmall = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 4,
});

const volumeCompact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

export function formatPrice(price: number): string {
  return price >= 1 ? price2dp.format(price) : priceSmall.format(price);
}

export function formatVolume(volume: number): string {
  return volumeCompact.format(volume);
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** USDT valuations in the portfolio panel; USDT ≈ USD for display. */
export function formatUsd(value: number): string {
  return usd.format(value);
}

const usdSigned = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  signDisplay: "always",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Signed USDT delta (P&L, 24h change) — always shows + or −. */
export function formatUsdSigned(value: number): string {
  return usdSigned.format(value);
}

export function changePercent(ticker: MiniTickerUpdate): number {
  if (ticker.openPrice === 0) return 0;
  return ((ticker.lastPrice - ticker.openPrice) / ticker.openPrice) * 100;
}

const timeHms = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function formatTime(msEpoch: number): string {
  return timeHms.format(msEpoch);
}

const timeHm = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** HH:MM, for chart axis labels and the hover tooltip. */
export function formatTimeHm(msEpoch: number): string {
  return timeHm.format(msEpoch);
}

const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

/** "7 Jul" — chart axis labels at day boundaries, tooltip dates. */
export function formatDayMonth(msEpoch: number): string {
  return dayMonth.format(msEpoch);
}

const qtySmall = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 5,
});

export function formatQuantity(quantity: number): string {
  return quantity >= 1000 ? volumeCompact.format(quantity) : qtySmall.format(quantity);
}
