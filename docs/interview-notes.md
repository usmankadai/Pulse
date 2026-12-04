# Pulse: interview notes

The questions a senior front-end engineer is likely to ask about Pulse, with answers that point at the code. v1 is the live dashboard; v2 adds Pulse Assistant, Settings, the light theme and the diagnostics page.

---

## 1. The core engine (v1)

**How does market data get from Binance to the screen?**
One `SocketManager` ([socket-manager.ts](../src/lib/engine/socket-manager.ts)) owns the only connection to the combined-stream endpoint. It ref-counts stream subscriptions and routes each `{ stream, data }` envelope with a Map lookup. Typed listeners push updates into a `FrameBatcher` ([raf-batcher.ts](../src/lib/engine/raf-batcher.ts)). The batcher flushes at most once per `requestAnimationFrame`, and each store notifies React through `useSyncExternalStore`. Nothing calls `setState` per message.

**Why the combined endpoint rather than `/ws`?**
Depth payloads carry no symbol. On the raw endpoint, two depth subscriptions can't be told apart. The combined envelope names the stream, so routing is exact.

**Why does the HUD say "updates/sec" and not "messages/sec"?**
Frames are only ~15–30/sec. One `!miniTicker@arr` frame unpacks into hundreds of symbol updates. `countUpdates` in the socket manager counts once per routed message (not per listener) by the definition in [metrics.ts](../src/lib/engine/metrics.ts). The gap between updates/sec and renders/sec is the batching layer, made visible.

**What stops memory growing over a long session?**
Trade tape and sparkline history live in preallocated `RingBuffer`s ([ring-buffer.ts](../src/lib/engine/ring-buffer.ts)): 120 points per symbol for sparklines and the last 200 trades for the tape, which renders rows straight out of the buffer by index. `toArray()` allocates, so it's only called from flush or render code, never per message.

**What happens when the connection dies?**
- Reconnects use exponential backoff with equal jitter (half fixed, half random, capped at 30s), so clients don't stampede Binance after an outage.
- A silent open socket for 10s is published as `stale` and force-closed. TCP can take minutes to notice a dead pipe.
- On reopen, the listener map is the source of truth: everything is resubscribed in one message.
- The dashboard dims data while degraded. Stale prices that look fresh are the cardinal sin in a money UI.

**Why canvas for the chart and sparklines?**
They redraw more than 10 times a second. DOM nodes per candle or per sparkline point would mean thousands of style recalculations a second. React renders the structure; canvas draws the pixels.

---

## 2. Pulse Assistant (v2)

**Why is there a server route at all, if the app has "no backend"?**
The API key can't ship to the browser. [`POST /api/assistant`](../src/app/api/assistant/route.ts) is a deliberate, single exception that serves no market data. The server fixes the model, system prompt, tools and `max_tokens`; the browser sends only the conversation. So a visitor can't turn the endpoint into a general-purpose Claude proxy.

**Where does the agent loop run, and why there?**
In the browser ([agent.ts](../src/lib/assistant/agent.ts)). The tools read the live stores (market, order book, trades, candles, dashboard state), and those only exist in the visitor's tab. Running tools on the server would mean shipping that state up every step, or having the server fetch its own market data, which the project rules forbid. The server handles one model turn per request; the browser runs tools and calls again, up to `MAX_STEPS = 8`.

**What stops someone abusing the endpoint?**
- [conversation-check.ts](../src/lib/assistant/conversation-check.ts) validates the only client input:
  - roles must alternate and end on the user
  - at most 60 messages and 200k characters, and 2,000 characters per question
  - only the block types this feature produces, so no images or documents to run up cost
- Two per-IP fixed-window limiters ([rate-limit.ts](../src/lib/assistant/rate-limit.ts)):
  - 20 questions a day, counted only on a new question, not on tool-result follow-ups
  - 120 requests per 10 minutes, which caps a runaway loop
- A question whose upstream call fails is refunded.
- **Honest limit:** the counters are in-memory, so each Vercel instance keeps its own. It's a best-effort guard; the real ceiling is the spend limit on the Anthropic account.

**How does the conversation stay valid if something fails mid-turn?**
The loop only ever appends whole turns. If a tool or the network fails halfway, the caller keeps the conversation it had. The next request can never carry a `tool_use` without its `tool_result`, which the API would reject.

**How do action tools change the UI without the model touching React?**
Every UI change goes through [view-store.ts](../src/lib/view-store.ts): a typed `ViewCommand` union and a pure `reduceView`. The grid's buttons and the assistant's `open_pair`, `set_grid_view`, `highlight_rows` and the rest dispatch the same commands through the same door. Undo is cheap for the same reason: before the first action in an answer, the store snapshots view state, and Undo dispatches a `restore` command. The model is then told on the next question that its changes were reverted, so it doesn't assume they're still on screen.

