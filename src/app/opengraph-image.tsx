import { ImageResponse } from "next/og";

/**
 * Social share card (og:image / twitter:image), generated at build time via
 * the App Router file convention. Replace-with-screenshot path: drop a
 * 1200x630 `opengraph-image.png` in this folder and delete this file — the
 * static image wins.
 */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Pulse — real-time crypto market dashboard";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a0b0d",
          color: "#e6e8ee",
        }}
      >
        <svg width="260" height="130" viewBox="0 0 64 36">
          <path
            d="M2 22h12l6-16 9 26 7-18 4 8h22"
            fill="none"
            stroke="#2ebd85"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div style={{ display: "flex", fontSize: 104, letterSpacing: 46, marginLeft: 46 }}>
          PULSE
        </div>
        <div style={{ display: "flex", fontSize: 32, color: "#8b93a7", marginTop: 8 }}>
          Real-time crypto market dashboard
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#565e70", marginTop: 28 }}>
          2,000+ live symbols · Binance WebSocket streams · 60fps canvas rendering
        </div>
      </div>
    ),
    size,
  );
}
