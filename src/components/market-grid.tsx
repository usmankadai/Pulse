"use client";

/**
 * The market grid: subscribes to the store's per-frame change signal via
 * useSyncExternalStore, sorts the live snapshot, and renders only the rows in
 * view (hand-rolled fixed-height virtualisation — with "All" selected there
 * are 2,000+ rows and the DOM holds only the ~30 visible).
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import styled from "styled-components";
import MarketRow, { GRID_MIN_WIDTH, gridColumns, ROW_HEIGHT } from "./market-row";
import type { MiniTickerUpdate } from "@/lib/engine/binance-streams";
import { marketStore } from "@/lib/engine/market-store";
import { portfolioStore } from "@/lib/engine/portfolio-store";
import { changePercent } from "@/lib/format";
import { baseAsset } from "@/lib/portfolio";
import { useVirtualRows } from "@/lib/use-virtual-rows";
import { colors, fonts } from "@/styles/theme";

type SortKey = "price" | "change" | "volume";
type SortDir = "asc" | "desc";
type RowLimit = 50 | 200 | "all";
/**
 * Sorting raw quote volume across quote currencies is meaningless (37B IDR ≈
 * $2M would top 1.4B USDT), so the grid defaults to USDT-quoted pairs where
 * volumes are directly comparable. The header count still tracks every live
 * symbol.
 */
type QuoteFilter = "USDT" | "all";

const OVERSCAN = 6;

const LIMITS: { label: string; value: RowLimit }[] = [
  { label: "Top 50", value: 50 },
  { label: "Top 200", value: 200 },
  { label: "All", value: "all" },
];

const QUOTES: { label: string; value: QuoteFilter }[] = [
  { label: "USDT pairs", value: "USDT" },
  { label: "All pairs", value: "all" },
];

// Module-level so useSyncExternalStore gets stable function identities.
const subscribeToStore = (listener: () => void) => marketStore.subscribe(listener);
const getVersion = () => marketStore.version;
const getServerVersion = () => 0;
const subscribeToPortfolio = (listener: () => void) => portfolioStore.subscribe(listener);
const getPortfolioVersion = () => portfolioStore.version;

function metric(ticker: MiniTickerUpdate, key: SortKey): number {
  switch (key) {
    case "price":
      return ticker.lastPrice;
    case "change":
      return changePercent(ticker);
    case "volume":
      return ticker.quoteVolume;
  }
}

const Section = styled.section`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px;
`;

const Title = styled.span`
  font-family: ${fonts.mono};
  font-size: 12px;
  letter-spacing: 0.08em;
  color: ${colors.textSecondary};
  font-variant-numeric: tabular-nums;
`;

const Controls = styled.div`
  display: flex;
  gap: 20px;
`;

const LimitGroup = styled.div`
  display: flex;
  gap: 6px;
`;

const LimitButton = styled.button<{ $active: boolean }>`
  font-family: ${fonts.mono};
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$active ? colors.accent : colors.border)};
  background: ${(p) => (p.$active ? colors.surface : "transparent")};
  color: ${(p) => (p.$active ? colors.textPrimary : colors.textSecondary)};
  cursor: pointer;

  &:hover {
    color: ${colors.textPrimary};
  }
`;

/**
 * Sticky within the single scrolling Viewport: pinned to the top while rows
 * scroll vertically, panning horizontally with them. Its first cell is
 * additionally pinned left by gridColumns, covering the corner.
 */
const HeaderRow = styled.div`
  ${gridColumns};
  position: sticky;
  top: 0;
  z-index: 3;
  background: ${colors.background};
  min-width: ${GRID_MIN_WIDTH}px;
  padding: 0 16px;
  height: 32px;
  align-items: center;
  border-top: 1px solid ${colors.border};
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${colors.textSecondary};
`;

const HeaderCell = styled.span<{ $right?: boolean }>`
  text-align: ${(p) => (p.$right ? "right" : "left")};
`;

const SortButton = styled.button<{ $active: boolean }>`
  all: unset;
  cursor: pointer;
  text-align: right;
  color: ${(p) => (p.$active ? colors.textPrimary : "inherit")};

  &:hover {
    color: ${colors.textPrimary};
  }
`;

/**
 * The one scroll container, both axes. Sticky binds to the nearest scrolling
 * ancestor, so with a single scroller the pinned header (top) and pinned
 * symbol column (left) are unambiguous — nested x/y scrollers make sticky
 * behavior browser-dependent.
 */
const Viewport = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
  position: relative;
  overscroll-behavior: contain;
`;

const Spacer = styled.div`
  position: relative;
  min-width: ${GRID_MIN_WIDTH}px;
`;

const Empty = styled.p`
  /* Sticky-left pins it to the visible pane, so it centers on screen even
     when the header forces the scroll surface wider than the viewport. */
  position: sticky;
  left: 0;
  margin: 48px 0;
  text-align: center;
  font-family: ${fonts.mono};
  font-size: 13px;
  color: ${colors.textDim};
