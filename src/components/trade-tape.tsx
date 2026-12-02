"use client";

/**
 * Live trade tape: newest trade at the top, last 200 held in the feed's ring
 * buffer, virtualised. Rows are read straight out of the ring buffer by index
 * (newest-first is just `size - 1 - i`), so rendering allocates no arrays.
 */
import styled from "styled-components";
import type { PairFeed } from "@/lib/engine/pair-feed";
import { formatPrice, formatQuantity, formatTime } from "@/lib/format";
import { useSettings } from "@/lib/use-settings";
import { useVirtualRows } from "@/lib/use-virtual-rows";
import { colors, fonts } from "@/styles/theme";

const ROW_HEIGHT = 22;

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
`;

const Head = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${colors.textSecondary};

  span:not(:first-child) {
    text-align: right;
  }
`;

const Viewport = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  position: relative;
`;

const Row = styled.div<{ $buy: boolean }>`
  position: absolute;
  left: 0;
  right: 0;
  height: ${ROW_HEIGHT}px;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
  align-items: center;
  padding: 0 12px;
  font-family: ${fonts.mono};
  font-size: 11px;
  font-variant-numeric: tabular-nums;

  time {
    color: ${colors.textDim};
  }

  span {
    text-align: right;
    color: ${(p) => (p.$buy ? colors.up : colors.down)};
  }

  span:last-child {
    color: ${colors.textSecondary};
  }
`;

const Empty = styled.p`
  margin: 24px 0;
  text-align: center;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.textDim};
`;

export default function TradeTape({ feed }: { feed: PairFeed }) {
  const count = feed.trades.size;
  const { timeZone } = useSettings();
  const { containerRef, onScroll, start, end, totalHeight } = useVirtualRows(count, ROW_HEIGHT, 8);

  const rows = [];
  for (let i = start; i < end; i++) {
    const trade = feed.trades.at(count - 1 - i); // newest first
    if (!trade) continue;
    rows.push(
      <Row key={trade.tradeId} $buy={!trade.isBuyerMaker} style={{ top: i * ROW_HEIGHT }}>
        <time>{formatTime(trade.tradeTime, timeZone)}</time>
        <span>{formatPrice(trade.price)}</span>
        <span>{formatQuantity(trade.quantity)}</span>
      </Row>,
    );
  }

  return (
    <Wrap>
      <Head>
        <span>Time</span>
        <span>Price</span>
        <span>Size</span>
      </Head>
      <Viewport ref={containerRef} onScroll={onScroll}>
        {count === 0 ? (
          <Empty>waiting for trades…</Empty>
        ) : (
          <div style={{ position: "relative", height: totalHeight }}>{rows}</div>
        )}
      </Viewport>
    </Wrap>
  );
}
