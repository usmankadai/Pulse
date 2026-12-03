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
import { colors, fonts, tint } from "@/styles/theme";

export const ROW_HEIGHT = 36;

/**
 * Below this width the grid scrolls horizontally instead of shrinking
 * columns; all five columns stay at full size on any screen.
 * Must equal the columns' true minimum, or rows overflow the header's box:
 * 156 + 120 + 110 + 130 + 130 (columns) + 4×12 (gaps) + 2×16 (padding).
 */
export const GRID_MIN_WIDTH = 726;

/**
 * Column layout shared by header and rows so they always align. Flexbox with
 * fixed column widths, not CSS grid: on narrow screens the surface pans
 * sideways (see market-grid's HScroll) and the symbol column pins to the
 * left edge — and a sticky grid item is confined to its own track, while a
 * sticky flex item can stick across the whole row.
 */
export const gridColumns = css`
  display: flex;
  align-items: center;
  gap: 12px;

  /* Column 1 is wider than the others: it carries the portfolio toggle
     before the symbol text (watchlist convention — and on mobile the pinned
     symbol cell is the only always-reachable place for it). */
  & > :nth-child(1) {
    flex: 0 0 156px;
  }
  & > :nth-child(2) {
    flex: 1 1 120px;
    min-width: 120px;
  }
  & > :nth-child(3) {
    flex: 0 0 110px;
  }
  & > :nth-child(4) {
    flex: 0 0 130px;
  }
  & > :nth-child(5) {
    flex: 0 0 130px;
  }

  @media (max-width: 700px) {
    & > :first-child {
      position: sticky;
      left: 0;
      z-index: 1;
      height: 100%;
      display: flex;
      align-items: center;
      margin-left: -16px;
      padding-left: 16px;
      background: ${colors.background};
      box-shadow: 12px 0 12px -6px ${tint(colors.background, 90)};
    }
  }
`;

const FLASH_MS = 350;

type Flash = "up" | "down" | null;

const Row = styled.div<{ $flash: Flash; $highlighted: boolean }>`
  position: absolute;
  left: 0;
  right: 0;
  height: ${ROW_HEIGHT}px;
  ${gridColumns};
  align-items: center;
  padding: 0 16px;
  border-bottom: 1px solid ${tint(colors.border, 60)};
  font-family: ${fonts.mono};
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  /* Whole-row tick flash (terminal convention): on instantly, fade off.
     Softer alpha than a single cell would use — it covers the full width. */
  background: ${(p) =>
    p.$flash === "up"
      ? tint(colors.up, 10)
      : p.$flash === "down"
        ? tint(colors.down, 10)
        : p.$highlighted
          ? tint(colors.accent, 10)
          : "transparent"};
  transition: ${(p) => (p.$flash ? "none" : `background ${FLASH_MS}ms ease-out`)};
  /* Marked by Pulse Assistant: an accent bar on the left edge, in blue so it
     can't be mistaken for the yellow/red of a stale feed. */
  box-shadow: ${(p) => (p.$highlighted ? `inset 3px 0 0 ${colors.accent}` : "none")};

  &:hover {
    background: ${colors.surface};
  }

  /* The pinned symbol cell (see gridColumns) needs an opaque background to
     mask content scrolling beneath it, which would hide the row's flash
     tint — so it gets the tint blended into an opaque color instead:
     the background + 10% of up/down. Same flash-on/fade-off timing as the row. */
  @media (max-width: 700px) {
    & > :first-child {
      background: ${(p) =>
        p.$flash === "up"
          ? tint(colors.up, 10, colors.background)
          : p.$flash === "down"
            ? tint(colors.down, 10, colors.background)
            : colors.background};
      transition: ${(p) => (p.$flash ? "none" : `background ${FLASH_MS}ms ease-out`)};
    }

    &:hover > :first-child {
      background: ${colors.surface};
    }
  }
`;

