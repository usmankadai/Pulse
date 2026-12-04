/**
 * The single WebSocket manager. Owns the one connection to Binance's
 * combined-stream endpoint, ref-counts stream subscriptions, fans out parsed
 * typed messages to listeners, and handles reconnection (exponential backoff
 * with jitter) plus staleness detection. Plain TS, no React: components
 * integrate through the subscribe methods, never by opening sockets.
 *
 * Why the combined endpoint (`/stream`) instead of raw (`/ws`): every message
 * arrives wrapped as `{ stream, data }`, so routing is a Map lookup on the
 * stream name. Depth payloads carry no symbol field, so on the raw endpoint
 * they are unattributable when subscribed to more than one symbol.
 */
import {
  type CombinedStreamMessage,
  type DepthUpdate,
  type KlineUpdate,
  type MiniTickerUpdate,
  type RawDepth,
  type RawKline,
  type RawMiniTicker,
  type RawTrade,
  type TradeUpdate,
  parseDepth,
  parseKline,
  parseMiniTicker,
  parseTrade,
  streamNames,
} from "./binance-streams";
import { engineCounters } from "./metrics";
import { RingBuffer } from "./ring-buffer";

export type ConnectionState =
  | "idle" // never connected (nothing subscribed yet)
  | "connecting" // first connection attempt in flight
  | "connected"
  | "stale" // socket open but silent past the staleness deadline
  | "reconnecting"; // dropped; backoff timer or retry attempt in flight

/** One connection-state change, for the diagnostics page's recent-events list. */
export interface StateTransition {
  readonly state: ConnectionState;
  /** Wall-clock ms (Date.now()). */
  readonly at: number;
}

/**
 * A read-only snapshot of the manager for /connectivity. Times are wall-clock
 * ms (Date.now()) or null when the event hasn't happened yet.
 */
export interface SocketDiagnostics {
  readonly url: string;
  readonly state: ConnectionState;
  readonly staleAfterMs: number;
  /** Failed attempts since the last successful open; 0 while connected. */
  readonly reconnectAttempts: number;
  readonly connectedAt: number | null;
  readonly lastMessageAt: number | null;
  /** When the next reconnect attempt fires, while one is scheduled. */
  readonly nextRetryAt: number | null;
  /** Streams with at least one listener. */
  readonly streams: readonly string[];
  /** Oldest → newest. */
  readonly transitions: readonly StateTransition[];
}

/** How many state changes the diagnostics page can show. */
const TRANSITION_HISTORY = 20;

interface SocketManagerOptions {
  url?: string;
  /** No message for this long => publish "stale" and force a reconnect. */
  staleAfterMs?: number;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
}

const DEFAULTS: Required<SocketManagerOptions> = {
  url: "wss://stream.binance.com:9443/stream",
  // !miniTicker@arr pushes every 1000ms whenever any symbol ticks, so even a
  // quiet market produces ~1 frame/sec; 10s of silence means a dead pipe.
  staleAfterMs: 10_000,
  baseReconnectDelayMs: 500,
  maxReconnectDelayMs: 30_000,
};

type RawListener = (data: unknown) => void;

export class SocketManager {
  private readonly opts: Required<SocketManagerOptions>;
  private ws: WebSocket | null = null;
  private readonly listeners = new Map<string, Set<RawListener>>();
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();
  private state: ConnectionState = "idle";
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private nextRequestId = 1;
  private destroyed = false;
  private readonly pendingSub = new Set<string>();
  private readonly pendingUnsub = new Set<string>();
  private controlTimer: ReturnType<typeof setTimeout> | null = null;
  // Diagnostics only: plain fields written on events, read by getDiagnostics().
  private connectedAt: number | null = null;
  private lastMessageAt: number | null = null;
  private nextRetryAt: number | null = null;
  private readonly transitions = new RingBuffer<StateTransition>(TRANSITION_HISTORY);

  constructor(options: SocketManagerOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
  }

  // -------------------------------------------------------------------------
  // Connection state
  // -------------------------------------------------------------------------

