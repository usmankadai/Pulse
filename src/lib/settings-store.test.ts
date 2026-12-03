import { describe, expect, it } from "vitest";
import {
  defaultSettings,
  sanitizeSettings,
  SETTINGS_STORAGE_KEY,
  SettingsStore,
} from "./settings-store";

/** Minimal in-memory Storage for the store under test. */
function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("sanitizeSettings", () => {
  it("returns defaults for non-objects", () => {
    expect(sanitizeSettings(null)).toBe(defaultSettings);
    expect(sanitizeSettings("dark")).toBe(defaultSettings);
  });

  it("keeps valid fields and replaces invalid ones with defaults", () => {
    const result = sanitizeSettings({
      theme: "light",
      direction: "purple-yellow",
      priceFlash: "off",
      defaultLimit: 999,
      showHud: "yes",
      extra: true,
    });
    expect(result).toEqual({
      ...defaultSettings,
      theme: "light",
      priceFlash: "off",
    });
  });

  it("accepts every allowed value of the union fields", () => {
    const result = sanitizeSettings({
      theme: "dark",
      direction: "red-green",
      defaultQuote: "all",
      defaultLimit: "all",
      timeZone: "utc",
      showHud: false,
      assistantEnabled: false,
      holdingsAccess: "never",
      seenVersion: 2,
      assistantHintDismissed: true,
    });
    expect(result.direction).toBe("red-green");
    expect(result.defaultLimit).toBe("all");
    expect(result.timeZone).toBe("utc");
    expect(result.showHud).toBe(false);
    expect(result.assistantEnabled).toBe(false);
    expect(result.holdingsAccess).toBe("never");
    expect(result.seenVersion).toBe(2);
    expect(result.assistantHintDismissed).toBe(true);
    expect(sanitizeSettings({ seenVersion: -1 }).seenVersion).toBe(0);
  });
});

describe("SettingsStore", () => {
  it("loads persisted settings once and notifies", () => {
    const storage = memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ theme: "light" }) });
    const store = new SettingsStore(() => storage);
    let calls = 0;
    store.subscribe(() => calls++);
    expect(store.isLoaded()).toBe(false);
    store.load();
    store.load();
    expect(store.isLoaded()).toBe(true);
    expect(store.getSnapshot().theme).toBe("light");
    expect(calls).toBe(1);
  });

  it("survives corrupt storage", () => {
    const storage = memoryStorage({ [SETTINGS_STORAGE_KEY]: "{not json" });
    const store = new SettingsStore(() => storage);
    store.load();
    expect(store.getSnapshot()).toEqual(defaultSettings);
  });

  it("does nothing without storage (SSR)", () => {
    const store = new SettingsStore(() => null);
    store.load();
    expect(store.getSnapshot()).toBe(defaultSettings);
  });

  it("persists updates, skips no-ops and rejects invalid values", () => {
    const storage = memoryStorage();
    const store = new SettingsStore(() => storage);
    store.load();
    let calls = 0;
    store.subscribe(() => calls++);

    store.update({ timeZone: "utc" });
    store.update({ timeZone: "utc" });
    expect(calls).toBe(1);
    expect(JSON.parse(storage.getItem(SETTINGS_STORAGE_KEY) ?? "{}").timeZone).toBe("utc");

    const before = store.getSnapshot();
    // @ts-expect-error: proving runtime values outside the union are refused
    store.update({ theme: "sepia" });
    expect(store.getSnapshot()).toBe(before);
  });

  it("reset restores the defaults", () => {
    const storage = memoryStorage();
    const store = new SettingsStore(() => storage);
    store.load();
    store.update({ showHud: false, direction: "blue-orange" });
    store.reset();
    expect(store.getSnapshot()).toBe(defaultSettings);
  });
});
