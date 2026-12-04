import { describe, expect, it } from "vitest";
import { ago, diagnose, QUIET_AFTER_MS, ratePerSec } from "./connectivity";
import type { SocketDiagnostics } from "./engine/socket-manager";

const NOW = 1_000_000;

const snapshot = (overrides: Partial<SocketDiagnostics>): SocketDiagnostics => ({
  url: "wss://stream.binance.com:9443/stream",
  state: "connected",
  staleAfterMs: 10_000,
  reconnectAttempts: 0,
  connectedAt: NOW - 60_000,
  lastMessageAt: NOW - 500,
  nextRetryAt: null,
  streams: ["!miniTicker@arr"],
  transitions: [],
  ...overrides,
});

describe("diagnose", () => {
  it("calls a connected socket with recent data live", () => {
    expect(diagnose(snapshot({}), NOW)).toMatchObject({ tone: "ok", headline: "Live" });
  });

  it("warns when a connected socket has gone quiet", () => {
    const quiet = snapshot({ lastMessageAt: NOW - QUIET_AFTER_MS - 1 });
    expect(diagnose(quiet, NOW)).toMatchObject({ tone: "warn", headline: "Connected, but quiet" });
    expect(diagnose(snapshot({ lastMessageAt: null }), NOW).tone).toBe("warn");
  });

  it("gives the countdown and attempt while reconnecting", () => {
    const v = diagnose(snapshot({ state: "reconnecting", reconnectAttempts: 3, nextRetryAt: NOW + 2_400 }), NOW);
    expect(v.tone).toBe("warn");
    expect(v.detail).toContain("Next try in 3s (attempt 3)");
    expect(v.detail).toContain("port 9443");
  });

  it("marks stale as down and names the deadline", () => {
    const v = diagnose(snapshot({ state: "stale" }), NOW);
    expect(v).toMatchObject({ tone: "down", headline: "Stale" });
    expect(v.detail).toContain("No data for 10s");
  });

  it("is neutral before anything has connected", () => {
    expect(diagnose(snapshot({ state: "idle" }), NOW).tone).toBe("neutral");
    expect(diagnose(snapshot({ state: "connecting" }), NOW).tone).toBe("neutral");
  });
});

describe("ratePerSec", () => {
  it("scales the counter delta to one second", () => {
    expect(ratePerSec(100, 2_100, 1_000)).toBe(2_000);
    expect(ratePerSec(0, 30, 2_000)).toBe(15);
  });

  it("is 0 for an empty or backwards window", () => {
    expect(ratePerSec(5, 10, 0)).toBe(0);
    expect(ratePerSec(10, 5, 1_000)).toBe(0);
  });
});

describe("ago", () => {
  it("formats seconds and minutes", () => {
    expect(ago(null, NOW)).toBe("never");
    expect(ago(NOW - 4_200, NOW)).toBe("4s ago");
    expect(ago(NOW - 125_000, NOW)).toBe("2m 05s ago");
  });
});