  getState(): ConnectionState {
    return this.state;
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private setState(state: ConnectionState): void {
    if (state === this.state) return;
    this.state = state;
    this.transitions.push({ state, at: Date.now() });
    for (const listener of this.stateListeners) listener(state);
  }

  /**
   * Everything /connectivity shows, as one snapshot. Allocates (the stream
   * list and transition copy), so it is for a once-a-second poll, not the
   * hot path.
   */
  getDiagnostics(): SocketDiagnostics {
    return {
      url: this.opts.url,
      state: this.state,
      staleAfterMs: this.opts.staleAfterMs,
      reconnectAttempts: this.reconnectAttempts,
      connectedAt: this.connectedAt,
      lastMessageAt: this.lastMessageAt,
      nextRetryAt: this.nextRetryAt,
      streams: [...this.listeners.keys()],
      transitions: this.transitions.toArray(),
    };
  }

  // -------------------------------------------------------------------------
  // Typed subscriptions (the only API components use)
  // -------------------------------------------------------------------------

  subscribeMiniTickers(listener: (updates: MiniTickerUpdate[]) => void): () => void {
    return this.subscribeRaw(streamNames.allMiniTickers, (data) => {
      // Cast justified: combined-stream routing guarantees this listener only
      // ever receives !miniTicker@arr payloads, documented as this shape.
      const raw = data as RawMiniTicker[];
      listener(raw.map(parseMiniTicker));
    });
  }

  subscribeTrades(symbol: string, listener: (trade: TradeUpdate) => void): () => void {
    return this.subscribeRaw(streamNames.trade(symbol), (data) => {
      // Cast justified: stream-name routing; see subscribeMiniTickers.
      listener(parseTrade(data as RawTrade));
    });
  }

  subscribeDepth(symbol: string, listener: (depth: DepthUpdate) => void): () => void {
    return this.subscribeRaw(streamNames.depth20(symbol), (data) => {
      // Cast justified: stream-name routing; see subscribeMiniTickers.
      listener(parseDepth(data as RawDepth));
    });
  }

  subscribeKlines(symbol: string, listener: (kline: KlineUpdate) => void): () => void {
    return this.subscribeRaw(streamNames.kline1m(symbol), (data) => {
      // Cast justified: stream-name routing; see subscribeMiniTickers.
      listener(parseKline(data as RawKline));
    });
  }

  /**
   * Ref-counted: SUBSCRIBE is sent when a stream gains its first listener,
   * UNSUBSCRIBE when it loses its last. Returns the unsubscribe function.
   */
  private subscribeRaw(stream: string, listener: RawListener): () => void {
    let set = this.listeners.get(stream);
    if (!set) {
      set = new Set();
      this.listeners.set(stream, set);
      this.queueControl(stream, "sub");
    }
    set.add(listener);
    this.ensureConnected();

    return () => {
      const current = this.listeners.get(stream);
      if (!current || !current.delete(listener)) return;
      if (current.size === 0) {
        this.listeners.delete(stream);
        this.queueControl(stream, "unsub");
      }
    };
  }

  // -------------------------------------------------------------------------
  // Control-message coalescing
  //
  // Binance allows 5 inbound messages/sec per connection. Opening a pair
  // detail view (un)subscribes three streams at once, and React StrictMode
  // doubles that in dev — sent individually those bursts would breach the
  // limit. Instead, requests collect for one tick and net out (a sub
  // cancelling a pending unsub sends nothing), then go as at most one
  // SUBSCRIBE plus one UNSUBSCRIBE.
  // -------------------------------------------------------------------------

  private queueControl(stream: string, action: "sub" | "unsub"): void {
    if (action === "sub") {
      if (!this.pendingUnsub.delete(stream)) this.pendingSub.add(stream);
    } else {
      if (!this.pendingSub.delete(stream)) this.pendingUnsub.add(stream);
    }
    if (this.controlTimer !== null) return;
    this.controlTimer = setTimeout(() => {
      this.controlTimer = null;
      this.flushControl();
    }, 50);
  }

  private flushControl(): void {
    const subs = [...this.pendingSub];
    const unsubs = [...this.pendingUnsub];
    this.pendingSub.clear();
    this.pendingUnsub.clear();
    if (subs.length > 0) this.send("SUBSCRIBE", subs);
    if (unsubs.length > 0) this.send("UNSUBSCRIBE", unsubs);
  }

  // -------------------------------------------------------------------------
  // Connection lifecycle
  // -------------------------------------------------------------------------

  private ensureConnected(): void {
    if (this.destroyed || this.ws !== null || this.reconnectTimer !== null) return;
    this.connect();
  }

  private connect(): void {
    if (this.destroyed) return;
    this.setState(this.reconnectAttempts === 0 ? "connecting" : "reconnecting");

    const ws = new WebSocket(this.opts.url);
    this.ws = ws;

    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.reconnectAttempts = 0;
      this.connectedAt = Date.now();
      this.setState("connected");
      // The listener map is the source of truth on (re)connect: resubscribe
      // everything in one message and drop any queued control ops, which are
      // stale on a fresh connection.
      this.pendingSub.clear();
      this.pendingUnsub.clear();
      const streams = [...this.listeners.keys()];
      if (streams.length > 0) this.send("SUBSCRIBE", streams);
      this.armStaleTimer();
    };

    ws.onmessage = (event: MessageEvent<string>) => {
      if (ws !== this.ws) return;
      this.armStaleTimer();
      this.lastMessageAt = Date.now();
      engineCounters.framesReceived++;
      this.route(JSON.parse(event.data));
    };

    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.handleDisconnect();
    };

