/**
 * Resolved theme colours for canvas drawing. Canvas can't resolve CSS var(),
 * so this reads the custom properties off <html> once per theme change and
 * hands out a plain object of hex strings. CSS stays the single resolver of
 * which theme is active, so canvas and DOM can never disagree.
 *
 * Re-read when <html>'s data-theme or data-direction changes, or the OS
 * light/dark preference flips (it matters for the "system" theme).
 */
import { useSyncExternalStore } from "react";
import { COLOR_TOKENS, cssVarName, defaultPalette, type ColorToken } from "../styles/theme";

export type CanvasPalette = Readonly<Record<ColorToken, string>>;

/** Used for the server render and if a custom property is missing. */
const FALLBACK: CanvasPalette = defaultPalette;

let current: CanvasPalette | null = null;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

function read(): CanvasPalette {
  const style = getComputedStyle(document.documentElement);
  const entries = COLOR_TOKENS.map((token) => {
    const value = style.getPropertyValue(cssVarName(token)).trim();
    return [token, value === "" ? FALLBACK[token] : value];
  });
  // The cast is safe: entries has exactly one pair per ColorToken.
  return Object.fromEntries(entries) as CanvasPalette;
}

function refresh(): void {
  current = read();
  for (const listener of listeners) listener();
}

function watch(): () => void {
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-direction"],
  });
  const media = window.matchMedia("(prefers-color-scheme: light)");
  media.addEventListener("change", refresh);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", refresh);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (stopWatching === null) stopWatching = watch();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stopWatching !== null) {
      stopWatching();
      stopWatching = null;
      current = null; // re-read on next use; the theme may change while unwatched
    }
  };
}

function getSnapshot(): CanvasPalette {
  if (current === null) current = read();
  return current;
}

const getServerSnapshot = (): CanvasPalette => FALLBACK;

/**
 * Current palette for a canvas component. Returns a new object only when the
 * theme changes, so a component re-renders (and redraws) exactly then.
 */
export function useCanvasPalette(): CanvasPalette {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** "#rrggbb" plus alpha → "rgba(r, g, b, a)". Anything else is returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (match === null) return color;
  const [r, g, b] = match.slice(1).map((hex) => parseInt(hex, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
