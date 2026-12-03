"use client";

/**
 * Always-visible performance HUD (bottom-right). Samples the engine counters
 * once per second and reports:
 * - updates/sec: individual market updates unpacked from WebSocket frames
 * - renders/sec: rAF batch flushes applied (state commits, ≤ refresh rate)
 * - fps: requestAnimationFrame ticks counted over the sample window
 * - heap: JS heap used (Chrome-only performance.memory, "n/a" elsewhere)
 *
 * The updates/sec ↔ renders/sec gap is the batching layer, visualized.
 */
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { engineCounters } from "@/lib/engine/metrics";
import { assistantDockInset, colors, fonts, tint } from "@/styles/theme";

interface HudSample {
  updatesPerSec: number;
  /** Highest one-second updates/sec this session — the CV-harvest number. */
  peakUpdatesPerSec: number;
  rendersPerSec: number;
  fps: number;
  heapMb: number | null;
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

function readHeapMb(): number | null {
  // Cast justified: performance.memory is a non-standard Chrome API missing
  // from lib.dom types; it is feature-detected before use.
  const perf = performance as PerformanceWithMemory;
  return perf.memory ? perf.memory.usedJSHeapSize / (1024 * 1024) : null;
}

/**
 * With the assistant open, the HUD moves left of its column so it never
 * covers the composer. The column sits at the app frame's right edge, which
 * is inset from the window by half the spare width above maxAppWidth.
 */
const Panel = styled.aside<{ $besideAssistant: boolean }>`
  position: fixed;
  right: ${(p) =>
    p.$besideAssistant
      ? `calc(${assistantDockInset} + 16px)`
      : "16px"};
  bottom: 16px;
  z-index: 1000;
  min-width: 200px;
  padding: 10px 14px;
  background: ${tint(colors.background, 82)};
  border: 1px solid ${colors.border};
  border-radius: 6px;
  backdrop-filter: blur(4px);
  font-family: ${fonts.mono};
  font-size: 12px;
  line-height: 1.8;

  /* On phones the assistant is a bottom sheet; the HUD would cover its composer. */
  @media (max-width: 700px) {
    display: ${(p) => (p.$besideAssistant ? "none" : "block")};
  }

  @media (max-width: 600px) {
    right: 8px;
    bottom: 8px;
    min-width: 150px;
    padding: 6px 10px;
    font-size: 10px;
  }
`;

const Row = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 24px;
`;

const Label = styled.span`
  color: ${colors.textSecondary};
`;

const Value = styled.span`
  color: ${colors.textPrimary};
  font-variant-numeric: tabular-nums;
`;

export default function PerformanceHud({ besideAssistant }: { besideAssistant: boolean }) {
  const [sample, setSample] = useState<HudSample>({
    updatesPerSec: 0,
    peakUpdatesPerSec: 0,
    rendersPerSec: 0,
    fps: 0,
    heapMb: null,
  });
  const frameTicks = useRef(0);

  useEffect(() => {
    let rafId = requestAnimationFrame(function loop() {
      frameTicks.current++;
      rafId = requestAnimationFrame(loop);
    });

    let lastUpdates = engineCounters.updatesReceived;
    let lastFlushes = engineCounters.flushes;
    let lastTime = performance.now();

    const interval = setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const updates = engineCounters.updatesReceived;
      const flushes = engineCounters.flushes;
      const updatesPerSec = Math.round((updates - lastUpdates) / dt);
      setSample((prev) => ({
        updatesPerSec,
        peakUpdatesPerSec: Math.max(prev.peakUpdatesPerSec, updatesPerSec),
        rendersPerSec: Math.round((flushes - lastFlushes) / dt),
        fps: Math.round(frameTicks.current / dt),
        heapMb: readHeapMb(),
      }));
      lastUpdates = updates;
      lastFlushes = flushes;
      frameTicks.current = 0;
    }, 1000);

    return () => {
      cancelAnimationFrame(rafId);
      clearInterval(interval);
    };
  }, []);

  return (
    <Panel $besideAssistant={besideAssistant}>
      <Row>
        <Label>updates/sec</Label>
        <Value>{sample.updatesPerSec.toLocaleString("en-US")}</Value>
      </Row>
      <Row>
        <Label>peak</Label>
        <Value>{sample.peakUpdatesPerSec.toLocaleString("en-US")}</Value>
      </Row>
      <Row>
        <Label>renders/sec</Label>
        <Value>{sample.rendersPerSec.toLocaleString("en-US")}</Value>
      </Row>
      <Row>
        <Label>fps</Label>
        <Value>{sample.fps}</Value>
      </Row>
      <Row>
        <Label>heap</Label>
        <Value>{sample.heapMb === null ? "n/a" : `${sample.heapMb.toFixed(1)} MB`}</Value>
      </Row>
    </Panel>
  );
}