    // Errors are terminal for a browser WebSocket; onclose always follows and
    // owns the reconnect, so nothing to do here.
    ws.onerror = () => {};
  }

  private route(message: unknown): void {
    if (typeof message !== "object" || message === null) return;

    if ("stream" in message && "data" in message) {
      // Cast justified: presence of both keys identifies the combined-stream
      // envelope; `data` stays `unknown` until a typed listener parses it.
      const { stream, data } = message as CombinedStreamMessage;
      this.countUpdates(stream, data);
      const set = this.listeners.get(stream);
      if (!set) return; // late message for a stream we just unsubscribed
      for (const listener of set) listener(data);
      return;
    }

    // Everything else is a control response: SUBSCRIBE/UNSUBSCRIBE acks
    // ({ result: null, id }) are expected; errors are not.
    if ("error" in message) {
      console.error("[SocketManager] control error from Binance:", message);
    }
  }

  /**
   * Counted once per message at the routing layer (not per listener, which
   * would double-count). "Updates" = individual market data points; see
   * metrics.ts for the definition the HUD reports.
   */
  private countUpdates(stream: string, data: unknown): void {
    if (Array.isArray(data)) {
      engineCounters.updatesReceived += data.length; // !miniTicker@arr
      return;
    }
    if (stream.includes("@depth")) {
      // Cast justified: stream-name routing; depth payloads are documented
      // as { bids, asks } arrays of levels.
      const depth = data as RawDepth;
      engineCounters.updatesReceived += depth.bids.length + depth.asks.length;
      return;
    }
    engineCounters.updatesReceived += 1; // trade, kline
  }

  private handleDisconnect(): void {
    this.clearStaleTimer();
    this.ws = null;
    this.connectedAt = null;
    if (this.destroyed) return;

    this.setState("reconnecting");
    const attempt = this.reconnectAttempts++;
    const cap = Math.min(this.opts.maxReconnectDelayMs, this.opts.baseReconnectDelayMs * 2 ** attempt);
    // Equal jitter: half deterministic, half random, so simultaneous clients
    // don't stampede Binance in lockstep after an outage.
    const delay = cap / 2 + Math.random() * (cap / 2);
    this.nextRetryAt = Date.now() + delay;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.nextRetryAt = null;
      this.connect();
    }, delay);
  }

  // -------------------------------------------------------------------------
  // Staleness
  // -------------------------------------------------------------------------

  private armStaleTimer(): void {
    this.clearStaleTimer();
    this.staleTimer = setTimeout(() => {
      // Silent open socket = dead pipe (see DEFAULTS.staleAfterMs). Publish
      // stale so the UI stops presenting old prices as fresh, then force a
      // reconnect rather than waiting for TCP to notice.
      this.setState("stale");
      this.ws?.close();
    }, this.opts.staleAfterMs);
  }

  private clearStaleTimer(): void {
    if (this.staleTimer !== null) {
      clearTimeout(this.staleTimer);
      this.staleTimer = null;
    }
  }

  // -------------------------------------------------------------------------
  // Control messages / teardown
  // -------------------------------------------------------------------------

  private send(method: "SUBSCRIBE" | "UNSUBSCRIBE", params: string[]): void {
    // Not queued when closed: onopen re-sends the full listener map, which
    // makes queuing redundant.
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ method, params, id: this.nextRequestId++ }));
  }

  /**
   * Fault injection for demos and tests: force-close the socket so the
   * reconnect path (state changes, backoff, resubscribe) runs for real.
   * Exposed on globalThis in dev builds; never called by product code.
   */
  dropConnectionForTesting(): void {
    this.ws?.close();
  }

  /** Intentional shutdown (tests, HMR disposal). Not part of the UI flow. */
  destroy(): void {
    this.destroyed = true;
    this.clearStaleTimer();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.nextRetryAt = null;
    }
    if (this.controlTimer !== null) {
      clearTimeout(this.controlTimer);
      this.controlTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.listeners.clear();
    this.setState("idle");
  }
}

// ---------------------------------------------------------------------------
// App-wide singleton (browser only; components reach it inside effects)
// ---------------------------------------------------------------------------

let instance: SocketManager | null = null;

export function getSocketManager(): SocketManager {
  if (instance === null) {
    instance = new SocketManager();
    if (process.env.NODE_ENV !== "production") {
      // Dev console handle for fault injection:
      // __pulseSocket.dropConnectionForTesting()
      (globalThis as { __pulseSocket?: SocketManager }).__pulseSocket = instance;
    }
  }
  return instance;
}
