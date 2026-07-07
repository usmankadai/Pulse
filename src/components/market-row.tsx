"use client";

/**
 * One grid row, memoized so a store flush only re-renders rows whose ticker
 * object actually changed (the store keeps the same object for symbols that
 * didn't tick). Positioned absolutely by the virtualiser via the style attr —
 * not a styled-components prop, which would mint a CSS class per row move.
 */
import { memo, useEffect, useRef, useState } from "react";
import styled, { css } from "styled-components";
import Sparkline from "./sparkline";
import type { MiniTickerUpdate } from "@/lib/engine/binance-streams";
import type { RingBuffer } from "@/lib/engine/ring-buffer";
import { changePercent, formatPrice, formatVolume } from "@/lib/format";
import { colors, fonts } from "@/styles/theme";

export const ROW_HEIGHT = 36;

/**
 * Column layout shared by header and rows so they always align. Narrow
 * screens shed the lowest-value columns: first the sparkline, then volume,
 * leaving symbol / price / 24h% on a phone.
 */
export const gridColumns = css`
  display: grid;
  grid-template-columns: minmax(130px, 1.1fr) 1fr 110px 130px 130px;
  gap: 12px;

  @media (max-width: 900px) {
    grid-template-columns: minmax(110px, 1fr) 1fr 90px 110px;

    & > :nth-child(5) {
      display: none;
    }
  }

  @media (max-width: 600px) {
    grid-template-columns: minmax(90px, 1fr) 1fr 80px;
    gap: 8px;

    & > :nth-child(4),
    & > :nth-child(5) {
      display: none;
    }
  }
`;

const FLASH_MS = 350;

type Flash = "up" | "down" | null;

const Row = styled.div<{ $flash: Flash }>`
  position: absolute;
  left: 0;
  right: 0;
  height: ${ROW_HEIGHT}px;
  ${gridColumns};
  align-items: center;
  padding: 0 16px;
  border-bottom: 1px solid rgba(31, 36, 48, 0.6);
  font-family: ${fonts.mono};
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  /* Whole-row tick flash (terminal convention): on instantly, fade off.
     Softer alpha than a single cell would use — it covers the full width. */
  background: ${(p) =>
    p.$flash === "up"
      ? "rgba(46, 189, 133, 0.10)"
      : p.$flash === "down"
        ? "rgba(246, 70, 93, 0.10)"
        : "transparent"};
  transition: ${(p) => (p.$flash ? "none" : `background ${FLASH_MS}ms ease-out`)};

  &:hover {
    background: ${colors.surface};
  }
`;

const SymbolCell = styled.span`
  color: ${colors.textPrimary};
  font-weight: 500;
`;

const NumCell = styled.span`
  text-align: right;
  color: ${colors.textPrimary};
`;

const ChangeCell = styled(NumCell)<{ $dir: -1 | 0 | 1 }>`
  color: ${(p) => (p.$dir > 0 ? colors.up : p.$dir < 0 ? colors.down : colors.textDim)};
`;

interface MarketRowProps {
  ticker: MiniTickerUpdate;
  history: RingBuffer<number> | undefined;
  top: number;
  onSelect: (symbol: string) => void;
}

function MarketRowInner({ ticker, history, top, onSelect }: MarketRowProps) {
  const prevPrice = useRef(ticker.lastPrice);
  const [flash, setFlash] = useState<Flash>(null);

  useEffect(() => {
    const prev = prevPrice.current;
    prevPrice.current = ticker.lastPrice;
    if (ticker.lastPrice === prev) return;
    setFlash(ticker.lastPrice > prev ? "up" : "down");
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [ticker.lastPrice]);

  const change = changePercent(ticker);
  return (
    <Row style={{ top }} $flash={flash} onClick={() => onSelect(ticker.symbol)}>
      <SymbolCell>{ticker.symbol}</SymbolCell>
      <NumCell>{formatPrice(ticker.lastPrice)}</NumCell>
      <ChangeCell $dir={change > 0 ? 1 : change < 0 ? -1 : 0}>
        {change > 0 ? "+" : ""}
        {change.toFixed(2)}%
      </ChangeCell>
      <NumCell>{formatVolume(ticker.quoteVolume)}</NumCell>
      <Sparkline history={history} />
    </Row>
  );
}

const MarketRow = memo(MarketRowInner);
export default MarketRow;
