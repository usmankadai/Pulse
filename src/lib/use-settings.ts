import { useSyncExternalStore } from "react";
import { settingsStore, type Settings } from "./settings-store";

/** Current settings; the server snapshot is the defaults. */
export function useSettings(): Settings {
  return useSyncExternalStore(
    settingsStore.subscribe,
    settingsStore.getSnapshot,
    settingsStore.getSnapshot,
  );
}

const getServerLoaded = () => false;

/** Whether stored settings have been read (false on the server and before load()). */
export function useSettingsLoaded(): boolean {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.isLoaded, getServerLoaded);
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(listener: () => void): () => void {
  const media = window.matchMedia(REDUCED_MOTION);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const getReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;
const getServerReducedMotion = () => false;

/** Whether price-change flashes should play: on, or "system" and the OS doesn't ask for reduced motion. */
export function useFlashEnabled(): boolean {
  const { priceFlash } = useSettings();
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );
  return priceFlash === "on" || (priceFlash === "system" && !reduced);
}

const PREFERS_LIGHT = "(prefers-color-scheme: light)";

function subscribePrefersLight(listener: () => void): () => void {
  const media = window.matchMedia(PREFERS_LIGHT);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const getPrefersLight = () => window.matchMedia(PREFERS_LIGHT).matches;
const getServerPrefersLight = () => false;

/** The theme actually showing: the setting, with "system" resolved against the OS preference. */
export function useResolvedTheme(): "dark" | "light" {
  const { theme } = useSettings();
  const prefersLight = useSyncExternalStore(
    subscribePrefersLight,
    getPrefersLight,
    getServerPrefersLight,
  );
  if (theme === "system") return prefersLight ? "light" : "dark";
  return theme;
}