const SymbolCell = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${colors.textPrimary};
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
`;

const NumCell = styled.span`
  text-align: right;
  color: ${colors.textPrimary};
`;

const ChangeCell = styled(NumCell)<{ $dir: -1 | 0 | 1 }>`
  color: ${(p) => (p.$dir > 0 ? colors.up : p.$dir < 0 ? colors.down : colors.textDim)};
`;

/**
 * Add/remove-from-portfolio toggle, leading the symbol cell (watchlist
 * convention, like Binance's star). Recedes to invisible until the row is
 * hovered (always visible on touch, which has no hover) but always occupies
 * its slot, so symbol text stays aligned column-wide. Turns green with a
 * check once the asset is held.
 */
const HoldButton = styled.button<{ $held: boolean }>`
  all: unset;
  cursor: pointer;
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  font-size: 12px;
  line-height: 1;
  border: 1px solid ${(p) => (p.$held ? colors.ok : colors.border)};
  color: ${(p) => (p.$held ? colors.ok : colors.textDim)};
  opacity: ${(p) => (p.$held ? 1 : 0)};
  transition: opacity 120ms ease;

  ${Row}:hover & {
    opacity: 1;
  }

  /* Both states navigate to the panel (nothing destructive happens here),
     so hover is the neutral "open" accent, never a delete red. */
  &:hover {
    color: ${colors.textPrimary};
    border-color: ${colors.accent};
  }

  @media (hover: none) {
    opacity: 1; /* touch: no hover, so always show it */
  }
`;

/** Keeps symbol text aligned on rows whose quote couldn't be resolved. */
const HoldSpacer = styled.span`
  flex: 0 0 20px;
`;

interface MarketRowProps {
  ticker: MiniTickerUpdate;
  history: RingBuffer<number> | undefined;
  top: number;
  onSelect: (symbol: string) => void;
  /** Whether the row's base asset can be added (a known quote was resolved). */
  holdable: boolean;
  /** Whether the base asset is currently in the portfolio. */
  held: boolean;
  onToggleHold: (symbol: string) => void;
  /** Price-change flashes; off by setting or reduced motion. */
  flashEnabled: boolean;
  /** Marked by Pulse Assistant's highlight_rows. */
  highlighted: boolean;
}

function MarketRowInner({
  ticker,
  history,
  top,
  onSelect,
  holdable,
  held,
  onToggleHold,
  flashEnabled,
  highlighted,
}: MarketRowProps) {
  const prevPrice = useRef(ticker.lastPrice);
  const [flash, setFlash] = useState<Flash>(null);

  useEffect(() => {
    const prev = prevPrice.current;
    prevPrice.current = ticker.lastPrice;
    if (ticker.lastPrice === prev || !flashEnabled) return;
    setFlash(ticker.lastPrice > prev ? "up" : "down");
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [ticker.lastPrice, flashEnabled]);

  const change = changePercent(ticker);
  return (
    <Row
      style={{ top }}
      $flash={flash}
      $highlighted={highlighted}
      title={highlighted ? "Highlighted by Pulse Assistant" : undefined}
      onClick={() => onSelect(ticker.symbol)}
    >
      <SymbolCell>
        {holdable ? (
          <HoldButton
            $held={held}
            onClick={(event) => {
              event.stopPropagation(); // the row click opens the pair detail
              onToggleHold(ticker.symbol);
            }}
            aria-label={
              held
                ? `${ticker.symbol} is in the portfolio — open to edit`
                : `Add ${ticker.symbol} to portfolio`
            }
            title={held ? "in portfolio — open to edit" : "add to portfolio"}
          >
            {held ? "✓" : "+"}
          </HoldButton>
        ) : (
          <HoldSpacer aria-hidden />
        )}
        {/* Its own element, so the symbol is findable as exact text apart from the + button. */}
        <span>{ticker.symbol}</span>
      </SymbolCell>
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
