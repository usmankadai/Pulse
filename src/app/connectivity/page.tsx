"use client";

/**
 * Phase 1 diagnostic page: proves Binance public WebSocket market streams are
 * reachable from the browser and shows frames/sec vs unpacked updates/sec.
 * This page opens its own socket as a deliberate exception to the
 * one-manager rule — it exists to be deleted once the engine (Phase 2) lands.
 */

import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { colors, fonts } from "@/styles/theme";

const STREAM_URL = "wss://stream.binance.com:9443/ws/!miniTicker@arr";
const TEST_DURATION_MS = 30_000;

/** The only miniTicker field this diagnostic needs; full types come in Phase 2. */
interface MiniTickerLite {
  s: string; // symbol
}

interface TestStats {
  status: "connecting" | "running" | "done" | "error";
  elapsedSec: number;
  frames: number;
  updates: number;
  symbols: number;
  error?: string;
}

const initialStats: TestStats = {
  status: "connecting",
  elapsedSec: 0,
  frames: 0,
  updates: 0,
  symbols: 0,
};

const Main = styled.main`
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-family: ${fonts.mono};
`;

const Title = styled.h1`
  font-size: 16px;
  font-weight: 500;
  letter-spacing: 0.1em;
  margin: 0 0 16px;
`;

const Row = styled.p`
  margin: 0;
  font-size: 14px;
  color: ${colors.textSecondary};

  span {
    color: ${colors.textPrimary};
  }
`;

const Status = styled.p<{ $ok: boolean }>`
  margin: 16px 0 0;
  font-size: 14px;
  color: ${(p) => (p.$ok ? colors.ok : colors.danger)};
`;

export default function ConnectivityPage() {
  const [stats, setStats] = useState<TestStats>(initialStats);
  // Counters live in a ref and are sampled once per second; setState per
  // message would defeat the purpose of measuring raw throughput.
  const counters = useRef({ frames: 0, updates: 0, symbols: new Set<string>() });

  useEffect(() => {
    const ws = new WebSocket(STREAM_URL);
    let openedAt = 0;

    ws.onopen = () => {
      openedAt = performance.now();
      setStats((s) => ({ ...s, status: "running" }));
    };

    ws.onmessage = (ev: MessageEvent<string>) => {
      const c = counters.current;
      c.frames++;
      const payload: unknown = JSON.parse(ev.data);
      if (Array.isArray(payload)) {
        c.updates += payload.length;
        for (const t of payload as MiniTickerLite[]) c.symbols.add(t.s);
      }
    };

    ws.onerror = () => {
      setStats((s) => ({
        ...s,
        status: "error",
        error: "WebSocket error — stream unreachable from this browser/network",
      }));
    };

    const tick = setInterval(() => {
      if (openedAt === 0) return;
      const c = counters.current;
      setStats((s) =>
        s.status === "running"
          ? {
              ...s,
              elapsedSec: (performance.now() - openedAt) / 1000,
              frames: c.frames,
              updates: c.updates,
              symbols: c.symbols.size,
            }
          : s,
      );
    }, 1000);

    const stop = setTimeout(() => {
      ws.close();
      clearInterval(tick);
      setStats((s) => (s.status === "running" ? { ...s, status: "done" } : s));
    }, TEST_DURATION_MS);

    return () => {
      clearTimeout(stop);
      clearInterval(tick);
      ws.close();
    };
  }, []);

  const rate = (n: number) => (stats.elapsedSec > 0 ? (n / stats.elapsedSec).toFixed(1) : "0.0");

  return (
    <Main>
      <Title>PULSE / CONNECTIVITY CHECK</Title>
      <Row>stream: <span>!miniTicker@arr</span></Row>
      <Row>elapsed: <span>{stats.elapsedSec.toFixed(0)}s / 30s</span></Row>
      <Row>frames: <span>{stats.frames} ({rate(stats.frames)}/sec)</span></Row>
      <Row>unpacked updates: <span>{stats.updates} ({rate(stats.updates)}/sec)</span></Row>
      <Row>distinct symbols: <span>{stats.symbols}</span></Row>
      <Status $ok={stats.status !== "error"}>
        {stats.status === "connecting" && "connecting…"}
        {stats.status === "running" && "● connected — receiving live data"}
        {stats.status === "done" && "test complete — connectivity verified"}
        {stats.status === "error" && (stats.error ?? "error")}
      </Status>
    </Main>
  );
}
