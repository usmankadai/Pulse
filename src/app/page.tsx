"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import styled from "styled-components";
import AssistantHint from "@/components/assistant-hint";
import AssistantPanel from "@/components/assistant-panel";
import ConnectionStatus from "@/components/connection-status";
import MarketGrid from "@/components/market-grid";
import PairDetail from "@/components/pair-detail";
import PerformanceHud from "@/components/performance-hud";
import PortfolioPanel from "@/components/portfolio-panel";
import SettingsPanel from "@/components/settings-panel";
import SparkleIcon from "@/components/sparkle-icon";
import WhatsNewPanel from "@/components/whats-new-panel";
import { applyAppearance } from "@/lib/appearance";
import { assistantStore } from "@/lib/assistant/assistant";
import { marketStore } from "@/lib/engine/market-store";
import { settingsStore } from "@/lib/settings-store";
import { useConnectionState } from "@/lib/use-connection-state";
import { useSettings, useSettingsLoaded } from "@/lib/use-settings";
import { useShortcutLabel } from "@/lib/use-shortcut-label";
import { useView } from "@/lib/use-view";
import { APP_VERSION } from "@/lib/version";
import { viewStore } from "@/lib/view-store";
import { colors, fonts, layout, tint } from "@/styles/theme";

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

  /* Phones: brand and status on the first row, search on the second, the
     three buttons sharing the third. Nothing may push the page sideways. */
  @media (max-width: 600px) {
    flex-wrap: wrap;
    gap: 10px 8px;
  }
`;

/** ⌘K / Ctrl K means nothing without a keyboard. */
const ShortcutHint = styled.span`
  color: ${colors.textSecondary};

  @media (max-width: 700px) {
    display: none;
  }
`;

const Brand = styled.span`
  font-family: ${fonts.mono};
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.3em;
`;

/** "v2 · what's new": opens the release panel; a dot marks a release not yet opened. */
const VersionBadge = styled.button<{ $unseen: boolean }>`
  align-self: center;
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 9px;
  font-family: ${fonts.mono};
  font-size: 11px;
  border-radius: 999px;
  border: 1px solid ${tint(colors.accent, 55)};
  background: ${tint(colors.accent, 10)};
  color: ${colors.textPrimary};
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    border-color: ${colors.accent};
  }

  &::after {
    content: "";
    display: ${(p) => (p.$unseen ? "block" : "none")};
    position: absolute;
    top: -2px;
    right: -2px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: ${colors.accent};
  }
`;

/** The "· what's new" part, dropped on phones where the top bar is tight. */
const BadgeDetail = styled.span`
  color: ${colors.textSecondary};

  @media (max-width: 600px) {
    display: none;
  }
`;

const Sub = styled.span`
  color: ${colors.textDim};
  font-size: 12px;

  @media (max-width: 600px) {
    display: none;
  }
`;

/**
 * Search lives in the top bar because it acts globally — it overrides the
 * grid's quote filter and row limit — unlike the grid-local controls in the
 * toolbar below.
 */
const SearchInput = styled.input`
  margin-left: auto;
  align-self: center;
  font-family: ${fonts.mono};
  font-size: 12px;
  width: 180px;
  padding: 4px 10px;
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

  /* Phones: search gets its own full-width row under the brand, at 16px so
     iOS Safari doesn't zoom the page when it's focused. */
  @media (max-width: 600px) {
    order: 2;
    flex: 1 1 100%;
    width: auto;
    min-width: 0;
    margin-left: 0;
    min-height: 36px;
    font-size: 16px;
  }
`;

const TopBarButton = styled.button<{ $active?: boolean }>`
  align-self: center;
  font-family: ${fonts.mono};
  font-size: 12px;
  letter-spacing: 0.06em;
  padding: 5px 12px;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$active ? colors.accent : colors.border)};
  background: ${(p) => (p.$active ? colors.surface : "transparent")};
  color: ${(p) => (p.$active ? colors.textPrimary : colors.textSecondary)};
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    color: ${colors.textPrimary};
    border-color: ${colors.accent};
  }

  @media (max-width: 600px) {
    order: 3;
    flex: 1 1 0;
    min-height: 36px;
    text-align: center;
  }
`;

/**
 * Pulse Assistant's button: the app's accent blue all the time, the colour
 * that already means "assistant" (action chips, highlighted rows, chart
 * overlays), so it stands out from Portfolio and Settings without using the
 * yellow or red the app reserves for feed warnings.
 */
const AssistantButton = styled(TopBarButton)`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-color: ${colors.accent};
  background: ${(p) => tint(colors.accent, p.$active ? 28 : 14)};
  color: ${colors.textPrimary};

  &:hover {
    background: ${tint(colors.accent, 24)};
  }

  svg {
    color: ${colors.accent};
    flex: 0 0 auto;
  }