`;

interface MarketGridProps {
  onSelectSymbol: (symbol: string) => void;
  /** Global symbol search, owned by the top bar (it overrides local filters). */
  query: string;
  /** A row's + was pressed: the page opens the portfolio panel to size it. */
  onRequestAdd: (asset: string) => void;
}

export default function MarketGrid({ onSelectSymbol, query, onRequestAdd }: MarketGridProps) {
  const version = useSyncExternalStore(subscribeToStore, getVersion, getServerVersion);
  // Held marks re-render when the book changes (has() reads below are live).
  useSyncExternalStore(subscribeToPortfolio, getPortfolioVersion, getServerVersion);
  const [sortKey, setSortKey] = useState<SortKey>("volume");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [limit, setLimit] = useState<RowLimit>(50);
  const [quote, setQuote] = useState<QuoteFilter>("USDT");

  // The persisted book must be in memory before held marks mean anything.
  useEffect(() => {
    portfolioStore.load();
  }, []);

  const handleToggleHold = useCallback(
    (symbol: string, held: boolean) => {
      const asset = baseAsset(symbol);
      if (asset === null) return;
      // Removing is one click; adding routes through the panel because a +
      // can't know how much you hold — nothing is stored until a size is set.
      if (held) portfolioStore.removeHolding(asset);
      else onRequestAdd(asset);
    },
    [onRequestAdd],
  );

  const rows = useMemo(() => {
    void version; // the store's change signal; its maps mutate in place
    let all = [...marketStore.getAll().values()];
    const needle = query.trim().toUpperCase();
    if (needle !== "") {
      // A search means "find this symbol, wherever it is": it overrides the
      // quote filter and the row limit rather than hiding matches.
      all = all.filter((t) => t.symbol.includes(needle));
    } else if (quote !== "all") {
      all = all.filter((t) => t.symbol.endsWith(quote));
    }
    const dir = sortDir === "desc" ? -1 : 1;
    all.sort((a, b) => dir * (metric(a, sortKey) - metric(b, sortKey)));
    if (needle !== "" || limit === "all") return all;
    return all.slice(0, limit);
  }, [version, sortKey, sortDir, limit, quote, query]);

  const handleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir(sortDir === "desc" ? "asc" : "desc");
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const arrow = (key: SortKey) => (key === sortKey ? (sortDir === "desc" ? " ▼" : " ▲") : "");

  const { containerRef, onScroll, start, end, totalHeight } = useVirtualRows(
    rows.length,
    ROW_HEIGHT,
    OVERSCAN,
  );
  const visible = rows.slice(start, end);

  return (
    <Section>
      <Toolbar>
        <Title>MARKET · {marketStore.symbolCount.toLocaleString("en-US")} SYMBOLS LIVE</Title>
        <Controls>
          <LimitGroup>
            {QUOTES.map(({ label, value }) => (
              <LimitButton key={label} $active={quote === value} onClick={() => setQuote(value)}>
                {label}
              </LimitButton>
            ))}
          </LimitGroup>
          <LimitGroup>
            {LIMITS.map(({ label, value }) => (
              <LimitButton key={label} $active={limit === value} onClick={() => setLimit(value)}>
                {label}
              </LimitButton>
            ))}
          </LimitGroup>
        </Controls>
      </Toolbar>
      <Viewport ref={containerRef} onScroll={onScroll}>
        <HeaderRow>
          <HeaderCell>Symbol</HeaderCell>
          <SortButton $active={sortKey === "price"} onClick={() => handleSort("price")}>
            Price{arrow("price")}
          </SortButton>
          <SortButton $active={sortKey === "change"} onClick={() => handleSort("change")}>
            24h %{arrow("change")}
          </SortButton>
          <SortButton $active={sortKey === "volume"} onClick={() => handleSort("volume")}>
            24h Volume{arrow("volume")}
          </SortButton>
          <HeaderCell $right>2m Trend</HeaderCell>
          <HeaderCell aria-hidden />
        </HeaderRow>
        {rows.length === 0 ? (
          <Empty>
            {query.trim() !== "" ? `no symbols match "${query.trim()}"` : "waiting for market data…"}
          </Empty>
        ) : (
          <Spacer style={{ height: totalHeight }}>
            {visible.map((ticker, i) => {
              const asset = baseAsset(ticker.symbol);
              return (
                <MarketRow
                  key={ticker.symbol}
                  ticker={ticker}
                  history={marketStore.getPriceHistory(ticker.symbol)}
                  top={(start + i) * ROW_HEIGHT}
                  onSelect={onSelectSymbol}
                  holdable={asset !== null}
                  held={asset !== null && portfolioStore.has(asset)}
                  onToggleHold={handleToggleHold}
                />
              );
            })}
          </Spacer>
        )}
      </Viewport>
    </Section>
  );
}
