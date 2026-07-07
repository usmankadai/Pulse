import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import StyledComponentsRegistry from "@/lib/styled-components-registry";
import { GlobalStyle } from "@/styles/global-style";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Absolute base for og:image and friends; crawlers reject relative URLs.
  metadataBase: new URL("https://pulse.usmankadai.dev"),
  title: "Pulse — Real-Time Crypto Market Dashboard",
  description:
    "Live crypto market data from Binance WebSocket streams: 2,000+ symbols, trade tape, order book, and candlesticks at 60fps.",
  openGraph: {
    title: "Pulse — Real-Time Crypto Market Dashboard",
    description:
      "2,000+ live symbols, order book, trade tape and candlesticks — streamed from Binance and rendered at 60fps.",
    url: "/",
    siteName: "Pulse",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <StyledComponentsRegistry>
          <GlobalStyle />
          {children}
        </StyledComponentsRegistry>
      </body>
    </html>
  );
}
