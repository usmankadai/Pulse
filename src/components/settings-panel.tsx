"use client";

/**
 * Settings panel: slides over the grid like the portfolio panel, so streams
 * keep running behind it. Every control writes straight to settingsStore;
 * there is no draft state or save button, changes apply as you make them.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import styled from "styled-components";
import { portfolioStore } from "@/lib/engine/portfolio-store";
import { settingsStore, type DirectionSetting, type Settings } from "@/lib/settings-store";
import { useResolvedTheme, useSettings } from "@/lib/use-settings";
import { colors, directionSwatch, fonts, layout, tint } from "@/styles/theme";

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

const CloseButton = styled.button`
  all: unset;
  margin-left: auto;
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
  /* The performance HUD sits above every overlay, bottom right; this lets
     the last rows scroll clear of it. */
  padding-bottom: 150px;
`;

const Section = styled.section`
  padding: 16px;
  border-bottom: 1px solid ${colors.border};
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const SectionTitle = styled.h3`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: ${colors.textSecondary};
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  font-size: 13px;
`;

const Label = styled.div`
  flex: 1;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const Hint = styled.span`
  font-size: 12px;
  color: ${colors.textSecondary};
`;

const Segmented = styled.div`
  display: flex;
  gap: 4px;
`;

const SegmentButton = styled.button<{ $active: boolean }>`
  font-family: ${fonts.mono};
  font-size: 11px;
  min-height: 30px;
  padding: 0 10px;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$active ? colors.accent : colors.border)};
  background: ${(p) => (p.$active ? colors.surface : "transparent")};
  color: ${(p) => (p.$active ? colors.textPrimary : colors.textSecondary)};
  cursor: pointer;

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const Switch = styled.button<{ $on: boolean }>`
  position: relative;
  flex: 0 0 auto;
  width: 40px;
  height: 24px;
  padding: 0;
  border-radius: 12px;
  border: 1px solid ${(p) => (p.$on ? colors.accent : colors.border)};
  background: ${(p) => (p.$on ? colors.accent : colors.surface)};
  cursor: pointer;

  &::after {
    content: "";
    position: absolute;
    top: 2px;
    left: ${(p) => (p.$on ? "18px" : "2px")};
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: ${(p) => (p.$on ? "#ffffff" : colors.textSecondary)};
    transition: left 120ms ease-out;
  }
`;

const Fieldset = styled.fieldset`
  margin: 0;
  padding: 0;
  border: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
`;

const Legend = styled.legend`
  padding: 0;
  margin-bottom: 6px;
`;

const Option = styled.label`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  cursor: pointer;

  input {
    margin: 0;
    accent-color: ${colors.accent};
  }
`;

const OptionText = styled.span`
  flex: 1;
`;

/** Previews of options that aren't active can't use the theme variables, so the colour comes in as a prop. */
const Sample = styled.span<{ $color: string }>`
  color: ${(p) => p.$color};
  font-family: ${fonts.mono};
  font-size: 12px;
  font-variant-numeric: tabular-nums;
`;

const ActionButton = styled.button<{ $danger?: boolean }>`
  font-family: ${fonts.mono};
  font-size: 11px;
  min-height: 30px;
  padding: 0 12px;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$danger ? tint(colors.danger, 60) : colors.border)};
  background: transparent;
  color: ${(p) => (p.$danger ? colors.danger : colors.textPrimary)};
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${(p) => (p.$danger ? colors.danger : colors.accent)};
  }

  &:disabled {
    cursor: default;
    color: ${colors.textDim};
  }
`;

const Footer = styled.p`
  margin: 0;
  padding: 10px 16px;
  border-top: 1px solid ${colors.border};
  font-size: 12px;
  color: ${colors.textSecondary};
`;

const DIRECTION_OPTIONS: { value: DirectionSetting; label: string; note?: string }[] = [
  { value: "green-red", label: "Green up, red down" },
  { value: "blue-orange", label: "Blue up, orange down", note: "colour-blind friendly" },
  { value: "red-green", label: "Red up, green down", note: "East Asian convention" },
];

interface SegmentedControlProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

function SegmentedControl<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <Segmented role="group" aria-label={label}>
      {options.map((option) => (
        <SegmentButton
          key={option.label}
          $active={option.value === value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </SegmentButton>
      ))}
    </Segmented>
  );
}

const update = (patch: Partial<Settings>) => settingsStore.update(patch);

