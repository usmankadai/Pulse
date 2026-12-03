# Pulse — Real-Time Crypto Market Dashboard

**Live: [pulse.usmankadai.dev](https://pulse.usmankadai.dev)** · open it and watch the counter in the bottom-right corner.

Pulse consumes Binance's public WebSocket market streams directly in the browser — every symbol on the exchange, plus per-pair trades, order book depth and candlesticks — and renders them at a stable frame rate. The on-screen performance HUD shows the throughput as you watch: market updates received per second, UI state commits per second, FPS and heap. The gap between the first two numbers *is* the architecture.

Built with Next.js (App Router), React, TypeScript strict, and styled-components. No state-management library, no chart library, no backend — each absence is a decision, explained below.

## What it does

- **Market grid** — live state for 2,000+ symbols from one stream; virtualised (30 DOM rows regardless of list size), sortable, quote-filtered, searchable (`/` to focus), with per-row canvas sparklines and full-row tick flashes.
- **Pair detail** — click any row: trade tape (newest-first, ring-buffered), order book (20×2 depth bars at 10Hz), and a hand-built canvas chart — area overview in the compact panel, full OHLC candlesticks with volume in full-chart mode.
- **Chart interactions** — crosshair with real OHLC tooltip, scroll/pinch zoom anchored at the cursor, drag/swipe pan through ~16h of 1m history, gesture axis-locking so trackpad swipes don't zoom mid-pan; on touch: tap to peek, long-press to scrub.
- **Portfolio** — a live-valued book: add assets straight from the grid (the `+`/`✓` before each symbol), and every position is marked to the streaming prices in real time — total value ticking, 24h change, unrealized P&L against your cost basis, and a canvas allocation donut whose weights shift as the market moves. Empty by default; holdings persist in the browser. The grid only *requests* — the panel is the single place the book is edited, so nothing reachable from the hot path is destructive.
- **Integrity layer** — visible connection state (live / reconnecting / stale), automatic reconnection with exponential backoff and jitter, 10-second staleness detection, and degraded states that visibly grey the data: in a money UI, stale prices must never look fresh. The portfolio dims with it — values derived from stale prices must not look fresh either.
- **Responsive** — desktop-first; on phones the grid pans horizontally with a pinned symbol column, the detail panel stacks, and the chart is fully touch-operable.

## Architecture

```
Binance ── wss (4 stream types) ──► SocketManager ──► typed parsers ──► FrameBatcher
   │                                (one connection,                        │ flush ≤ once
   └────── REST /api/v3/klines ──┐   reconnect/backoff,                     ▼ per frame
           (one call: chart seed)│   staleness watchdog)              MarketStore / PairFeed
                                 └──────────────────────────────►    (Maps + ring buffers)
                                                                            │ version++, notify
                                                                            ▼
                                                              React DOM (structure, controls)
                                                              Canvas (sparklines, chart)
```

The non-negotiable rules this codebase is built on:

1. **One WebSocket manager owns the connection.** Components subscribe through a thin, typed API and never touch sockets.
2. **Never `setState` per message.** Updates buffer at wire speed and flush to React at most once per animation frame (`requestAnimationFrame`), with a timer fallback for hidden tabs — browsers suspend rAF when a tab is backgrounded, and without the fallback the buffer would grow unbounded.
3. **Ring buffers everywhere in the hot path** — trade tape (200), sparkline history (120/symbol), candles (960). Fixed memory no matter how long the app runs.
4. **Canvas for anything fast, DOM for everything else.** The chart repaints ~hundreds of rects per commit; the order book at exactly 10Hz stays DOM (selectable, accessible, within budget).
5. **Strict types for every payload**, hand-written from the Binance docs. `any` is a lint error; every `as` cast carries a justification comment.
6. **The store layer *is* the state management.** Mutable Maps + a version counter read via `useSyncExternalStore` — Redux/Zustand would add indirection to a problem that is purely about update frequency, which the batcher already solves.

## Engineering notes worth reading

- [`raf-batcher.ts`](src/lib/engine/raf-batcher.ts) — the heart: injectable scheduler (unit-testable without a browser), hidden-tab fallback.
- [`socket-manager.ts`](src/lib/engine/socket-manager.ts) — reconnect with equal jitter, dead-pipe detection (the market never goes silent, so 10s of silence means the connection is lying), and control-message coalescing: Binance allows 5 inbound messages/sec, so subscribe/unsubscribe requests collect for 50ms and net out — opening and instantly closing a pair sends zero messages.
- [`pair-feed.ts`](src/lib/engine/pair-feed.ts) — snapshot + stream: one REST call seeds the chart while live candles stream in; the merge is idempotent because candles key on `openTime`.
- [`chart-view.ts`](src/lib/chart-view.ts) — all zoom/pan/axis math as pure functions with exhaustive unit tests; the canvas component is just painting and pointer plumbing.
- [`use-virtual-rows.ts`](src/lib/use-virtual-rows.ts) — hand-rolled fixed-height virtualisation in ~30 lines, shared by grid and tape.
- [`portfolio.ts`](src/lib/portfolio.ts) — pure valuation: holdings × live snapshot → positions, weights, 24h change, P&L. Assets without a live USDT market are carried as "unpriced" rather than silently valued at zero — a missing price must never read as a zero balance.
- The mobile grid's pinned symbol column is flexbox, not CSS grid, because a sticky **grid item** is confined to its own track while a sticky **flex item** can stick across the row — a spec corner that produced a memorable bug.

## Data source

Binance public market data only — no API key, no auth, no proxy; the browser connects directly.

| Stream | Purpose | Rate |
| --- | --- | --- |
| `!miniTicker@arr` | every symbol that ticked | 1 push/sec, up to ~2,000 symbols each |
| `<symbol>@trade` | executed trades for the open pair | continuous |
| `<symbol>@depth20@100ms` | top 20 order book levels | 10/sec (= 400 level-updates/sec) |
| `<symbol>@kline_1m` | live candlestick | ~1–2/sec |
| `GET /api/v3/klines` | the one REST call: ~16h chart seed on pair open | once per pair open |

Terminology the HUD is careful about: an *update* is one market data point unpacked from a frame (one miniTicker frame can carry 2,000 of them). The HUD reports updates/sec, never frames/sec.

## Testing

- **Unit (vitest)** — ring buffer (wrap-around, `replaceLast`), batcher (coalescing, empty frames, the hidden-tab timer fallback under fake clocks), all chart view-window math, and portfolio valuation (weights, cash, 24h attribution, P&L, unpriced assets). `npm test`.
- **End-to-end (Playwright)** — a *live-data* smoke test: builds the production bundle, serves it, connects to real Binance, and asserts the connection goes live, the grid fills past 50 symbols, the HUD reports updates/sec > 0, and a pair detail streams book + tape. Deliberate: if Binance is unreachable, users are down too — that's information, not flakiness. Run locally before a release with `npm run test:e2e`; it isn't in CI because Binance's WebSocket doesn't connect from GitHub-hosted runners.
- **CI** — GitHub Actions runs lint + unit tests on every push and pull request. Deployment is Vercel's git integration.

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests
npm run test:e2e   # production build + live smoke (needs network)
```

Dev console trick: `__pulseSocket.dropConnectionForTesting()` force-drops the socket so you can watch the reconnect path — status flips to reconnecting, prices grey out, then it recovers with a full resubscribe.

## Structure

```
src/
  app/                 pages: dashboard, /connectivity diagnostic, icon + OG card
  lib/engine/          the core: socket manager, parsers, batcher, stores, ring buffer
  lib/                 chart math, virtualisation, formatting (plain TS, unit-tested)
  components/          grid, rows, chart, book, tape, HUD, status (React + canvas)
  styles/              theme tokens, global style
e2e/                   Playwright live smoke tests
```

## Deliberately not here

No auth, accounts, database, or backend API routes. No trading of any kind. No historical data beyond the single chart-seed call — no pagination, no backfill infrastructure. The scope discipline is part of the design: this is a real-time streaming UI, and everything in the repo serves that.

The portfolio keeps to the same line: holdings live in localStorage because owning user state is a backend concern this project deliberately doesn't have. In an institutional setting positions would stream from the trading backend — the holdings store is a stand-in for exactly that feed, and swapping localStorage for a positions stream wouldn't change the valuation layer, the donut, or the P&L by a line.
