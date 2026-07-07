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
