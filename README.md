# Pulse — Real-Time Crypto Market Dashboard

**Live: [pulse.usmankadai.dev](https://pulse.usmankadai.dev)** · open it and watch the counter in the bottom-right corner. The original version is kept online at [v1.pulse.usmankadai.dev](https://v1.pulse.usmankadai.dev) ([what changed](https://github.com/usmankadai/Pulse/compare/v1...main)).

Pulse consumes Binance's public WebSocket market streams directly in the browser — every symbol on the exchange, plus per-pair trades, order book depth and candlesticks — and renders them at a stable frame rate. The on-screen performance HUD shows the throughput as you watch: market updates received per second, UI state commits per second, FPS and heap. The gap between the first two numbers *is* the architecture.

**v2 adds Pulse Assistant** (powered by Claude): ask about what the market is doing and it answers from the same live data on the page, quoting what it read; ask it to show something and it rearranges the dashboard, with undo. It runs its agent loop in the browser against the existing stores, so the streaming engine underneath is unchanged from v1.

Built with Next.js (App Router), React, TypeScript strict, and styled-components. No state-management library, no chart library, and no backend apart from one deliberate exception — a proxy route that keeps the Claude API key off the client. Each absence is a decision, explained below.

## What it does

- **Market grid** — live state for 2,000+ symbols from one stream; virtualised (30 DOM rows regardless of list size), sortable, quote-filtered, searchable (`/` to focus), with per-row canvas sparklines and full-row tick flashes.
- **Pair detail** — click any row: trade tape (newest-first, ring-buffered), order book (20×2 depth bars at 10Hz), and a hand-built canvas chart — area overview in the compact panel, full OHLC candlesticks with volume in full-chart mode.
- **Chart interactions** — crosshair with real OHLC tooltip, scroll/pinch zoom anchored at the cursor, drag/swipe pan through ~16h of 1m history, gesture axis-locking so trackpad swipes don't zoom mid-pan; on touch: tap to peek, long-press to scrub.
- **Portfolio** — a live-valued book: add assets straight from the grid (the `+`/`✓` before each symbol), and every position is marked to the streaming prices in real time — total value ticking, 24h change, unrealized P&L against your cost basis, and a canvas allocation donut whose weights shift as the market moves. Empty by default; holdings persist in the browser. The grid only *requests* — the panel is the single place the book is edited, so nothing reachable from the hot path is destructive.
- **Pulse Assistant** *(v2)* — a chat column docked beside the data (`⌘K` / `Ctrl K`; a bottom sheet on phones).
  - *Reads* through tools over the live stores: top movers, a symbol's 24h snapshot, the current order book, recent trades, 1m candles, SMA/EMA/RSI/VWAP, and — only after the user allows it for that chat — their portfolio. Every answer shows the tool calls it made, with timings, and a line with time to first token, tokens and prompt-cache hit rate.
  - *Acts* through the same commands the UI's own controls use: open a pair, switch to full chart, sort/filter/search the grid, highlight rows, draw indicator lines on the chart. Actions show as blue chips, and **Undo changes** puts the dashboard back.
  - *Stays honest*: it can only see what Pulse streams (24h tickers, ~2 minutes of price history, the top 20 book levels, ~16h of 1m candles), says so when asked about anything else, and refuses to answer while the feed is stale.
  - The conversation survives a reload in the same tab; **New chat** or closing the tab ends it.
- **Settings** *(v2)* — theme (system / dark / light), price-direction colours (green/red, a colour-blind-friendly blue/orange, or red-up), price flashes (follows reduced-motion by default), default filters, local/UTC times, the HUD, and the assistant's access to holdings. Everything applies instantly and persists in the browser.
- **Integrity layer** — visible connection state (live / reconnecting / stale), automatic reconnection with exponential backoff and jitter, 10-second staleness detection, and degraded states that visibly grey the data: in a money UI, stale prices must never look fresh. The portfolio dims with it — values derived from stale prices must not look fresh either — and the assistant pauses.
- **Responsive** — desktop-first; on phones the grid pans horizontally with a pinned symbol column, the detail panel stacks, the top bar wraps into rows, and the chart is fully touch-operable.

## Diagrams and designs

- **[System design (FigJam)](https://www.figma.com/board/JJxdx1KRWGB0BXQT5jkOfJ/Pulse-%E2%80%94-System-Overview---Data-Flow)**: the architecture overview (engine, React and canvas, Pulse Assistant), the SocketManager state machine, the rAF batching pipeline, the pair-detail and assistant-question sequence diagrams, the component tree, quality gates and deployment. Boxes added or changed in v2 are blue.
- **[UI design (canvas)](https://claude.ai/artifact/Cq1XL5DenVQrsxwx333Yoe)**: every v2 screen as built, including the assistant answering, changing the dashboard, asking before reading holdings, and paused on a stale feed; plus portfolio, settings, full chart, what's new and the phone layout. Prices and answers on it are sample data.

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

### Pulse Assistant

```
browser                                                   server             Claude
assistantStore ── agent loop ──── POST /api/assistant ──── messages.stream ───►
     ▲                │        ◄── NDJSON: text deltas … done{content, usage}
     │ ≤1 commit      ▼
FrameBatcher     tool executor ──► MarketStore · PairFeed registry · portfolio
(streamed text)       │
                      └──────────► viewStore (open pair, chart mode, overlays,
                                   grid filters, highlights) ◄── UI controls
```

- **The agent loop runs in the browser** ([`agent.ts`](src/lib/assistant/agent.ts)) because the data does: the tools read the same Maps, ring buffers and pair feeds the UI renders from. The server route is a stateless proxy for a single model turn, so the market data never leaves the page and the server holds no session.
- **One server route, by design** ([`route.ts`](src/app/api/assistant/route.ts)). It exists only so the API key stays on the server. The server fixes the model (`claude-opus-5-5`, low effort), system prompt, tool list and `max_tokens`; the client can send only the conversation, which is shape-checked (alternating roles, only the block types this feature produces, size caps). Per-IP limits: questions per day (`ASSISTANT_DAILY_QUESTIONS`, default 20) and requests per 10 minutes; a question whose call fails isn't counted. The limits live in memory, so on serverless they're best-effort — the account spend limit is the hard ceiling.
- **Actions go through the same door as clicks.** View state (open pair, full-chart mode, overlays, grid filters, sort, search, highlights) lives in [`view-store.ts`](src/lib/view-store.ts): one typed command union and a pure reducer. The UI and the assistant's action tools both dispatch those commands, and undo is just one more command — `restore` — applied to a snapshot taken before an answer's first change.
- **Streamed text is batched like market data.** Tokens arrive in a `FrameBatcher`, so the panel commits at most once per frame however fast Claude streams.
- **Guard rails**: every tool input is re-checked in the browser before it runs ([`tool-input.ts`](src/lib/assistant/tool-input.ts)); tools refuse with `feed_not_live` unless the socket is connected; reading holdings needs a per-chat consent card; an answer can take at most 8 model steps; a tool call cut off by `max_tokens` is never run; and the conversation only ever grows by whole, valid turns, so a failed question never leaves a tool call without its result.

## Engineering notes worth reading

- [`raf-batcher.ts`](src/lib/engine/raf-batcher.ts) — the heart: injectable scheduler (unit-testable without a browser), hidden-tab fallback.
- [`socket-manager.ts`](src/lib/engine/socket-manager.ts) — reconnect with equal jitter, dead-pipe detection (the market never goes silent, so 10s of silence means the connection is lying), and control-message coalescing: Binance allows 5 inbound messages/sec, so subscribe/unsubscribe requests collect for 50ms and net out — opening and instantly closing a pair sends zero messages.
- [`pair-feed.ts`](src/lib/engine/pair-feed.ts) — snapshot + stream: one REST call seeds the chart while live candles stream in; the merge is idempotent because candles key on `openTime`.
- [`pair-feed-registry.ts`](src/lib/engine/pair-feed-registry.ts) — one ref-counted feed per symbol, shared by the pair panel and the assistant's tools, so reading BTC while BTC is open never opens the same streams twice.
- [`chart-view.ts`](src/lib/chart-view.ts) — all zoom/pan/axis math as pure functions with exhaustive unit tests; the canvas component is just painting and pointer plumbing.
- [`use-virtual-rows.ts`](src/lib/use-virtual-rows.ts) — hand-rolled fixed-height virtualisation in ~30 lines, shared by grid and tape.
- [`portfolio.ts`](src/lib/portfolio.ts) — pure valuation: holdings × live snapshot → positions, weights, 24h change, P&L. Assets without a live USDT market are carried as "unpriced" rather than silently valued at zero — a missing price must never read as a zero balance.
- [`market-tools.ts`](src/lib/assistant/market-tools.ts) and [`indicators.ts`](src/lib/indicators.ts) — every number the assistant quotes comes from pure, unit-tested functions; the chart's indicator lines use the same maths, so the value quoted matches the line drawn.
- [`theme.ts`](src/styles/theme.ts) + [`canvas-palette.ts`](src/lib/canvas-palette.ts) — themes as CSS custom properties keyed on two attributes on `<html>`, so switching theme re-renders nothing; canvas can't read `var()`, so it reads the resolved values once per theme change. An inline script applies the saved theme before first paint.
- The mobile grid's pinned symbol column is flexbox, not CSS grid, because a sticky **grid item** is confined to its own track while a sticky **flex item** can stick across the row — a spec corner that produced a memorable bug.

## Data source

Binance public market data only — no API key, no auth, no proxy for market data; the browser connects directly. The assistant reads this same in-browser state and never fetches market data of its own.

| Stream | Purpose | Rate |
| --- | --- | --- |
| `!miniTicker@arr` | every symbol that ticked | 1 push/sec, up to ~2,000 symbols each |
| `<symbol>@trade` | executed trades for the open pair | continuous |
| `<symbol>@depth20@100ms` | top 20 order book levels | 10/sec (= 400 level-updates/sec) |
| `<symbol>@kline_1m` | live candlestick | ~1–2/sec |
| `GET /api/v3/klines` | the one REST call: ~16h chart seed when a pair's feed starts (opening it, or the assistant reading it) | once per feed start |

Terminology the HUD is careful about: an *update* is one market data point unpacked from a frame (one miniTicker frame can carry 2,000 of them). The HUD reports updates/sec, never frames/sec.

## Testing

- **Unit (vitest)** — 124 tests: ring buffer (wrap-around, `replaceLast`), batcher (coalescing, empty frames, the hidden-tab timer fallback under fake clocks), all chart view-window math, portfolio valuation (weights, cash, 24h attribution, P&L, unpriced assets), the view-store reducer, settings sanitising, grid row selection, and the assistant: the agent loop against a scripted transport (parallel tool calls, refusals, `max_tokens`, the step cap), every tool's calculations, input checks, the rate limiter, the server's conversation check, streaming through the batcher, consent, undo, and save/restore across reloads. `npm test`.
- **End-to-end (Playwright)** — a *live-data* smoke test: builds the production bundle, serves it, connects to real Binance, and asserts the connection goes live, the grid fills past 50 symbols, the HUD reports updates/sec > 0, and a pair detail streams book + tape. Deliberate: if Binance is unreachable, users are down too — that's information, not flakiness. Run locally before a release with `npm run test:e2e`; it isn't in CI because Binance's WebSocket doesn't connect from GitHub-hosted runners.
- **CI** — GitHub Actions runs lint + unit tests on every push and pull request. Deployment is Vercel's git integration.

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests
npm run test:e2e   # production build + live smoke (needs network)
```

Pulse Assistant needs an Anthropic API key on the server. Put it in `.env.local` (ignored by git); without it everything else works and the assistant says it isn't configured.

| Variable | Where | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | server only | Pulse Assistant's calls to Claude |
| `ASSISTANT_DAILY_QUESTIONS` | server, optional | questions per IP per day (default 20) |
| `NEXT_PUBLIC_PULSE_V1_URL` | build time, optional | shows "Open Pulse v1" in What's new |

Dev console trick: `__pulseSocket.dropConnectionForTesting()` force-drops the socket so you can watch the reconnect path — status flips to reconnecting, prices grey out, the assistant pauses, then it recovers with a full resubscribe.

## Structure

```
src/
  app/                 pages: dashboard, /connectivity (SocketManager diagnostics), icon + OG card
  app/api/assistant/   the one server route: Claude proxy for Pulse Assistant
  lib/engine/          the core: socket manager, parsers, batcher, stores, ring buffer, pair feeds
  lib/assistant/       agent loop, tools, conversation store, wire protocol, limits (plain TS, unit-tested)
  lib/                 view & settings stores, chart math, indicators, virtualisation, formatting
  components/          grid, rows, chart, book, tape, HUD, panels, assistant (React + canvas)
  styles/              theme tokens (CSS custom properties), global style
e2e/                   Playwright live smoke tests
```

## Versions

- **v2** (this branch, `main`) — Pulse Assistant, Settings and the light theme on top of the unchanged engine.
- **v1** — the original dashboard, tagged [`v1`](https://github.com/usmankadai/Pulse/tree/v1) and deployed from the `v1` branch at [v1.pulse.usmankadai.dev](https://v1.pulse.usmankadai.dev). Its only change since the tag is a strip linking back here.

## Deliberately not here

No auth, accounts or database. No backend API routes for data — the one route there is proxies the assistant to Claude and serves no market data. No trading of any kind: the assistant can change what the dashboard shows, never place, cancel or change an order. No historical data beyond the single chart-seed call — no pagination, no backfill infrastructure. The scope discipline is part of the design: this is a real-time streaming UI, and everything in the repo serves that.

The portfolio keeps to the same line: holdings live in localStorage because owning user state is a backend concern this project deliberately doesn't have. In an institutional setting positions would stream from the trading backend — the holdings store is a stand-in for exactly that feed, and swapping localStorage for a positions stream wouldn't change the valuation layer, the donut, or the P&L by a line.
