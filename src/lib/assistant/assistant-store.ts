/**
 * Pulse Assistant's conversation: the API history (kept private, sent as-is)
 * and the list of items the panel renders. Streamed text goes through a
 * FrameBatcher like every other high-rate source, so the panel commits at
 * most once per frame however fast tokens arrive; structural changes (a new
 * question, a tool call, the consent card) notify straight away.
 *
 * The conversation is saved to the tab's sessionStorage whenever it is idle,
 * so a reload restores it (see chat-session.ts); New chat and closing the tab
 * end it.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { FrameBatcher } from "../engine/raf-batcher";
import { runAgent, type ToolRun } from "./agent";
import { CHAT_STORAGE_KEY, highestItemNumber, readSavedChat, type SavedChat } from "./chat-session";
import type { StreamEvent, TurnUsage } from "./protocol";

export interface ToolCallView {
  readonly id: string;
  readonly label: string;
  readonly status: "running" | "done" | "error";
  readonly ms: number | null;
  /** Changed the dashboard (an action tool) rather than read data. */
  readonly action: boolean;
}

export type ChatItem =
  | { readonly kind: "question"; readonly id: string; readonly text: string }
  | { readonly kind: "answer"; readonly id: string; readonly text: string }
  | { readonly kind: "tools"; readonly id: string; readonly calls: readonly ToolCallView[] }
  | { readonly kind: "consent"; readonly id: string; readonly status: "pending" | "allowed" | "declined" }
  | { readonly kind: "notice"; readonly id: string; readonly tone: "error" | "info"; readonly text: string }
  /** Offered after an answer that changed the dashboard. Only the latest one stays available. */
  | { readonly kind: "undo"; readonly id: string; readonly status: "available" | "done" | "expired" }
  | {
      readonly kind: "stats";
      readonly id: string;
      readonly firstTokenMs: number | null;
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly cacheReadTokens: number;
      readonly toolCalls: number;
    };

export interface AssistantState {
  readonly items: readonly ChatItem[];
  readonly working: boolean;
  /** Questions left today, from the server; null until the first reply. */
  readonly questionsLeft: number | null;
}

export interface ToolRunContext {
  requestHoldingsAccess: () => Promise<boolean>;
}

export interface AssistantDeps {
  requestTurn: (
    messages: Anthropic.Beta.BetaMessageParam[],
    signal: AbortSignal,
    onQuestionsLeft: (remaining: number) => void,
  ) => AsyncIterable<StreamEvent>;
  runTool: (name: string, input: unknown, context: ToolRunContext) => Promise<ToolRun>;
  /** Whether a tool changes the dashboard. */
  isAction: (name: string) => boolean;
  /** Snapshot the dashboard before an answer's first change; returns the function that puts it back. */
  captureUndo: () => () => void;
  schedule?: (flush: () => void) => void;
  /** Where the conversation is kept across reloads; null (server, tests) means memory only. */
  storage?: () => Storage | null;
}

/** "get_order_book(BTCUSDT)": the chip label for a tool call. */
export function toolLabel(name: string, input: unknown): string {
  const args =
    typeof input === "object" && input !== null
      ? Object.values(input).map((value) => String(value)).join(", ")
      : "";
  return `${name}(${args})`;
}