export default function SettingsPanel({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const mode = useResolvedTheme();
  useSyncExternalStore(subPortfolio, getPortfolioVersion, getZero);
  const holdingCount = portfolioStore.getHoldings().length;
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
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

  const closeOnSelfClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const clearHoldings = () => {
    portfolioStore.clear();
    setConfirmClear(false);
  };

  return (
    <Backdrop onClick={closeOnSelfClick}>
      <Align onClick={closeOnSelfClick}>
        <Panel aria-label="Settings">
          <Head>
            <HeadTitle>SETTINGS</HeadTitle>
            <CloseButton onClick={onClose} aria-label="Close settings">
              ✕ esc
            </CloseButton>
          </Head>

          <Scroll>
            <Section>
              <SectionTitle>Appearance</SectionTitle>
              <Row>
                <Label>Theme</Label>
                <SegmentedControl
                  label="Theme"
                  value={settings.theme}
                  options={[
                    { value: "system", label: "System" },
                    { value: "dark", label: "Dark" },
                    { value: "light", label: "Light" },
                  ]}
                  onChange={(theme) => update({ theme })}
                />
              </Row>
              <Fieldset>
                <Legend>Price direction colours</Legend>
                {DIRECTION_OPTIONS.map((option) => {
                  const swatch = directionSwatch(mode, option.value);
                  return (
                    <Option key={option.value}>
                      <input
                        type="radio"
                        name="direction"
                        value={option.value}
                        checked={settings.direction === option.value}
                        onChange={() => update({ direction: option.value })}
                      />
                      <OptionText>
                        {option.label}
                        {option.note && <Hint> · {option.note}</Hint>}
                      </OptionText>
                      <Sample $color={swatch.up} aria-hidden>
                        +1.24%
                      </Sample>
                      <Sample $color={swatch.down} aria-hidden>
                        −0.87%
                      </Sample>
                    </Option>
                  );
                })}
              </Fieldset>
              <Row>
                <Label>
                  Price flashes
                  <Hint>System turns them off when your device asks for reduced motion</Hint>
                </Label>
                <SegmentedControl
                  label="Price flashes"
                  value={settings.priceFlash}
                  options={[
                    { value: "system", label: "System" },
                    { value: "on", label: "On" },
                    { value: "off", label: "Off" },
                  ]}
                  onChange={(priceFlash) => update({ priceFlash })}
                />
              </Row>
            </Section>

            <Section>
              <SectionTitle>Market grid</SectionTitle>
              <Row>
                <Label>
                  Default pairs
                  <Hint>Used when Pulse opens</Hint>
                </Label>
                <SegmentedControl
                  label="Default pairs"
                  value={settings.defaultQuote}
                  options={[
                    { value: "USDT", label: "USDT pairs" },
                    { value: "all", label: "All pairs" },
                  ]}
                  onChange={(defaultQuote) => update({ defaultQuote })}
                />
              </Row>
              <Row>
                <Label>
                  Default rows
                  <Hint>Used when Pulse opens</Hint>
                </Label>
                <SegmentedControl
                  label="Default rows"
                  value={settings.defaultLimit}
                  options={[
                    { value: 50, label: "Top 50" },
                    { value: 200, label: "Top 200" },
                    { value: "all", label: "All" },
                  ]}
                  onChange={(defaultLimit) => update({ defaultLimit })}
                />
              </Row>
              <Row>
                <Label>
                  Time zone
                  <Hint>Trade tape and chart times</Hint>
                </Label>
                <SegmentedControl
                  label="Time zone"
                  value={settings.timeZone}
                  options={[
                    { value: "local", label: "Local" },
                    { value: "utc", label: "UTC" },
                  ]}
                  onChange={(timeZone) => update({ timeZone })}
                />
              </Row>
              <Row>
                <Label id="hud-label">
                  Show performance HUD
                  <Hint>updates/sec, renders/sec, fps and heap</Hint>
                </Label>
                <Switch
                  role="switch"
                  aria-checked={settings.showHud}
                  aria-labelledby="hud-label"
                  $on={settings.showHud}
                  onClick={() => update({ showHud: !settings.showHud })}
                />
              </Row>
            </Section>

            <Section>
              <SectionTitle>Pulse Assistant · Powered by Claude</SectionTitle>
              <Row>
                <Label id="assistant-label">
                  Enable Pulse Assistant
                  <Hint>Hides the Assistant button and ⌘K when off</Hint>
                </Label>
                <Switch
                  role="switch"
                  aria-checked={settings.assistantEnabled}
                  aria-labelledby="assistant-label"
                  $on={settings.assistantEnabled}
                  onClick={() => update({ assistantEnabled: !settings.assistantEnabled })}
                />
              </Row>
              <Row>
                <Label>
                  Access to your holdings
                  <Hint>Holdings are sent to Claude only when you allow it</Hint>
                </Label>
                <SegmentedControl
                  label="Access to your holdings"
                  value={settings.holdingsAccess}
                  options={[
                    { value: "ask", label: "Ask each chat" },
                    { value: "never", label: "Never" },
                  ]}
                  onChange={(holdingsAccess) => update({ holdingsAccess })}
                />
              </Row>
            </Section>

            <Section>
              <SectionTitle>Data</SectionTitle>
              <Row>
                <Label>
                  Portfolio holdings
                  <Hint>
                    {holdingCount === 0
                      ? "None saved"
                      : `${holdingCount} ${holdingCount === 1 ? "asset" : "assets"} saved in this browser`}
                  </Hint>
                </Label>
                {confirmClear ? (
                  <>
                    <ActionButton onClick={() => setConfirmClear(false)}>Cancel</ActionButton>
                    <ActionButton $danger onClick={clearHoldings}>
                      Clear {holdingCount} for good
                    </ActionButton>
                  </>
                ) : (
                  <ActionButton
                    $danger
                    disabled={holdingCount === 0}
                    onClick={() => setConfirmClear(true)}
                  >
                    Clear holdings
                  </ActionButton>
                )}
              </Row>
              <Row>
                <Label>All settings</Label>
                <ActionButton onClick={() => settingsStore.reset()}>Reset to defaults</ActionButton>
              </Row>
            </Section>
          </Scroll>

          <Footer>Changes apply straight away and are saved in this browser.</Footer>
        </Panel>
      </Align>
    </Backdrop>
  );
}
