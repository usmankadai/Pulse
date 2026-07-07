"use client";

/**
 * Order book: 20 bid and 20 ask levels as horizontal depth bars, side by
 * side, bar width proportional to the largest level in view. Memoized on the
 * depth object so it re-renders at the stream's 10Hz — not on every trade
 * that bumps the panel's frame version. Bar widths are inline styles: a
 * styled-components prop would mint CSS classes 400 times a second.
 */
import { memo } from "react";
import styled from "styled-components";
import type { DepthLevel, DepthUpdate } from "@/lib/engine/binance-streams";
import { formatPrice, formatQuantity } from "@/lib/format";
import { colors, fonts } from "@/styles/theme";

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  border-right: 1px solid ${colors.border};

  /* Stacked under the chart on phones (see pair-detail Body). */
  @media (max-width: 700px) {
    border-right: none;
    border-bottom: 1px solid ${colors.border};
  }
`;

const Head = styled.div`
  display: flex;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${colors.textSecondary};
  font-variant-numeric: tabular-nums;
`;

const Columns = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  grid-template-columns: 1fr 1fr;
`;

const LevelRow = styled.div<{ $side: "bid" | "ask" }>`
  position: relative;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  font-family: ${fonts.mono};
  font-size: 11px;
  font-variant-numeric: tabular-nums;

  .price {
    color: ${(p) => (p.$side === "bid" ? colors.up : colors.down)};
  }

  .qty {
    color: ${colors.textSecondary};
  }
`;

const Bar = styled.div<{ $side: "bid" | "ask" }>`
  position: absolute;
  top: 1px;
  bottom: 1px;
  ${(p) => (p.$side === "bid" ? "right: 0;" : "left: 0;")}
  background: ${(p) => (p.$side === "bid" ? "rgba(46, 189, 133, 0.10)" : "rgba(246, 70, 93, 0.10)")};
`;

const Empty = styled.p`
  margin: 24px 0;
  grid-column: 1 / -1;
  text-align: center;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.textDim};
`;

function Level({ level, side, maxQty }: { level: DepthLevel; side: "bid" | "ask"; maxQty: number }) {
  return (
    <LevelRow $side={side}>
      <Bar $side={side} style={{ width: `${(level.quantity / maxQty) * 100}%` }} />
      <span className="price">{formatPrice(level.price)}</span>
      <span className="qty">{formatQuantity(level.quantity)}</span>
    </LevelRow>
  );
}

function OrderBookInner({ depth }: { depth: DepthUpdate | null }) {
  let maxQty = 0;
  if (depth) {
    for (const l of depth.bids) maxQty = Math.max(maxQty, l.quantity);
    for (const l of depth.asks) maxQty = Math.max(maxQty, l.quantity);
  }
  const spread =
    depth && depth.asks.length > 0 && depth.bids.length > 0
      ? depth.asks[0].price - depth.bids[0].price
      : null;

  return (
    <Wrap>
      <Head>
        <span>Order Book</span>
        <span>{spread === null ? "" : `spread ${formatPrice(spread)}`}</span>
      </Head>
      <Columns>
        {!depth ? (
          <Empty>waiting for depth…</Empty>
        ) : (
          <>
            <div>
              {depth.bids.map((level) => (
                <Level key={level.price} level={level} side="bid" maxQty={maxQty} />
              ))}
            </div>
            <div>
              {depth.asks.map((level) => (
                <Level key={level.price} level={level} side="ask" maxQty={maxQty} />
              ))}
            </div>
          </>
        )}
      </Columns>
    </Wrap>
  );
}

const OrderBook = memo(OrderBookInner);
export default OrderBook;
