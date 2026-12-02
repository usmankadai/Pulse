"use client";

/**
 * Portfolio panel: slides over the grid like the pair detail, and values the
 * user's holdings against the live market in real time. It owns no data of its
 * own — holdings come from portfolioStore (persisted), prices from marketStore
 * (streamed), and computePortfolio() (pure, unit-tested) turns the two into the
 * summary rendered here. Both stores are read through useSyncExternalStore, so
 * the panel re-values on every applied frame as prices move and on every edit.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import styled from "styled-components";
import AllocationDonut, { type DonutSlice } from "./allocation-donut";
import { marketStore } from "@/lib/engine/market-store";
import { portfolioStore } from "@/lib/engine/portfolio-store";
import { formatPrice, formatQuantity, formatUsd, formatUsdSigned } from "@/lib/format";
import { computePortfolio, type Holding } from "@/lib/portfolio";
import { useFlashEnabled } from "@/lib/use-settings";
import { colors, fonts, layout, series, seriesOther, tint } from "@/styles/theme";

// Module-level for stable useSyncExternalStore identities.
const subMarket = (listener: () => void) => marketStore.subscribe(listener);
const getMarketVersion = () => marketStore.version;
const subPortfolio = (listener: () => void) => portfolioStore.subscribe(listener);
const getPortfolioVersion = () => portfolioStore.version;
const getZero = () => 0;

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 500;
  background: rgba(0, 0, 0, 0.4);
`;

const Align = styled.div`
  height: 100%;
  width: 100%;
  max-width: ${layout.maxAppWidth};
  margin-inline: auto;
  display: flex;
  justify-content: flex-end;
`;

const Panel = styled.section`
  width: min(560px, 94vw);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: ${colors.background};
  border-left: 1px solid ${colors.border};
  overscroll-behavior: contain;

  @media (max-width: 600px) {
    width: 100vw;
  }
`;

const Head = styled.header`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
`;

const HeadTitle = styled.h2`
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.18em;
`;

const HeadButton = styled.button<{ $primary?: boolean }>`
  all: unset;
  cursor: pointer;
  padding: 3px 10px;
  font-size: 11px;
  letter-spacing: 0.06em;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$primary ? colors.accent : colors.border)};
  color: ${(p) => (p.$primary ? colors.textPrimary : colors.textSecondary)};

  &:hover {
    color: ${colors.textPrimary};
    border-color: ${colors.accent};
  }
`;

const CloseButton = styled.button`
  all: unset;
  cursor: pointer;
  padding: 2px 8px;
  font-size: 13px;
  font-family: ${fonts.mono};
  color: ${colors.textSecondary};

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
`;

const Summary = styled.div`
  padding: 18px 16px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
`;

const TotalLabel = styled.div`
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: ${colors.textDim};
`;

type Flash = "up" | "down" | null;

const TotalValue = styled.div<{ $flash: Flash }>`
  font-size: 30px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${(p) => (p.$flash === "up" ? colors.up : p.$flash === "down" ? colors.down : colors.textPrimary)};
  transition: ${(p) => (p.$flash ? "none" : "color 400ms ease-out")};
`;

const Deltas = styled.div`
  display: flex;
  gap: 28px;
  margin-top: 12px;
`;

const DeltaBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const DeltaLabel = styled.span`
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${colors.textDim};
`;

const DeltaValue = styled.span<{ $dir: -1 | 0 | 1 }>`
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: ${(p) => (p.$dir > 0 ? colors.up : p.$dir < 0 ? colors.down : colors.textSecondary)};
`;

const Allocation = styled.div`
  display: flex;
  gap: 20px;
  align-items: center;
  padding: 18px 16px;
  border-bottom: 1px solid ${colors.border};

  @media (max-width: 480px) {
    flex-direction: column;
    align-items: stretch;
  }
`;

const DonutBox = styled.div`
  flex: 0 0 148px;
  width: 148px;
  height: 148px;
  align-self: center;
`;

const DonutCenterValue = styled.span`
  font-family: ${fonts.mono};
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${colors.textPrimary};
`;

const DonutCenterLabel = styled.span`
  font-family: ${fonts.mono};
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${colors.textDim};
`;

const Legend = styled.ul`
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const LegendRow = styled.li`
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: ${fonts.mono};
  font-size: 12px;
  font-variant-numeric: tabular-nums;
`;

const Swatch = styled.span<{ $color: string }>`
  flex: 0 0 auto;
  width: 9px;
  height: 9px;
  border-radius: 2px;
  background: ${(p) => p.$color};
`;

const LegendAsset = styled.span`
  color: ${colors.textPrimary};
`;

const LegendWeight = styled.span`
  margin-left: auto;
  color: ${colors.textSecondary};
`;

const Table = styled.div`
  font-family: ${fonts.mono};
  font-variant-numeric: tabular-nums;
`;

const columns = `
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr 0.8fr 1fr;
  gap: 8px;
  align-items: center;
  padding: 0 16px;

  @media (max-width: 520px) {
    grid-template-columns: 1.4fr 1fr 0.8fr 1fr;
    & > :nth-child(2) { display: none; }
  }
`;

const TableHead = styled.div`
  ${columns};
  height: 30px;
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: ${colors.textSecondary};
  border-bottom: 1px solid ${colors.border};
`;

const Th = styled.span<{ $right?: boolean }>`
  text-align: ${(p) => (p.$right ? "right" : "left")};
`;

const Tr = styled.div<{ $muted?: boolean }>`
  ${columns};
  height: 40px;
  font-size: 13px;
  border-bottom: 1px solid ${tint(colors.border, 60)};
  opacity: ${(p) => (p.$muted ? 0.55 : 1)};
`;

const AssetCell = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${colors.textPrimary};
  font-weight: 500;
`;

const Num = styled.span`
  text-align: right;
  color: ${colors.textPrimary};
`;

const NumDim = styled(Num)`
  color: ${colors.textSecondary};
`;

const Signed = styled.span<{ $dir: -1 | 0 | 1 }>`
  text-align: right;
  color: ${(p) => (p.$dir > 0 ? colors.up : p.$dir < 0 ? colors.down : colors.textDim)};
`;

const NoMarket = styled.span`
  text-align: right;
  color: ${colors.textDim};
  font-size: 11px;
`;

// --- edit mode ---------------------------------------------------------------

const EditList = styled.div`
  padding: 8px 16px 16px;
  font-family: ${fonts.mono};
`;

const EditRow = styled.div`
  display: grid;
  grid-template-columns: 1fr 1.1fr 1.1fr auto;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
`;

const EditLabel = styled.span`
  font-size: 13px;
  color: ${colors.textPrimary};
  font-weight: 500;
`;

const Field = styled.input`
  font-family: ${fonts.mono};
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  width: 100%;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px solid ${colors.border};
  background: transparent;
  color: ${colors.textPrimary};

  &::placeholder {
    color: ${colors.textDim};
  }
  &:focus {
    outline: none;
    border-color: ${colors.accent};
  }
`;

const AssetField = styled(Field)`
  text-align: left;
  text-transform: uppercase;
`;

const IconButton = styled.button`
  all: unset;
  cursor: pointer;
  padding: 2px 6px;
  font-size: 13px;
  color: ${colors.textDim};

  &:hover {
    color: ${colors.danger};
  }
`;

const EditHint = styled.p`
  margin: 4px 0 12px;
  font-size: 11px;
  color: ${colors.textDim};
`;

const EditActions = styled.div`
  display: flex;
  gap: 8px;
  margin-top: 4px;
`;

const AddButton = styled(HeadButton)`
  padding: 5px 12px;
`;

interface DraftRow {
  asset: string;
  quantity: string;
  avgCost: string;
}

const EmptyState = styled.div`
  padding: 28px 16px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${colors.textDim};
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
`;

interface PortfolioPanelProps {
  onClose: () => void;
  /**
   * Asset queued from a grid row's toggle. New asset: edit mode with the add
   * row pre-filled. Already held: edit mode with that row's quantity focused,
   * where its ✕ makes removal a deliberate act (the grid never deletes).
   */
  initialAsset?: string | null;
}