export class AssistantStore {
  private state: AssistantState = { items: [], working: false, questionsLeft: null };
  private history: Anthropic.Beta.BetaMessageParam[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly text: FrameBatcher<{ itemId: string; text: string }>;
  private nextId = 0;
  private abort: AbortController | null = null;
  /** Holdings consent for this chat: asked at most once, reset by newChat(). */
  private holdingsAllowed: boolean | null = null;
  private pendingConsent: { id: string; resolve: (allowed: boolean) => void } | null = null;
  private readonly undoers = new Map<string, () => void>();
  /**
   * Things that happened outside the conversation that the model should know,
   * sent with the next question. History is append-only, so this is the way
   * to tell it, e.g., that the user pressed Undo on its last changes.
   */
  private pendingNotes: string[] = [];
  private restored = false;

  constructor(private readonly deps: AssistantDeps) {
    this.text = new FrameBatcher(deps.schedule);
    this.text.subscribe((batch) => {
      const added = new Map<string, string>();
      for (const { itemId, text } of batch) added.set(itemId, (added.get(itemId) ?? "") + text);
      this.set({
        items: this.state.items.map((item) =>
          item.kind === "answer" && added.has(item.id) ? { ...item, text: item.text + added.get(item.id) } : item,
        ),
      });
    });
  }

  getSnapshot = (): AssistantState => this.state;

  /**
   * Bring back this tab's conversation after a reload. Idempotent; browser
   * only. Holdings consent isn't restored: after a reload it is asked again.
   */
  restore = (): void => {
    if (this.restored) return;
    const storage = this.deps.storage?.() ?? null;
    if (storage === null) return;
    this.restored = true;
    let saved: SavedChat | null = null;
    try {
      saved = readSavedChat(storage.getItem(CHAT_STORAGE_KEY));
    } catch {
      // Blocked storage: start fresh.
    }
    if (saved === null || saved.items.length === 0 || this.state.items.length > 0) return;
    this.history = saved.history;
    this.nextId = highestItemNumber(saved.items);
    this.set({ items: saved.items });
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  ask = async (question: string): Promise<void> => {
    const text = question.trim();
    if (text === "" || this.state.working) return;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ working: true });
    this.push({ kind: "question", id: this.id(), text });

    let answerId: string | null = null;
    let restore: (() => void) | null = null;
    const totals = { firstTokenMs: null as number | null, input: 0, output: 0, cacheRead: 0, tools: 0 };

    const notes = this.pendingNotes;
    this.pendingNotes = [];
    const sent = notes.length > 0 ? `${notes.map((n) => `[Pulse note: ${n}]`).join("\n")}\n\n${text}` : text;

    const outcome = await runAgent(
      this.history,
      sent,
      {
        requestTurn: (messages, signal) =>
          this.deps.requestTurn(messages, signal, (remaining) => this.set({ questionsLeft: remaining })),
        runTool: (name, input) =>
          this.deps.runTool(name, input, { requestHoldingsAccess: this.requestHoldingsAccess }),
        onText: (delta) => {
          const last = this.state.items.at(-1);
          if (answerId === null || last?.kind !== "answer" || last.id !== answerId) {
            answerId = this.id();
            this.push({ kind: "answer", id: answerId, text: "" });
          }
          this.text.push({ itemId: answerId, text: delta });
        },
        onToolStart: (id, name, input) => {
          totals.tools++;
          const action = this.deps.isAction(name);
          if (action && restore === null) restore = this.deps.captureUndo();
          const call: ToolCallView = { id, label: toolLabel(name, input), status: "running", ms: null, action };
          const last = this.state.items.at(-1);
          if (last?.kind === "tools") {
            this.replace(last.id, { ...last, calls: [...last.calls, call] });
          } else {
            this.push({ kind: "tools", id: this.id(), calls: [call] });
          }
        },
        onToolEnd: (id, result, ms) => {
          this.set({
            items: this.state.items.map((item) =>
              item.kind === "tools" && item.calls.some((c) => c.id === id)
                ? {
                    ...item,
                    calls: item.calls.map((c) =>
                      c.id === id ? { ...c, status: result.isError ? "error" : "done", ms } : c,
                    ),
                  }
                : item,
            ),
          });
        },
        onTurnDone: (usage: TurnUsage, firstTokenMs) => {
          totals.firstTokenMs ??= firstTokenMs;
          totals.input += usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
          totals.output += usage.output_tokens;
          totals.cacheRead += usage.cache_read_input_tokens;
        },
      },
      abort.signal,
    );

    if (this.abort !== abort) return; // superseded by newChat()
    this.abort = null;
    // Even a failed question may have changed the dashboard before it failed.
    if (restore !== null) this.offerUndo(restore);
    if (outcome.kind === "failed") {
      this.pendingNotes = [...notes, ...this.pendingNotes]; // the question never landed, so keep them
      this.push({ kind: "notice", id: this.id(), tone: "error", text: outcome.message });
    } else {
      this.history = outcome.messages;
      if (outcome.kind === "refused") {
        this.push({ kind: "notice", id: this.id(), tone: "info", text: "Pulse Assistant can't help with that one." });
      }
      this.push({
        kind: "stats",
        id: this.id(),
        firstTokenMs: totals.firstTokenMs,
        inputTokens: totals.input,
        outputTokens: totals.output,
        cacheReadTokens: totals.cacheRead,
        toolCalls: totals.tools,
      });
    }
    this.set({ working: false });
  };