`;

/**
 * Holds the Assistant button and, on a first visit, the hint under it. It
 * takes over the button's place in the top bar's phone layout (third row,
 * equal share).
 */
const AssistantSlot = styled.div`
  position: relative;
  align-self: center;
  display: flex;

  @media (max-width: 600px) {
    order: 3;
    flex: 1 1 0;

    & > button {
      flex: 1 1 auto;
    }
  }
`;

const StatusSlot = styled.span`
  align-self: center;

  @media (max-width: 600px) {
    order: 1;
    margin-left: auto;
  }
`;

const DegradedBanner = styled.div<{ $level: "warn" | "down" }>`
  padding: 5px 16px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${(p) => (p.$level === "warn" ? colors.warn : colors.danger)};
  background: ${(p) => tint(p.$level === "warn" ? colors.warn : colors.danger, 10)};
  border-top: 1px solid ${colors.border};
  border-bottom: 1px solid ${colors.border};
`;

const BannerLink = styled(Link)`
  color: inherit;
  text-underline-offset: 3px;
`;

/**
 * Everything data-bearing sits in here so degraded states dim it as one
 * unit — the cardinal sin in a money UI is stale data that looks fresh.
 * Deliberately `opacity`, not `filter`: a filtered ancestor becomes the
 * containing block for position:fixed children, which would break the
 * detail panel overlay.
 */
/** Market data on the left, Pulse Assistant docked on the right when open. */
const Workspace = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

const DataArea = styled.div<{ $degraded: boolean }>`
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  opacity: ${(p) => (p.$degraded ? 0.45 : 1)};
  transition: opacity 300ms ease;
