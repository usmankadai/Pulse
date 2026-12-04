/**
 * Design tokens for the institutional-terminal look.
 *
 * `colors` holds CSS custom-property references, not hex values, so every
 * styled component follows the active theme with no ThemeProvider and no
 * re-render: switching theme only flips two attributes on <html>
 * (data-theme, data-direction) and the stylesheet below does the rest.
 * Canvas code can't resolve var() and reads the resolved values through
 * lib/canvas-palette instead.
 */
import { DIRECTIONS, type DirectionSetting } from "../lib/settings-store";

type Mode = "dark" | "light";

interface BasePalette {
  background: string;
  surface: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textDim: string;
  accent: string;
  warn: string;
  /** Status colours (live, stale, destructive). Fixed per theme, unlike up/down, which the direction setting can swap. */
  ok: string;
  danger: string;
}

interface DirectionPalette {
  up: string;
  down: string;
}

const base: Record<Mode, BasePalette> = {
  dark: {
    background: "#0a0b0d",
    surface: "#12141a",
    border: "#1f2430",
    textPrimary: "#e6e8ee",
    textSecondary: "#8b93a7",
    textDim: "#565e70",
    accent: "#4f8cff",
    warn: "#f0b90b",
    ok: "#2ebd85",
    danger: "#f6465d",
  },
  // Light values keep the dark theme's hierarchy and pass 4.5:1 for text
  // on the light background (textDim included: it carries small labels).
  light: {
    background: "#f7f8fa",
    surface: "#ffffff",
    border: "#dde1e8",
    textPrimary: "#12151c",
    textSecondary: "#4b5365",
    textDim: "#687083",
    accent: "#2563d9",
    warn: "#9a6700",
    ok: "#0e8a5c",
    danger: "#d32f45",
  },
};

/**
 * Price direction colours per theme. Blue/orange stays distinguishable for
 * red-green colour blindness; red-green is red up (East Asian convention).
 * Light variants are darker so up/down text passes contrast on white.
 */
const direction: Record<Mode, Record<DirectionSetting, DirectionPalette>> = {
  dark: {
    "green-red": { up: "#2ebd85", down: "#f6465d" },
    "blue-orange": { up: "#3987e5", down: "#e5803a" },
    "red-green": { up: "#f6465d", down: "#2ebd85" },
  },
  light: {
    "green-red": { up: "#0e8a5c", down: "#d32f45" },
    "blue-orange": { up: "#1f66c7", down: "#c25510" },
    "red-green": { up: "#d32f45", down: "#0e8a5c" },
  },
};

/** Up/down colours of a direction setting in a given mode, for previews of options that aren't active. */
export function directionSwatch(mode: Mode, setting: DirectionSetting): DirectionPalette {
  return direction[mode][setting];
}

export type { Mode as ThemeMode };

export type ColorToken = keyof BasePalette | keyof DirectionPalette;

export const COLOR_TOKENS: readonly ColorToken[] = [
  "background",
  "surface",
  "border",
  "textPrimary",
  "textSecondary",
  "textDim",
  "accent",
  "warn",
  "ok",
  "danger",
  "up",
  "down",
];

