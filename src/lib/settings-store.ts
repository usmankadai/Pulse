/**
 * User preferences, persisted to localStorage. Same contract as
 * portfolioStore: load() once in the browser, immutable snapshots for
 * useSyncExternalStore, and a sanitiser so a corrupt or outdated stored value
 * can never put the app in a state it can't render.
 */
import type { QuoteFilter, RowLimit } from "./view-store";

export const THEMES = ["system", "dark", "light"] as const;
export const DIRECTIONS = ["green-red", "blue-orange", "red-green"] as const;
export const FLASH_MODES = ["system", "on", "off"] as const;
export const TIME_ZONES = ["local", "utc"] as const;
export const HOLDINGS_ACCESS = ["ask", "never"] as const;

export type ThemeSetting = (typeof THEMES)[number];
/** Colour pair for price direction: up/down. "red-green" is red up (East Asian convention). */
export type DirectionSetting = (typeof DIRECTIONS)[number];
/** "system" follows prefers-reduced-motion. */
export type FlashSetting = (typeof FLASH_MODES)[number];
export type TimeZoneSetting = (typeof TIME_ZONES)[number];
/** Whether Pulse Assistant may read portfolio holdings: ask once per chat, or never. */
export type HoldingsAccessSetting = (typeof HOLDINGS_ACCESS)[number];

export interface Settings {
  readonly theme: ThemeSetting;
  readonly direction: DirectionSetting;
  readonly priceFlash: FlashSetting;
  /** Applied when Pulse opens; changing them doesn't move the current view. */
  readonly defaultQuote: QuoteFilter;
  readonly defaultLimit: RowLimit;
  readonly timeZone: TimeZoneSetting;
  readonly showHud: boolean;
  readonly assistantEnabled: boolean;
  readonly holdingsAccess: HoldingsAccessSetting;
  /** Highest APP_VERSION whose What's new the user has opened (not shown in the panel). */
  readonly seenVersion: number;
  /** The first-visit "New: ask about the market" hint has been dismissed or the assistant opened. */
  readonly assistantHintDismissed: boolean;
}

export const SETTINGS_STORAGE_KEY = "pulse.settings.v1";

export const defaultSettings: Settings = {
  theme: "system",
  direction: "green-red",
  priceFlash: "system",
  defaultQuote: "USDT",
  defaultLimit: 50,
  timeZone: "local",
  showHud: true,
  assistantEnabled: true,
  holdingsAccess: "ask",
  seenVersion: 0,
  assistantHintDismissed: false,
};

function pick<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  // `as T` is safe: includes() has just confirmed value is one of `allowed`.
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Keep each known field only if it holds an allowed value; everything else falls back to the default. */
export function sanitizeSettings(raw: unknown): Settings {
  if (typeof raw !== "object" || raw === null) return defaultSettings;
  const r = raw as Record<string, unknown>; // narrowed to a non-null object just above
  return {
    theme: pick(THEMES, r.theme, defaultSettings.theme),
    direction: pick(DIRECTIONS, r.direction, defaultSettings.direction),
    priceFlash: pick(FLASH_MODES, r.priceFlash, defaultSettings.priceFlash),
    defaultQuote: pick<QuoteFilter>(["USDT", "all"], r.defaultQuote, defaultSettings.defaultQuote),
    defaultLimit: pick<RowLimit>([50, 200, "all"], r.defaultLimit, defaultSettings.defaultLimit),
    timeZone: pick(TIME_ZONES, r.timeZone, defaultSettings.timeZone),
    showHud: typeof r.showHud === "boolean" ? r.showHud : defaultSettings.showHud,
    assistantEnabled:
      typeof r.assistantEnabled === "boolean" ? r.assistantEnabled : defaultSettings.assistantEnabled,
    holdingsAccess: pick(HOLDINGS_ACCESS, r.holdingsAccess, defaultSettings.holdingsAccess),
    seenVersion:
      typeof r.seenVersion === "number" && Number.isInteger(r.seenVersion) && r.seenVersion >= 0
        ? r.seenVersion
        : defaultSettings.seenVersion,
    assistantHintDismissed:
      typeof r.assistantHintDismissed === "boolean"
        ? r.assistantHintDismissed
        : defaultSettings.assistantHintDismissed,
  };
}

export class SettingsStore {
  private settings: Settings = defaultSettings;
  private readonly listeners = new Set<() => void>();
  private loaded = false;

  constructor(private readonly storage: () => Storage | null) {}

  /** Idempotent; browser only. SSR and the first render use the defaults. */
  load(): void {
    if (this.loaded) return;
    const storage = this.storage();
    if (storage === null) return;
    this.loaded = true;
    try {
      const raw = storage.getItem(SETTINGS_STORAGE_KEY);
      if (raw !== null) this.settings = sanitizeSettings(JSON.parse(raw));
    } catch {
      // Corrupt or blocked storage: keep the defaults.
    }
    this.notify();
  }

  getSnapshot = (): Settings => this.settings;

  /**
   * Whether the stored settings have been read. UI that would look wrong
   * for a returning user if shown with the defaults (a first-visit hint)
   * waits for this.
   */
  isLoaded = (): boolean => this.loaded;

  update = (patch: Partial<Settings>): void => {
    const next = sanitizeSettings({ ...this.settings, ...patch });
    if (sameSettings(next, this.settings)) return;
    this.settings = next;
    this.persist();
    this.notify();
  };

  reset = (): void => {
    if (sameSettings(this.settings, defaultSettings)) return;
    this.settings = defaultSettings;
    this.persist();
    this.notify();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private persist(): void {
    try {
      this.storage()?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Full or blocked storage: the setting still applies for this session.
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

function sameSettings(a: Settings, b: Settings): boolean {
  return (Object.keys(a) as (keyof Settings)[]).every((key) => a[key] === b[key]);
}

export const settingsStore = new SettingsStore(() =>
  typeof window === "undefined" ? null : window.localStorage,
);
