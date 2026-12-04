import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { AssistantStore } from "./assistant-store";
import { CHAT_STORAGE_KEY, highestItemNumber, readSavedChat } from "./chat-session";
import type { StreamEvent } from "./protocol";

/** Minimal in-memory Storage standing in for sessionStorage. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

function storeWith(storage: Storage, turns: StreamEvent[][] = []) {
  let request = 0;
  const sent: Anthropic.Beta.BetaMessageParam[][] = [];
  const store = new AssistantStore({
    async *requestTurn(messages) {
      sent.push(structuredClone(messages));
      for (const event of turns[request++] ?? []) yield event;
    },
    runTool: async () => ({ content: "{}", isError: false }),
    isAction: (name) => name === "open_pair",
    captureUndo: () => () => {},
    schedule: (flush) => flush(),
    storage: () => storage,
  });
  return { store, sent };
}

const answer = (text: string): StreamEvent[] => [
  { type: "text", text },
  {
    type: "done",
    // Cast justified: the fixture carries only the fields the loop reads.
    content: [{ type: "text", text, citations: null }] as Anthropic.Beta.BetaContentBlock[],
    stopReason: "end_turn",
    usage,
    firstTokenMs: 10,
  },
];

describe("readSavedChat", () => {
  it("rejects anything that isn't a chat we wrote", () => {
    expect(readSavedChat(null)).toBeNull();
    expect(readSavedChat("{not json")).toBeNull();
    expect(readSavedChat(JSON.stringify({ v: 2, history: [], items: [] }))).toBeNull();
    expect(readSavedChat(JSON.stringify({ v: 1, history: [{ role: "system" }], items: [] }))).toBeNull();
    expect(readSavedChat(JSON.stringify({ v: 1, history: [], items: [{ kind: "script", id: "x" }] }))).toBeNull();
    expect(readSavedChat(JSON.stringify({ v: 1, history: [], items: [{ kind: "answer", id: "x", text: 5 }] }))).toBeNull();
  });

  it("expires undo offers and settles waiting consent cards", () => {
    const saved = readSavedChat(
      JSON.stringify({
        v: 1,
        history: [],
        items: [
          { kind: "undo", id: "item-1", status: "available" },
          { kind: "consent", id: "item-2", status: "pending" },
        ],
      }),
    );
    expect(saved?.items).toEqual([
      { kind: "undo", id: "item-1", status: "expired" },
      { kind: "consent", id: "item-2", status: "declined" },
    ]);
  });

  it("finds the highest item number", () => {
    expect(highestItemNumber([{ kind: "question", id: "item-3", text: "" }, { kind: "notice", id: "item-12", tone: "info", text: "" }])).toBe(12);
    expect(highestItemNumber([])).toBe(0);
  });
});

describe("AssistantStore session restore", () => {
  it("restores the conversation after a reload and continues it", async () => {
    const storage = memoryStorage();
    const first = storeWith(storage, [answer("BTC is up.")]);
    first.store.restore();
    await first.store.ask("How is BTC?");

    // A reload: a brand-new store over the same storage.
    const second = storeWith(storage, [answer("Still up.")]);
    second.store.restore();
    const kinds = second.store.getSnapshot().items.map((i) => i.kind);
    expect(kinds).toEqual(["question", "answer", "stats"]);
    expect(second.store.getSnapshot().items[1]).toMatchObject({ text: "BTC is up." });

    await second.store.ask("And now?");
    // The earlier turn went back to the API, so the model keeps its context.
    expect(second.sent[0].map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    // New item ids continue after the restored ones instead of colliding.
    const ids = second.store.getSnapshot().items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("New chat clears the saved conversation", async () => {
    const storage = memoryStorage();
    const { store } = storeWith(storage, [answer("hi")]);
    store.restore();
    await store.ask("hello");
    expect(storage.getItem(CHAT_STORAGE_KEY)).not.toBeNull();
    store.newChat();
    expect(storage.getItem(CHAT_STORAGE_KEY)).toBeNull();
  });

  it("doesn't overwrite a saved chat before restore() has run", () => {
    const storage = memoryStorage();
    storage.setItem(CHAT_STORAGE_KEY, JSON.stringify({ v: 1, history: [], items: [{ kind: "question", id: "item-1", text: "kept" }] }));
    const { store } = storeWith(storage);
    store.newChat(); // a state change before restore
    expect(readSavedChat(storage.getItem(CHAT_STORAGE_KEY))?.items).toHaveLength(1);
  });
});
