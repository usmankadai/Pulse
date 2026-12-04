"use client";

/**
 * Pair detail panel: slides over the right side of the grid, owns one
 * PairFeed for its symbol (streams subscribe on mount, unsubscribe on close),
 * and renders the kline chart, order book and trade tape from it.
 * The parent keys this component by symbol, so switching pairs is a clean
 * remount with a fresh feed.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import styled from "styled-components";
import OverlayFrame from "./overlay-frame";
import KlineChart from "./kline-chart";
import OrderBook from "./order-book";
import TradeTape from "./trade-tape";
import { marketStore } from "@/lib/engine/market-store";
import { pairFeeds } from "@/lib/engine/pair-feed-registry";
import { changePercent, formatPrice } from "@/lib/format";
import { useResolvedTheme } from "@/lib/use-settings";
import { useView } from "@/lib/use-view";
import { viewStore, type ChartOverlay } from "@/lib/view-store";
import { colors, fonts, seriesFor } from "@/styles/theme";

const Panel = styled.section<{ $expanded: boolean }>`
  /* Full chart fills the frame, which is the whole window minus a docked assistant. */
  width: ${(p) => (p.$expanded ? "100%" : "min(760px, 92vw)")};
  height: 100%;
  display: flex;
  flex-direction: column;
  background: ${colors.background};
  border-left: 1px solid ${colors.border};
  /* Modal: scrolls inside must not chain to the page behind. */
  overscroll-behavior: contain;

  @media (max-width: 700px) {
    width: 100vw;
  }
`;

/** Compact: fixed-height chart, book/tape take the rest. Full chart: inverted. */
const ChartBox = styled.div<{ $expanded: boolean }>`
  flex: ${(p) => (p.$expanded ? "1 1 auto" : "0 0 240px")};
  min-height: 0;
  border-bottom: 1px solid ${colors.border};
  position: relative;
`;

const Head = styled.header`
  display: flex;
  align-items: baseline;
  gap: 16px;
  padding: 14px 16px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
  font-variant-numeric: tabular-nums;

  @media (max-width: 600px) {
    gap: 10px;
    padding: 10px 12px;
  }
`;

const Symbol = styled.h2`
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.08em;
`;

const Price = styled.span`
  font-size: 16px;
  color: ${colors.textPrimary};
`;

const Change = styled.span<{ $dir: -1 | 0 | 1 }>`
  font-size: 12px;
  color: ${(p) => (p.$dir > 0 ? colors.up : p.$dir < 0 ? colors.down : colors.textDim)};
`;

const CloseButton = styled.button`
  all: unset;
  cursor: pointer;
  padding: 2px 8px;
  font-size: 14px;
  color: ${colors.textSecondary};

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const Body = styled.div<{ $expanded: boolean }>`
  flex: ${(p) => (p.$expanded ? "0 0 280px" : "1 1 auto")};
  min-height: 0;
  display: flex;

  /* Book and tape side by side don't fit a phone; stack them. */
  @media (max-width: 700px) {
    flex-direction: column;
  }
`;

const ExpandButton = styled.button`
  all: unset;
  margin-left: auto;
  cursor: pointer;
  padding: 2px 8px;
  font-size: 11px;
  letter-spacing: 0.06em;
  color: ${colors.textSecondary};
  border: 1px solid ${colors.border};
  border-radius: 4px;

  &:hover {
    color: ${colors.textPrimary};
    border-color: ${colors.accent};
  }
`;

/** Overlay slots use blue, violet and yellow from the categorical palette (canvas needs literal colours). */
const OVERLAY_SLOTS = [0, 4, 2];

const Legend = styled.ul`
  position: absolute;
  top: 8px;
  left: 12px;
  z-index: 1;
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const LegendChip = styled.li`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px 2px 8px;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.textPrimary};
  background: ${colors.surface};
  border: 1px solid ${colors.border};
  border-radius: 4px;
`;

const Swatch = styled.span<{ $color: string }>`
  width: 14px;
  border-top: 2px dashed ${(p) => p.$color};
`;

const RemoveOverlay = styled.button`
  all: unset;
  cursor: pointer;
  padding: 0 4px;
  color: ${colors.textSecondary};

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const overlayName = (o: ChartOverlay) => `${o.indicator.toUpperCase()} ${o.period}`;

interface PairDetailProps {
  symbol: string;
  onClose: () => void;
}

export default function PairDetail({ symbol, onClose }: PairDetailProps) {
  // Shared with the assistant's tools: if it is already reading this pair,
  // the panel reuses those streams instead of opening them again.
  const [feed] = useState(() => pairFeeds.feedFor(symbol));
  // In viewStore so Pulse Assistant can switch modes and draw overlays too.
  const { chartExpanded: expanded, overlays } = useView();
  const series = seriesFor(useResolvedTheme());
  const chartOverlays = overlays.map((overlay, i) => ({
    ...overlay,
    color: series[OVERLAY_SLOTS[i % OVERLAY_SLOTS.length]],
  }));

  useEffect(() => pairFeeds.retain(feed), [feed]);

  useSyncExternalStore(
    useCallback((listener: () => void) => feed.subscribe(listener), [feed]),
    () => feed.version,
    () => 0,
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Modal scroll lock: nothing behind the panel may scroll while it's open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const ticker = marketStore.getTicker(symbol);
  // The tape is the freshest price source once trades flow; the grid's
  // 1Hz ticker covers the first moments after opening.
  const lastPrice = feed.trades.last()?.price ?? ticker?.lastPrice;
  const change = ticker ? changePercent(ticker) : 0;


  return (
    <OverlayFrame onClose={onClose} full={expanded}>
        <Panel $expanded={expanded} aria-label={`${symbol} detail`}>
        <Head>
          <Symbol>{symbol}</Symbol>
          <Price>{lastPrice === undefined ? "—" : formatPrice(lastPrice)}</Price>
          <Change $dir={change > 0 ? 1 : change < 0 ? -1 : 0}>
            {change > 0 ? "+" : ""}
            {change.toFixed(2)}% 24h
          </Change>
          <ExpandButton
            onClick={() => viewStore.dispatch({ type: "setChartExpanded", expanded: !expanded })}
            aria-label="Toggle full chart"
          >
            {expanded ? "compact" : "full chart"}
          </ExpandButton>
          <CloseButton onClick={onClose} aria-label="Close detail view">
            ✕ esc
          </CloseButton>
        </Head>
        {/* Compact = area overview; full chart = candlesticks (terminal convention). */}
        <ChartBox $expanded={expanded}>
          {chartOverlays.length > 0 && (
            <Legend aria-label="Chart overlays">
              {chartOverlays.map((overlay) => (
                <LegendChip key={overlayName(overlay)}>
                  <Swatch $color={overlay.color} />
                  {overlayName(overlay)}
                  <RemoveOverlay
                    aria-label={`Remove ${overlayName(overlay)}`}
                    onClick={() => viewStore.dispatch({ type: "removeOverlay", overlay })}
                  >
                    ✕
                  </RemoveOverlay>
                </LegendChip>
              ))}
            </Legend>
          )}
          <KlineChart feed={feed} variant={expanded ? "candles" : "area"} overlays={chartOverlays} />
        </ChartBox>
        <Body $expanded={expanded}>
          <OrderBook depth={feed.depth} />
          <TradeTape feed={feed} />
        </Body>
        </Panel>
    </OverlayFrame>
  );
}
