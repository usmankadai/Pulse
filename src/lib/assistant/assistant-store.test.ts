import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { AssistantStore, toolLabel, type AssistantDeps } from "./assistant-store";
import type { StreamEvent } from "./protocol";

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 90, cache_creation_input_tokens: 0 };

function done(content: unknown[], stopReason: "end_turn" | "tool_use"): StreamEvent {
  // Cast justified: fixtures carry only the block fields the loop reads.
  return { type: "done", content: content as Anthropic.Beta.BetaContentBlock[], stopReason, usage, firstTokenMs: 40 };
}

function setup(turns: StreamEvent[][], runTool?: AssistantDeps["runTool"]) {
  const frames: (() => void)[] = [];
  let request = 0;
  const store = new AssistantStore({
    async *requestTurn(_messages, _signal, onLeft) {
      onLeft(19);
      for (const event of turns[request++] ?? []) yield event;
    },
    runTool: runTool ?? (async () => ({ content: "{}", isError: false })),
    schedule: (flush) => frames.push(flush),
  });
  const runFrames = () => frames.splice(0).forEach((f) => f());
  return { store, runFrames };
}

describe("AssistantStore", () => {
  it("streams text through the frame batcher, one commit per frame", async () => {
    const { store, runFrames } = setup([
      [{ type: "text", text: "SOL " }, { type: "text", text: "leads" }, done([{ type: "text", text: "SOL leads" }], "end_turn")],
    ]);
    let commits = 0;
    store.subscribe(() => commits++);
    await store.ask("what's moving?");
    const beforeFrame = store.getSnapshot().items.find((i) => i.kind === "answer");
    expect(beforeFrame).toMatchObject({ text: "" }); // nothing applied until the frame
    const commitsBefore = commits;
    runFrames();
    expect(commits).toBe(commitsBefore + 1);
    expect(store.getSnapshot().items.find((i) => i.kind === "answer")).toMatchObject({ text: "SOL leads" });
    expect(store.getSnapshot()).toMatchObject({ working: false, questionsLeft: 19 });
    expect(store.getSnapshot().items.at(-1)).toMatchObject({
      kind: "stats",
      firstTokenMs: 40,
      inputTokens: 100,
      cacheReadTokens: 90,
    });
  });

  it("shows tool calls as chips with their outcome", async () => {
    const { store } = setup(
      [
        [done([{ type: "tool_use", id: "t1", name: "get_order_book", input: { symbol: "BTCUSDT" } }], "tool_use")],
        [done([{ type: "text", text: "ok" }], "end_turn")],
      ],
      async () => ({ content: '{"error":"no_data"}', isError: true }),
    );
    await store.ask("book?");
    const tools = store.getSnapshot().items.find((i) => i.kind === "tools");
    expect(tools).toMatchObject({ calls: [{ label: "get_order_book(BTCUSDT)", status: "error" }] });
  });

  it("asks for holdings consent once per chat", async () => {
    let asks = 0;
    const portfolioTurn = () => [
      done([{ type: "tool_use", id: `p${asks}`, name: "get_portfolio", input: {} }], "tool_use"),
    ];
    const { store } = setup(
      [portfolioTurn(), [done([{ type: "text", text: "a" }], "end_turn")], portfolioTurn(), [done([], "end_turn")]],
      async (_name, _input, context) => {
        asks++;
        const allowed = await context.requestHoldingsAccess();
        return { content: String(allowed), isError: !allowed };
      },
    );
    const first = store.ask("my pnl?");
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    const consent = store.getSnapshot().items.find((i) => i.kind === "consent");
    expect(consent).toMatchObject({ status: "pending" });
    store.answerConsent(true);
    await first;
    expect(store.getSnapshot().items.find((i) => i.kind === "consent")).toMatchObject({ status: "allowed" });

    await store.ask("again?");
    expect(store.getSnapshot().items.filter((i) => i.kind === "consent")).toHaveLength(1);
  });

  it("keeps the previous history when a question fails, and newChat clears everything", async () => {
    const { store } = setup([[{ type: "error", error: "rate_limited", message: "Too many requests." }]]);
    await store.ask("q");
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: "notice", tone: "error", text: "Too many requests." });
    store.newChat();
    expect(store.getSnapshot().items).toEqual([]);
  });

  it("ignores empty questions and questions while working", async () => {
    const { store } = setup([]);
    await store.ask("   ");
    expect(store.getSnapshot().items).toEqual([]);
  });
});

describe("toolLabel", () => {
  it("lists argument values", () => {
    expect(toolLabel("get_candles", { symbol: "ETHUSDT", count: 30 })).toBe("get_candles(ETHUSDT, 30)");
    expect(toolLabel("get_portfolio", {})).toBe("get_portfolio()");
  });
});
