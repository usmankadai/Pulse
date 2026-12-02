# Pulse: Real-Time Crypto Market Dashboard

## What this is

A portfolio project proving I can build institutional-grade, high-frequency financial UIs. It will be scrutinised by senior front-end engineers at a crypto trading firm, and I will be interviewed on every architectural decision in this codebase. Code quality, naming, and architectural clarity matter as much as the working product.

## Stack (fixed, do not substitute)

- Next.js (App Router), React, TypeScript in strict mode
- styled-components for ALL styling (no Tailwind, no CSS modules, no inline style objects)
- Canvas API for anything that updates more than 10 times per second
- Playwright for testing
- Deploys to Vercel
- `@anthropic-ai/sdk` for Pulse Assistant, used only inside the one server route below

## Data source

Binance public WebSocket market streams, base endpoint wss://stream.binance.com:9443
No API key, no auth, no backend, browser connects directly. The assistant reads this same in-browser state; it never fetches market data of its own.

Streams used:

- `!miniTicker@arr` : all changed symbols, pushed every 1000ms, ~2,000+ symbols per push
- `<symbol>@trade` : individual trades for the selected pair
- `<symbol>@depth20@100ms` : top 20 order book levels every 100ms
- `<symbol>@kline_1m` : 1-minute candlesticks for the selected pair

## Architecture rules (NON-NEGOTIABLE, these are the point of the project)

1. ONE WebSocket manager module owns all connections. No component ever opens its own socket. Components subscribe to slices of state through a thin subscription API.
2. NEVER call setState per incoming message. All incoming updates are buffered and flushed to React state at most once per animation frame via requestAnimationFrame. The rAF batching layer is the heart of this codebase; keep it isolated, readable, and unit-testable.
3. Ring buffers (fixed-size, preallocated) for trade tape history and per-symbol sparkline history. No unbounded arrays anywhere in the hot path.
4. Canvas rendering for sparklines, the candlestick chart, and anything else updating >10x/sec. React DOM is only for structure, controls, and low-frequency UI.
5. Strict TypeScript types for every stream payload, hand-written from the Binance API docs. `any` is banned. `as` casts require a comment justifying them.
6. Prefer plain, boring, readable code over clever abstractions. Every module should be explainable in two sentences.

## Terminology rule

The metric this app displays and that I will quote is "market updates/sec" (individual symbol updates unpacked from frames), NOT "WebSocket messages/sec" (frames, which are only ~15-30/sec). The HUD label must read "updates/sec".

## Scope: what NOT to build (hard limits)

- No auth, no user accounts, no database, no backend API routes for data
- One deliberate exception: `POST /api/assistant` proxies Pulse Assistant's calls to Claude, because the API key must stay on the server. It serves no market data. The server fixes the model, system prompt, tool list and `max_tokens`; the client sends only the conversation. It is rate-limited per IP. The agent loop and every tool run in the browser against the existing stores.
- No trading or order placement of any kind
- No historical data beyond what the streams provide in-session, with one deliberate exception: a single public REST call (`GET /api/v3/klines`, max 1,000 candles per request) seeds a pair's 1m candles (~16h) when its feed starts, which happens when the pair-detail chart opens or when the assistant reads that pair (snapshot + stream, the standard charting pattern). No pagination, no other historical data, no backfill infrastructure.
- Desktop excellence first. A lightweight responsive pass keeps the app presentable and usable on phones (column-pruned grid, stacked detail panel, touch pan/pinch on the chart); no further mobile-specific work beyond that.
- No state management library (no Redux/Zustand); the WebSocket manager + subscriptions + rAF batching IS the state management solution, deliberately

## Working style I want from you

- Work in the phases defined in the build plan, one phase at a time. At the end of each phase, stop, summarise what you built and why, and wait for me to verify in the browser before continuing.
- After each phase, give me a short "interview defence" note: the 2-3 questions a senior engineer would ask about what you just built, with the answers grounded in this codebase.
- If a Binance stream is unreachable or behaves differently from the docs, stop and tell me rather than silently switching approach.
- Keep components small. Extract logic into plain TS modules that could be unit tested without React.