/** CSS custom-property name for a token, e.g. textPrimary → --c-text-primary. */
export function cssVarName(token: ColorToken): string {
  return `--c-${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

// The cast is safe: the object is built from COLOR_TOKENS, which lists every key of ColorToken.
export const colors = Object.fromEntries(
  COLOR_TOKENS.map((token) => [token, `var(${cssVarName(token)})`]),
) as Record<ColorToken, string>;

/** Dark theme, default directions: the values before any setting applies (SSR, canvas fallback). */
export const defaultPalette: Readonly<Record<ColorToken, string>> = {
  ...base.dark,
  ...direction.dark["green-red"],
};

/** `color` at `percent`% over `over` (transparent by default), e.g. a 10% up tint. */
export function tint(color: string, percent: number, over = "transparent"): string {
  return `color-mix(in srgb, ${color} ${percent}%, ${over})`;
}

function declarations(values: Partial<Record<ColorToken, string>>): string {
  return (Object.entries(values) as [ColorToken, string][])
    .map(([token, value]) => `${cssVarName(token)}: ${value};`)
    .join(" ");
}

/**
 * Theme stylesheet. Dark is the default; light applies for data-theme="light",
 * or for "system" when the OS prefers light. Direction rules always include
 * data-direction (the root element always carries it), and the light ones also
 * include data-theme, so they outrank the dark ones by specificity rather than
 * source order.
 */
export function themeCss(): string {
  const directionRules = (mode: Mode, scope: string) =>
    DIRECTIONS.map(
      (d) => `${scope}[data-direction="${d}"] { ${declarations(direction[mode][d])} }`,
    ).join("\n");

  return `
:root { color-scheme: dark; ${declarations(base.dark)} }
${directionRules("dark", ":root")}
:root[data-theme="light"] { color-scheme: light; ${declarations(base.light)} }
${directionRules("light", ':root[data-theme="light"]')}
@media (prefers-color-scheme: light) {
  :root[data-theme="system"] { color-scheme: light; ${declarations(base.light)} }
  ${directionRules("light", ':root[data-theme="system"]')}
}`;
}

/**
 * Categorical palette for identity/allocation charts (the portfolio donut).
 * These eight hues are stepped for the app's near-black surface and validated
 * for colour-blind separation (OKLCH lightness band, chroma floor, adjacent
 * CVD ΔE, contrast ≥ 3:1). CVD sits in the 8–12 "floor" band, which is only
 * legal alongside secondary encoding — so the donut always ships a legend and
 * direct value labels, never colour alone. Deliberately distinct from
 * up/down, which encode price direction rather than identity.
 */
const darkSeries = [
  "#3987e5", // blue
  "#199e70", // aqua
  "#c98500", // yellow
  "#008300", // green
  "#9085e9", // violet
  "#e66767", // red
  "#d55181", // magenta
  "#d95926", // orange
];

/**
 * The same eight hues for the light theme, darkened where needed so every
 * slice keeps ≥ 3.6:1 against the light background (≥ 3.8:1 on white).
 * Green, magenta and orange already met it and are unchanged.
 */
const lightSeries = [
  "#3082e4", // blue
  "#179368", // aqua
  "#b27600", // yellow
  "#008300", // green
  "#7e72e5", // violet
  "#e24f4f", // red
  "#d55181", // magenta
  "#d95926", // orange
];

/** The categorical palette for the theme on screen. Canvas needs literal colours, so it can't follow var(). */
export function seriesFor(mode: Mode): readonly string[] {
  return mode === "light" ? lightSeries : darkSeries;
}

/**
 * Overflow slot: assets beyond the eighth collapse into a muted "Other"
 * slice. A literal, not colors.textDim: the donut is drawn on canvas, which
 * can't resolve var(), and this mid grey reads on both themes.
 */
export const seriesOther = "#6b7385";

export const fonts = {
  sans: "var(--font-geist-sans), system-ui, sans-serif",
  mono: "var(--font-geist-mono), ui-monospace, monospace",
};

export const layout = {
  /* The app frame: full-bleed below this, centered above it. The detail
     panel aligns to the same frame so overlays track the app, not the
     window (full-chart mode deliberately escapes to the whole window). */
  maxAppWidth: "1440px",
  /** Pulse Assistant's docked column. A number: the HUD offsets by it. */
  assistantWidthPx: 380,
};

/**
 * How far a docked Pulse Assistant column's left edge sits from the window's
 * right edge: the column, plus the margin outside the app frame on windows
 * wider than maxAppWidth.
 */
export const assistantDockInset = `calc(max(0px, (100vw - ${layout.maxAppWidth}) / 2) + ${layout.assistantWidthPx}px)`;