  stop = (): void => {
    this.abort?.abort();
    this.settleConsent(false);
  };

  newChat = (): void => {
    this.abort?.abort();
    this.abort = null;
    this.settleConsent(false);
    this.history = [];
    this.holdingsAllowed = null;
    this.undoers.clear();
    this.pendingNotes = [];
    this.set({ items: [], working: false });
  };

  undo = (id: string): void => {
    const restore = this.undoers.get(id);
    const item = this.state.items.find((i) => i.id === id);
    if (!restore || item?.kind !== "undo" || item.status !== "available") return;
    restore();
    this.undoers.delete(id);
    this.pendingNotes.push("the user pressed Undo, so the dashboard changes from your last answer were reverted");
    this.replace(id, { ...item, status: "done" });
  };

  answerConsent = (allowed: boolean): void => {
    this.holdingsAllowed = allowed;
    this.settleConsent(allowed);
  };

  /** Offer undo for this answer's changes; older offers expire, since restoring them would also undo later changes. */
  private offerUndo(restore: () => void): void {
    this.undoers.clear();
    this.set({
      items: this.state.items.map((item) =>
        item.kind === "undo" && item.status === "available" ? { ...item, status: "expired" } : item,
      ),
    });
    const id = this.id();
    this.undoers.set(id, restore);
    this.push({ kind: "undo", id, status: "available" });
  }

  private requestHoldingsAccess = (): Promise<boolean> => {
    if (this.holdingsAllowed !== null) return Promise.resolve(this.holdingsAllowed);
    const id = this.id();
    this.push({ kind: "consent", id, status: "pending" });
    return new Promise((resolve) => {
      this.pendingConsent = { id, resolve };
    });
  };

  private settleConsent(allowed: boolean): void {
    const pending = this.pendingConsent;
    if (!pending) return;
    this.pendingConsent = null;
    const item = this.state.items.find((i) => i.id === pending.id);
    if (item?.kind === "consent") this.replace(item.id, { ...item, status: allowed ? "allowed" : "declined" });
    pending.resolve(allowed);
  }

  private id(): string {
    return `item-${++this.nextId}`;
  }

  private push(item: ChatItem): void {
    this.set({ items: [...this.state.items, item] });
  }

  private replace(id: string, next: ChatItem): void {
    this.set({ items: this.state.items.map((item) => (item.id === id ? next : item)) });
  }

  private set(patch: Partial<AssistantState>): void {
    this.state = { ...this.state, ...patch };
    // Saved only when idle: mid-answer state isn't worth restoring, and the
    // last text flush after an answer lands here with working already false.
    if (!this.state.working) this.save();
    for (const listener of this.listeners) listener();
  }

  private save(): void {
    const storage = this.deps.storage?.() ?? null;
    if (storage === null || !this.restored) return;
    try {
      if (this.state.items.length === 0) {
        storage.removeItem(CHAT_STORAGE_KEY);
      } else {
        const saved: SavedChat = { v: 1, history: this.history, items: [...this.state.items] };
        storage.setItem(CHAT_STORAGE_KEY, JSON.stringify(saved));
      }
    } catch {
      // Full or blocked storage: the chat still works for this page view.
    }
  }
}
