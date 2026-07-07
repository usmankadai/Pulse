/**
 * Shared engine counters, incremented on the hot path and sampled once per
 * second by the HUD. Plain mutable numbers on purpose: no observability
 * machinery on a path that runs thousands of times per second.
 *
 * Terminology (this feeds the CV numbers, so it must be honest):
 * - "frames" = WebSocket messages received (~1–30/sec).
 * - "updates" = individual market data points unpacked from those frames:
 *   each miniTicker array element, each trade, each order book level, each
 *   kline. This is what the HUD reports as "updates/sec".
 * - "flushes" = rAF batch flushes applied, i.e. how often the UI actually
 *   commits state (≤ display refresh rate). The updates-vs-flushes gap IS the
 *   batching layer, visualized.
 */
export const engineCounters = {
  framesReceived: 0,
  updatesReceived: 0,
  flushes: 0,
};
