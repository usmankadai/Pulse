/**
 * Turns a SocketManager diagnostics snapshot into what /connectivity says:
 * one verdict (tone, headline, next step) plus per-second rates from two
 * counter samples. Pure functions of their inputs, so they test without a
 * socket or React.
 */
import type { ConnectionState, SocketDiagnostics } from "./engine/socket-manager";

export type VerdictTone = "ok" | "warn" | "down" | "neutral";

export interface Verdict {
  readonly tone: VerdictTone;
  readonly headline: string;
  readonly detail: string;
}

/**
 * Connected but no frame for this long is worth saying out loud, well before
 * the manager's own stale deadline forces a reconnect.
 */
export const QUIET_AFTER_MS = 3_000;

const BLOCKED_HINT =
  "If this keeps happening, a network, VPN or firewall may be blocking stream.binance.com on port 9443, or Binance may not serve your region.";

export function diagnose(d: SocketDiagnostics, now: number): Verdict {
  switch (d.state) {
    case "idle":
      return { tone: "neutral", headline: "Not started", detail: "Nothing has subscribed to market data yet." };
    case "connecting":
      return { tone: "neutral", headline: "Connecting", detail: `Opening the connection to ${d.url}.` };
    case "connected": {
      const silentMs = d.lastMessageAt === null ? null : now - d.lastMessageAt;
      if (silentMs === null || silentMs > QUIET_AFTER_MS) {
        const secs = Math.round(d.staleAfterMs / 1000);
        return {
          tone: "warn",
          headline: "Connected, but quiet",
          detail: `The socket is open but no data has arrived recently. After ${secs}s of silence Pulse treats it as stale and reconnects.`,
        };
      }
      return { tone: "ok", headline: "Live", detail: "Market data is arriving; prices on the dashboard are current." };
    }
    case "reconnecting": {
      const retry =
        d.nextRetryAt === null
          ? "Retrying now."
          : `Next try in ${Math.max(0, Math.ceil((d.nextRetryAt - now) / 1000))}s (attempt ${d.reconnectAttempts}).`;
      return { tone: "warn", headline: "Reconnecting", detail: `The connection dropped. ${retry} ${BLOCKED_HINT}` };
    }
    case "stale":
      return {
        tone: "down",
        headline: "Stale",
        detail: `No data for ${Math.round(d.staleAfterMs / 1000)}s, so Pulse closed the connection and is reconnecting. ${BLOCKED_HINT}`,
      };
  }
}

/** Events per second between two counter samples; 0 for an empty or backwards window. */
export function ratePerSec(previous: number, current: number, elapsedMs: number): number {
  if (elapsedMs <= 0 || current < previous) return 0;
  return ((current - previous) * 1000) / elapsedMs;
}

/** "3s ago", "2m 05s ago"; "never" for null. */
export function ago(at: number | null, now: number): string {
  if (at === null) return "never";
  const secs = Math.max(0, Math.floor((now - at) / 1000));
  if (secs < 60) return `${secs}s ago`;
  return `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s ago`;
}

/** Plain-words labels for the recent-events list. */
export const STATE_LABEL: Record<ConnectionState, string> = {
  idle: "idle",
  connecting: "connecting",
  connected: "live",
  reconnecting: "reconnecting",
  stale: "stale",
};