**How do you stop it answering from stale prices?**
[tool-executor.ts](../src/lib/assistant/tool-executor.ts) refuses every tool with `feed_not_live` unless the socket is connected. The composer is also disabled with a note linking to `/connectivity`.

**What about the user's portfolio? It's private.**
Holdings stay in `localStorage`. `get_portfolio` asks for consent in the chat the first time in a conversation. Only if the user allows it are quantities and costs read and sent to Claude. Setting holdings access to "never" in Settings refuses the tool outright.

**Streaming text at 60fps: doesn't that fight your own rule?**
Text deltas go through the same `FrameBatcher` as market data, so a fast stream still commits at most once per frame.

**Why did tool ranges move out of the JSON schema?**
Strict tool schemas rejected integer `minimum`/`maximum` with a 400 in production. Ranges are now stated in the tool descriptions and enforced in [tool-input.ts](../src/lib/assistant/tool-input.ts), which returns a clear error to the model instead of crashing the turn.

**Cost and latency choices?**
- Prompt caching covers the stable prefix (tools, system prompt, earlier turns), so each tool step re-reads it at a fraction of the price. The system prompt has no timestamps for that reason; tool results carry their own `as_of`.
- Effort is set to low, because the tools do the arithmetic and answers are short.
- The panel shows first-token time, tokens in and out, the cache-hit percentage and the tool call count for every answer.

**Why does the assistant reuse the chart's streams?**
[pair-feed-registry.ts](../src/lib/engine/pair-feed-registry.ts) ref-counts one `PairFeed` per symbol. If BTC's panel is open and the assistant reads BTC, both share one set of streams. The streams stop when the last holder lets go.

**What survives a reload?**
The conversation is kept in `sessionStorage` ([chat-session.ts](../src/lib/assistant/chat-session.ts)), so it lasts for the tab and ends when the tab closes. It's validated on the way back in. Undo offers come back expired and waiting consent cards come back declined, because the dashboard has moved on.

---

## 3. Connection diagnostics (`/connectivity`)

**Doesn't a diagnostics page need its own socket?**
No. That's why it was rebuilt. The Phase 1 version opened its own WebSocket, which broke rule 1. A second connection could also report "fine" while the dashboard's is stale. Now it reads `SocketManager.getDiagnostics()`, a read-only snapshot:
- state, endpoint, connected since, last data, failed attempts and next retry
- subscribed streams and the last 20 state changes, kept in a `RingBuffer`

It shows exactly what the dashboard sees.

**Does it cost the hot path anything?**
One `Date.now()` per frame (~1–30/sec). The page samples once a second, so React state changes once a second. The verdict logic ([connectivity.ts](../src/lib/connectivity.ts)) is plain functions with unit tests.

**How do users find it?**
The top-bar status, the degraded banner and the assistant's paused note all link to it when the feed is reconnecting or stale.

---

## 4. Theme and settings

**How does the light theme reach canvas, which can't read CSS?**
Colors are CSS variables switched by `data-theme` and `data-direction` on `<html>`. A `beforeInteractive` boot script applies them before React hydrates, so there's no flash. Canvas code reads the resolved variables through [canvas-palette.ts](../src/lib/canvas-palette.ts). Chart series colors have a separate light set (`seriesFor`), checked for at least 3.6:1 contrast on the light background.

**Why `green-red`, `blue-orange` and `red-green` direction settings?**
- Red/green is the hardest pair for the most common colour blindness, so blue/orange is offered.
- Some markets read red as up, which `red-green` covers.
- The success/error colors (`ok`/`danger`) stay independent of direction, so an error never turns green.

---

## 5. Process and trade-offs

**Why only lint and unit tests in CI?**
Binance's WebSocket doesn't connect from GitHub's runners, so the Playwright smoke test can never reach "live" there. It runs locally instead. Faking the feed in CI would test the fake, not the app.

**Why no Redux or Zustand?**
The socket manager, the rAF batcher and the `useSyncExternalStore` stores are the state layer. Market data never touches React state per message, and UI state is one small reducer. A library would add a second way to do the same thing.

**What would you do next with more time?**
- Move the rate limits to a shared store (for example Vercel KV), so they hold across instances.
- Run the e2e test in CI against a recorded stream replay.
- Unit-test the SocketManager's reconnect, staleness and resubscribe paths with a fake WebSocket. Today they're exercised in the browser (`__pulseSocket.dropConnectionForTesting()` in dev) but not in Vitest.