`;

export default function Home() {
  // View state lives in viewStore so non-React callers (the assistant's UI
  // tools, later) change the dashboard through the same commands as clicks.
  const view = useView();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const topBarRef = useRef<HTMLElement | null>(null);

  // Publish the top bar's height so slide-over panels can start below it
  // (OverlayFrame). Measured, not hard-coded: it changes when it wraps.
  useEffect(() => {
    const bar = topBarRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--pulse-topbar-h", `${bar.getBoundingClientRect().bottom}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--pulse-topbar-h");
    };
  }, []);
  const handleSelect = useCallback(
    (symbol: string) => viewStore.dispatch({ type: "openPair", symbol }),
    [],
  );
  const handleClose = useCallback(() => viewStore.dispatch({ type: "closePair" }), []);
  // A grid row's + button: open the portfolio with that asset queued.
  const handleRequestPortfolio = useCallback(
    (asset: string) => viewStore.dispatch({ type: "openPortfolio", asset }),
    [],
  );
  const handlePortfolioClose = useCallback(
    () => viewStore.dispatch({ type: "closePortfolio" }),
    [],
  );
  const handleSettingsClose = useCallback(() => viewStore.dispatch({ type: "closeSettings" }), []);
  const handleWhatsNewClose = useCallback(() => viewStore.dispatch({ type: "closeWhatsNew" }), []);
  const handleAssistantClose = useCallback(() => viewStore.dispatch({ type: "closeAssistant" }), []);
  const settings = useSettings();
  const shortcut = useShortcutLabel();
  // First-visit hint: only once the stored settings are known, so a returning
  // visitor who dismissed it never sees it flash in from the defaults.
  const settingsLoaded = useSettingsLoaded();
  const showHint =
    settingsLoaded && settings.assistantEnabled && !settings.assistantHintDismissed && !view.assistantOpen;
  const dismissHint = useCallback(() => settingsStore.update({ assistantHintDismissed: true }), []);
  const assistantOpen = view.assistantOpen && settings.assistantEnabled;
  const connection = useConnectionState();
  // "connecting" isn't degraded: there's no data on screen yet to mistrust.
  const degraded = connection === "stale" || connection === "reconnecting";

  useEffect(() => {
    marketStore.start();
    settingsStore.load();
    assistantStore.restore();
    // Defaults apply once, when Pulse opens; later changes to them leave the current view alone.
    const { defaultQuote, defaultLimit } = settingsStore.getSnapshot();
    viewStore.dispatch({ type: "setQuote", quote: defaultQuote });
    viewStore.dispatch({ type: "setLimit", limit: defaultLimit });
  }, []);

  // Opening the assistant, by any route, retires the first-visit hint.
  useEffect(() => {
    if (view.assistantOpen && !settingsStore.getSnapshot().assistantHintDismissed) {
      settingsStore.update({ assistantHintDismissed: true });
    }
  }, [view.assistantOpen]);

  // Keep <html>'s theme attributes in step with the settings (the boot script
  // set them before paint; this follows later changes).
  useEffect(() => {
    applyAppearance(document.documentElement, settings);
  }, [settings]);

  // Terminal convention: "/" focuses search from anywhere on the page;
  // ⌘K / Ctrl+K opens and closes Pulse Assistant.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!settingsStore.getSnapshot().assistantEnabled) return;
        event.preventDefault();
        viewStore.dispatch({ type: "toggleAssistant" });
        return;
      }
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
      if (event.key !== "/" || typing) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Shell>
      <TopBar ref={topBarRef}>
        <Brand>PULSE</Brand>
        <VersionBadge
          $unseen={settings.seenVersion < APP_VERSION}
          onClick={() => viewStore.dispatch({ type: "openWhatsNew" })}
          aria-label={`Pulse v${APP_VERSION}: what's new`}
        >
          v{APP_VERSION}
          <BadgeDetail>· what&apos;s new</BadgeDetail>
        </VersionBadge>
        <Sub>real-time crypto market dashboard</Sub>
        <SearchInput
          ref={searchRef}
          value={view.query}
          onChange={(e) => viewStore.dispatch({ type: "setQuery", query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              viewStore.dispatch({ type: "setQuery", query: "" });
              e.currentTarget.blur();
            }
          }}
          placeholder="search symbols  /"
          aria-label="Search symbols"
          spellCheck={false}
        />
        {settings.assistantEnabled && (
          <AssistantSlot>
            <AssistantButton
              $active={view.assistantOpen}
              aria-pressed={view.assistantOpen}
              aria-keyshortcuts="Meta+K Control+K"
              onClick={() => viewStore.dispatch({ type: "toggleAssistant" })}
            >
              <SparkleIcon />
              Assistant
              {/* The space keeps screen readers from reading "AssistantCtrl K"; flex ignores it for layout. */}
              {shortcut !== null && <ShortcutHint> {shortcut}</ShortcutHint>}
            </AssistantButton>
            {showHint && <AssistantHint onDismiss={dismissHint} />}
          </AssistantSlot>
        )}
        <TopBarButton
          onClick={() => viewStore.dispatch({ type: "openPortfolio", asset: null })}
          aria-label="Open portfolio"
        >
          ◑ Portfolio
        </TopBarButton>
        <TopBarButton
          onClick={() => viewStore.dispatch({ type: "openSettings" })}
          aria-label="Open settings"
        >
          Settings
        </TopBarButton>
        <StatusSlot>
          <ConnectionStatus state={connection} />
        </StatusSlot>
      </TopBar>
      {connection === "reconnecting" && (
        <DegradedBanner $level="warn">
          connection lost — reconnecting; prices shown may be stale ·{" "}
          <BannerLink href="/connectivity">check connection</BannerLink>
        </DegradedBanner>
      )}
      {connection === "stale" && (
        <DegradedBanner $level="down">
          stream silent — prices are stale; forcing a reconnect ·{" "}
          <BannerLink href="/connectivity">check connection</BannerLink>
        </DegradedBanner>
      )}
      <Workspace>
        <DataArea $degraded={degraded}>
          <MarketGrid onSelectSymbol={handleSelect} onRequestPortfolio={handleRequestPortfolio} />
          {/* Keyed by symbol: switching pairs remounts with a fresh PairFeed. */}
          {view.selectedSymbol !== null && (
            <PairDetail
              key={view.selectedSymbol}
              symbol={view.selectedSymbol}
              onClose={handleClose}
            />
          )}
          {/* Inside DataArea so degraded states dim it too: portfolio values are
              derived from the same prices and must not look fresh when stale. */}
          {view.portfolio.open && (
            <PortfolioPanel
              initialAsset={view.portfolio.initialAsset}
              onClose={handlePortfolioClose}
            />
          )}
        </DataArea>
        {/* Outside DataArea: the assistant shows its own stale-feed state instead of dimming. */}
        {assistantOpen && <AssistantPanel onClose={handleAssistantClose} />}
      </Workspace>
      {/* Outside DataArea: settings hold no market data, so they never dim. */}
      {view.settingsOpen && <SettingsPanel onClose={handleSettingsClose} />}
      {view.whatsNewOpen && <WhatsNewPanel onClose={handleWhatsNewClose} />}
      {settings.showHud && <PerformanceHud besideAssistant={assistantOpen} />}
    </Shell>
  );
}
