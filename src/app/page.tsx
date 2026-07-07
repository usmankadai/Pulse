"use client";

import { useCallback, useEffect, useState } from "react";
import styled from "styled-components";
import ConnectionStatus from "@/components/connection-status";
import MarketGrid from "@/components/market-grid";
import PairDetail from "@/components/pair-detail";
import PerformanceHud from "@/components/performance-hud";
import { marketStore } from "@/lib/engine/market-store";
import { useConnectionState } from "@/lib/use-connection-state";
import { colors, fonts, layout } from "@/styles/theme";

/**
 * Full-bleed up to 1440px, then centered with a frame border: ultra-wide
 * monitors would otherwise stretch the price column into acres of dead
 * space between symbol and value.
 */
const Shell = styled.div`
  height: 100vh;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: ${layout.maxAppWidth};
  margin-inline: auto;

  @media (min-width: ${layout.maxAppWidth}) {
    border-inline: 1px solid ${colors.border};
  }
`;

const TopBar = styled.header`
  display: flex;
  align-items: baseline;
  gap: 16px;
  padding: 14px 16px 12px;
`;

const Brand = styled.span`
  font-family: ${fonts.mono};
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.3em;
`;

const Sub = styled.span`
  color: ${colors.textDim};
  font-size: 12px;

  @media (max-width: 600px) {
    display: none;
  }
`;

const StatusSlot = styled.span`
  margin-left: auto;
`;

const DegradedBanner = styled.div<{ $level: "warn" | "down" }>`
  padding: 5px 16px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${(p) => (p.$level === "warn" ? colors.warn : colors.down)};
  background: ${(p) =>
    p.$level === "warn" ? "rgba(240, 185, 11, 0.10)" : "rgba(246, 70, 93, 0.10)"};
  border-top: 1px solid ${colors.border};
  border-bottom: 1px solid ${colors.border};
`;

/**
 * Everything data-bearing sits in here so degraded states dim it as one
 * unit — the cardinal sin in a money UI is stale data that looks fresh.
 * Deliberately `opacity`, not `filter`: a filtered ancestor becomes the
 * containing block for position:fixed children, which would break the
 * detail panel overlay.
 */
const DataArea = styled.div<{ $degraded: boolean }>`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  opacity: ${(p) => (p.$degraded ? 0.45 : 1)};
  transition: opacity 300ms ease;
`;

export default function Home() {
  const [selected, setSelected] = useState<string | null>(null);
  const handleSelect = useCallback((symbol: string) => setSelected(symbol), []);
  const handleClose = useCallback(() => setSelected(null), []);
  const connection = useConnectionState();
  // "connecting" isn't degraded: there's no data on screen yet to mistrust.
  const degraded = connection === "stale" || connection === "reconnecting";

  useEffect(() => {
    marketStore.start();
  }, []);

  return (
    <Shell>
      <TopBar>
        <Brand>PULSE</Brand>
        <Sub>real-time crypto market dashboard</Sub>
        <StatusSlot>
          <ConnectionStatus state={connection} />
        </StatusSlot>
      </TopBar>
      {connection === "reconnecting" && (
        <DegradedBanner $level="warn">
          connection lost — reconnecting; prices shown may be stale
        </DegradedBanner>
      )}
      {connection === "stale" && (
        <DegradedBanner $level="down">
          stream silent — prices are stale; forcing a reconnect
        </DegradedBanner>
      )}
      <DataArea $degraded={degraded}>
        <MarketGrid onSelectSymbol={handleSelect} />
        {/* Keyed by symbol: switching pairs remounts with a fresh PairFeed. */}
        {selected !== null && <PairDetail key={selected} symbol={selected} onClose={handleClose} />}
      </DataArea>
      <PerformanceHud />
    </Shell>
  );
}
