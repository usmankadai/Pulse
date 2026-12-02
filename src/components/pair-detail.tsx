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
import KlineChart from "./kline-chart";
import OrderBook from "./order-book";
import TradeTape from "./trade-tape";
import { marketStore } from "@/lib/engine/market-store";
import { pairFeeds } from "@/lib/engine/pair-feed-registry";
import { changePercent, formatPrice } from "@/lib/format";
import { colors, fonts, layout } from "@/styles/theme";

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 500;
  background: rgba(0, 0, 0, 0.4);
`;

/**
 * Fixed overlays position against the window, not the app frame — this
 * re-centers the same frame inside the backdrop so the compact panel slides
 * to the app's edge, not the monitor's. Full-chart mode escapes the frame
 * on purpose: "full" means the whole window.
 */
const Align = styled.div<{ $expanded: boolean }>`
  height: 100%;
  width: 100%;
  max-width: ${(p) => (p.$expanded ? "none" : layout.maxAppWidth)};
  margin-inline: auto;
  display: flex;
  justify-content: flex-end;
`;

const Panel = styled.section<{ $expanded: boolean }>`
  width: ${(p) => (p.$expanded ? "100vw" : "min(760px, 92vw)")};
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

interface PairDetailProps {
  symbol: string;
  onClose: () => void;
}

export default function PairDetail({ symbol, onClose }: PairDetailProps) {
  // Shared with the assistant's tools: if it is already reading this pair,
  // the panel reuses those streams instead of opening them again.
  const [feed] = useState(() => pairFeeds.feedFor(symbol));
  const [expanded, setExpanded] = useState(false);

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

  // Close on clicks that land on the dimmed area itself — either outside the
  // frame (Backdrop) or inside it beside the panel (Align).
  const closeOnSelfClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <Backdrop onClick={closeOnSelfClick}>
      <Align $expanded={expanded} onClick={closeOnSelfClick}>
        <Panel $expanded={expanded} aria-label={`${symbol} detail`}>
        <Head>
          <Symbol>{symbol}</Symbol>
          <Price>{lastPrice === undefined ? "—" : formatPrice(lastPrice)}</Price>
          <Change $dir={change > 0 ? 1 : change < 0 ? -1 : 0}>
            {change > 0 ? "+" : ""}
            {change.toFixed(2)}% 24h
          </Change>
          <ExpandButton onClick={() => setExpanded((e) => !e)} aria-label="Toggle full chart">
            {expanded ? "compact" : "full chart"}
          </ExpandButton>
          <CloseButton onClick={onClose} aria-label="Close detail view">
            ✕ esc
          </CloseButton>
        </Head>
        {/* Compact = area overview; full chart = candlesticks (terminal convention). */}
        <ChartBox $expanded={expanded}>
          <KlineChart feed={feed} variant={expanded ? "candles" : "area"} />
        </ChartBox>
        <Body $expanded={expanded}>
          <OrderBook depth={feed.depth} />
          <TradeTape feed={feed} />
        </Body>
        </Panel>
      </Align>
    </Backdrop>
  );
}
