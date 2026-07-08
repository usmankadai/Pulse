/**
 * Design tokens for the institutional-terminal look.
 * Plain constants imported directly by styled components; no ThemeProvider,
 * so token access stays fully typed with zero runtime indirection.
 */
export const colors = {
  background: "#0a0b0d",
  surface: "#12141a",
  border: "#1f2430",
  textPrimary: "#e6e8ee",
  textSecondary: "#8b93a7",
  textDim: "#565e70",
  accent: "#4f8cff",
  up: "#2ebd85",
  down: "#f6465d",
  warn: "#f0b90b",
};

/**
 * Categorical palette for identity/allocation charts (the portfolio donut).
 * These eight hues are stepped for the app's near-black surface and validated
 * for colour-blind separation (OKLCH lightness band, chroma floor, adjacent
 * CVD ΔE, contrast ≥ 3:1). CVD sits in the 8–12 "floor" band, which is only
 * legal alongside secondary encoding — so the donut always ships a legend and
 * direct value labels, never colour alone. Deliberately distinct from
 * up/down, which encode price direction rather than identity.
 */
export const series = [
  "#3987e5", // blue
  "#199e70", // aqua
  "#c98500", // yellow
  "#008300", // green
  "#9085e9", // violet
  "#e66767", // red
  "#d55181", // magenta
  "#d95926", // orange
];

/** Overflow slot: assets beyond the eighth collapse into a muted "Other" slice. */
export const seriesOther = colors.textDim;

export const fonts = {
  sans: "var(--font-geist-sans), system-ui, sans-serif",
  mono: "var(--font-geist-mono), ui-monospace, monospace",
};

export const layout = {
  /* The app frame: full-bleed below this, centered above it. The detail
     panel aligns to the same frame so overlays track the app, not the
     window (full-chart mode deliberately escapes to the whole window). */
  maxAppWidth: "1440px",
};