/** Stable per-asset colour: assigned by holdings order, not by live value, so
 *  a slice never changes hue when prices reorder the ranking. */
function colorFor(asset: string, holdings: readonly Holding[]): string {
  const index = holdings.findIndex((h) => h.asset === asset);
  return index >= 0 && index < series.length ? series[index] : seriesOther;
}

/** The current book as editable draft rows. */
function draftFromStore(): DraftRow[] {
  return portfolioStore.getHoldings().map((h) => ({
    asset: h.asset,
    quantity: String(h.quantity),
    avgCost: h.avgCost > 0 ? String(h.avgCost) : "",
  }));
}

export default function PortfolioPanel({ onClose, initialAsset = null }: PortfolioPanelProps) {
  const marketVersion = useSyncExternalStore(subMarket, getMarketVersion, getZero);
  const portfolioVersion = useSyncExternalStore(subPortfolio, getPortfolioVersion, getZero);
  // A grid row's toggle queues an asset: the panel mounts fresh per open, so
  // the queued asset seeds the initial state — straight into edit mode. A new
  // asset pre-fills the add row; an already-held one gets its existing row
  // focused instead. Nothing is stored or removed until the user acts.
  const [queued] = useState(() =>
    initialAsset === null ? null : { asset: initialAsset, existing: portfolioStore.has(initialAsset) },
  );
  const [editing, setEditing] = useState(queued !== null);
  const [draft, setDraft] = useState<DraftRow[]>(() => (queued !== null ? draftFromStore() : []));
  const [adding, setAdding] = useState<DraftRow>({
    asset: queued !== null && !queued.existing ? queued.asset : "",
    quantity: "",
    avgCost: "",
  });
  const quantityFieldRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    marketStore.start();
    portfolioStore.load();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const holdings = portfolioStore.getHoldings();

  const summary = useMemo(() => {
    void marketVersion; // both stores mutate in place; the versions are the signal
    void portfolioVersion;
    return computePortfolio(portfolioStore.getHoldings(), (symbol) => marketStore.getTicker(symbol));
  }, [marketVersion, portfolioVersion]);

  const slices: DonutSlice[] = useMemo(
    () =>
      summary.positions
        .filter((p) => p.priced && p.weight > 0)
        .map((p) => ({ asset: p.asset, weight: p.weight, color: colorFor(p.asset, holdings) })),
    [summary, holdings],
  );

  // Tick-flash the total value so live revaluation is visible (grid convention).
  const flashEnabled = useFlashEnabled();
  const prevTotal = useRef(summary.totalValue);
  const [flash, setFlash] = useState<Flash>(null);
  useEffect(() => {
    const prev = prevTotal.current;
    prevTotal.current = summary.totalValue;
    if (summary.totalValue === prev || !flashEnabled) return;
    setFlash(summary.totalValue > prev ? "up" : "down");
    const timer = setTimeout(() => setFlash(null), 400);
    return () => clearTimeout(timer);
  }, [summary.totalValue, flashEnabled]);

  const startEditing = useCallback(() => {
    setDraft(draftFromStore());
    setAdding({ asset: "", quantity: "", avgCost: "" });
    setEditing(true);
  }, []);

  // Focus the queued asset's quantity field (DOM focus is the one part that
  // genuinely belongs in an effect). The ref is attached to the add row for a
  // new asset, or to the existing row's quantity for a held one.
  useEffect(() => {
    if (queued === null) return;
    const frame = requestAnimationFrame(() => quantityFieldRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [queued]);

  const updateDraft = (asset: string, field: "quantity" | "avgCost", value: string) => {
    setDraft((rows) => rows.map((r) => (r.asset === asset ? { ...r, [field]: value } : r)));
    // Commit live when the quantity is a valid positive number; blank/invalid
    // input is kept in the draft but not pushed to the store yet.
    const row = draft.find((r) => r.asset === asset);
    if (!row) return;
    const next = { ...row, [field]: value };
    const quantity = Number(next.quantity);
    const avgCost = Number(next.avgCost);
    if (Number.isFinite(quantity) && quantity > 0) {
      portfolioStore.upsertHolding(asset, quantity, Number.isFinite(avgCost) ? avgCost : 0);
    }
  };

  const removeRow = (asset: string) => {
    setDraft((rows) => rows.filter((r) => r.asset !== asset));
    portfolioStore.removeHolding(asset);
  };

  const commitAdd = () => {
    const asset = adding.asset.trim().toUpperCase();
    const quantity = Number(adding.quantity);
    const avgCost = Number(adding.avgCost);
    if (asset === "" || !Number.isFinite(quantity) || quantity <= 0) return;
    portfolioStore.upsertHolding(asset, quantity, Number.isFinite(avgCost) ? avgCost : 0);
    setDraft((rows) => [
      ...rows.filter((r) => r.asset !== asset),
      { asset, quantity: String(quantity), avgCost: adding.avgCost },
    ]);
    setAdding({ asset: "", quantity: "", avgCost: "" });
  };

  const clearAll = () => {
    portfolioStore.clear();
    setDraft([]);
  };

  const closeOnSelfClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const dir = (n: number): -1 | 0 | 1 => (n > 0 ? 1 : n < 0 ? -1 : 0);
  const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;

  return (
    <Backdrop onClick={closeOnSelfClick}>
      <Align onClick={closeOnSelfClick}>
        <Panel aria-label="Portfolio">
          <Head>
            <HeadTitle>PORTFOLIO</HeadTitle>
            {editing ? (
              <HeadButton $primary onClick={() => setEditing(false)} style={{ marginLeft: "auto" }}>
                done
              </HeadButton>
            ) : (
              <HeadButton onClick={startEditing} style={{ marginLeft: "auto" }}>
                edit
              </HeadButton>
            )}
            <CloseButton onClick={onClose} aria-label="Close portfolio">
              ✕ esc
            </CloseButton>
          </Head>

          <Scroll>
            <Summary>
              <TotalLabel>Total value</TotalLabel>
              <TotalValue $flash={flash}>{formatUsd(summary.totalValue)}</TotalValue>
              <Deltas>
                <DeltaBlock>
                  <DeltaLabel>24h change</DeltaLabel>
                  <DeltaValue $dir={dir(summary.dayChange)}>
                    {formatUsdSigned(summary.dayChange)} ({pct(summary.dayChangePct)})
                  </DeltaValue>
                </DeltaBlock>
                {summary.totalCostBasis > 0 && (
                  <DeltaBlock>
                    <DeltaLabel>Unrealized P&L</DeltaLabel>
                    <DeltaValue $dir={dir(summary.totalUnrealizedPnl)}>
                      {formatUsdSigned(summary.totalUnrealizedPnl)} ({pct(summary.totalUnrealizedPnlPct)})
                    </DeltaValue>
                  </DeltaBlock>
                )}
              </Deltas>
            </Summary>

            <Allocation>
              <DonutBox>
                <AllocationDonut slices={slices}>
                  <DonutCenterValue>{summary.pricedCount}</DonutCenterValue>
                  <DonutCenterLabel>assets</DonutCenterLabel>
                </AllocationDonut>
              </DonutBox>
              <Legend>
                {slices.length === 0 ? (
                  <LegendRow>
                    <LegendAsset>no priced holdings yet</LegendAsset>
                  </LegendRow>
                ) : (
                  slices.map((s) => (
                    <LegendRow key={s.asset}>
                      <Swatch $color={s.color} />
                      <LegendAsset>{s.asset}</LegendAsset>
                      <LegendWeight>{(s.weight * 100).toFixed(1)}%</LegendWeight>
                    </LegendRow>
                  ))
                )}
              </Legend>
            </Allocation>

            {editing ? (
              <EditList>
                <EditHint>Quantities and average cost are yours to edit — saved to this browser.</EditHint>
                {draft.map((row) => (
                  <EditRow key={row.asset}>
                    <EditLabel>{row.asset}</EditLabel>
                    <Field
                      ref={queued?.existing && row.asset === queued.asset ? quantityFieldRef : undefined}
                      type="number"
                      inputMode="decimal"
                      value={row.quantity}
                      onChange={(e) => updateDraft(row.asset, "quantity", e.target.value)}
                      placeholder="qty"
                      aria-label={`${row.asset} quantity`}
                    />
                    <Field
                      type="number"
                      inputMode="decimal"
                      value={row.avgCost}
                      onChange={(e) => updateDraft(row.asset, "avgCost", e.target.value)}
                      placeholder="avg cost"
                      aria-label={`${row.asset} average cost`}
                    />
                    <IconButton onClick={() => removeRow(row.asset)} aria-label={`Remove ${row.asset}`}>
                      ✕
                    </IconButton>
                  </EditRow>
                ))}
                <EditRow>
                  <AssetField
                    value={adding.asset}
                    onChange={(e) => setAdding((a) => ({ ...a, asset: e.target.value }))}
                    placeholder="ASSET"
                    aria-label="New asset symbol"
                    spellCheck={false}
                  />
                  <Field
                    ref={queued !== null && !queued.existing ? quantityFieldRef : undefined}
                    type="number"
                    inputMode="decimal"
                    value={adding.quantity}
                    onChange={(e) => setAdding((a) => ({ ...a, quantity: e.target.value }))}
                    placeholder="qty"
                    aria-label="New asset quantity"
                  />
                  <Field
                    type="number"
                    inputMode="decimal"
                    value={adding.avgCost}
                    onChange={(e) => setAdding((a) => ({ ...a, avgCost: e.target.value }))}
                    placeholder="avg cost"
                    aria-label="New asset average cost"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitAdd();
                    }}
                  />
                  <AddButton $primary onClick={commitAdd}>
                    add
                  </AddButton>
                </EditRow>
                {draft.length > 0 && (
                  <EditActions>
                    <HeadButton onClick={clearAll}>clear all</HeadButton>
                  </EditActions>
                )}
              </EditList>
            ) : summary.positions.length === 0 ? (
              <EmptyState>
                <span>no holdings yet — press + on any market row to add an asset</span>
                <HeadButton onClick={startEditing}>add manually</HeadButton>
              </EmptyState>
            ) : (
              <Table>
                <TableHead>
                  <Th>Asset</Th>
                  <Th $right>Amount</Th>
                  <Th $right>Price</Th>
                  <Th $right>24h</Th>
                  <Th $right>Value</Th>
                </TableHead>
                {summary.positions.map((p) => (
                  <Tr key={p.asset} $muted={!p.priced}>
                    <AssetCell>
                      <Swatch $color={colorFor(p.asset, holdings)} />
                      {p.asset}
                    </AssetCell>
                    <NumDim>{formatQuantity(p.quantity)}</NumDim>
                    {p.priced ? <Num>{formatPrice(p.price)}</Num> : <NoMarket>no market</NoMarket>}
                    {p.priced ? (
                      <Signed $dir={dir(p.change24hPct)}>{pct(p.change24hPct)}</Signed>
                    ) : (
                      <NumDim>—</NumDim>
                    )}
                    {p.priced ? <Num>{formatUsd(p.value)}</Num> : <NumDim>—</NumDim>}
                  </Tr>
                ))}
              </Table>
            )}
          </Scroll>
        </Panel>
      </Align>
    </Backdrop>
  );
}
