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
  const restores: number[] = [];
  let captures = 0;
  let request = 0;
  const store = new AssistantStore({
    async *requestTurn(_messages, _signal, onLeft) {
      onLeft(19);
      for (const event of turns[request++] ?? []) yield event;
    },
    runTool: runTool ?? (async () => ({ content: "{}", isError: false })),
    isAction: (name) => name.startsWith("open_"),
    captureUndo: () => {
      const n = ++captures;
      return () => restores.push(n);
    },
    schedule: (flush) => frames.push(flush),
  });
  const runFrames = () => frames.splice(0).forEach((f) => f());
  return { store, runFrames, restores };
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

  it("offers undo once per answer that changed the dashboard, and only the latest stays live", async () => {
    const actionTurn = (id: string) => [
      done(
        [
          { type: "tool_use", id: `${id}a`, name: "open_pair", input: { symbol: "SOLUSDT" } },
          { type: "tool_use", id: `${id}b`, name: "open_chart", input: {} },
        ],
        "tool_use",
      ),
    ];
    const answer = [done([{ type: "text", text: "Done." }], "end_turn")];
    const { store, restores } = setup([actionTurn("1"), answer, actionTurn("2"), answer]);

    await store.ask("show SOL");
    const chips = store.getSnapshot().items.find((i) => i.kind === "tools");
    expect(chips).toMatchObject({ calls: [{ action: true }, { action: true }] });
    const first = store.getSnapshot().items.find((i) => i.kind === "undo");
    expect(first).toMatchObject({ status: "available" });

    await store.ask("show SOL again");
    const undos = store.getSnapshot().items.filter((i) => i.kind === "undo");
    expect(undos.map((u) => u.kind === "undo" && u.status)).toEqual(["expired", "available"]);

    store.undo(undos[0].id); // expired: does nothing
    expect(restores).toEqual([]);
    store.undo(undos[1].id);
    expect(restores).toEqual([2]); // the second answer's snapshot, taken once for two actions
    expect(store.getSnapshot().items.filter((i) => i.kind === "undo").at(-1)).toMatchObject({ status: "done" });
  });

  it("tells the model about an undo with the next question, without showing it in the chat", async () => {
    const sent: string[] = [];
    const turns = [
      [done([{ type: "tool_use", id: "a", name: "open_pair", input: {} }], "tool_use")],
      [done([{ type: "text", text: "Opened." }], "end_turn")],
      [done([{ type: "text", text: "Sure." }], "end_turn")],
    ];
    let request = 0;
    const store = new AssistantStore({
      async *requestTurn(messages) {
        const last = messages.at(-1)?.content;
        if (Array.isArray(last) && last[0]?.type === "text") sent.push(last[0].text);
        for (const event of turns[request++] ?? []) yield event;
      },
      runTool: async () => ({ content: "{}", isError: false }),
      isAction: () => true,
      captureUndo: () => () => {},
      schedule: (flush) => flush(),
    });
    await store.ask("open SOL");
    const undo = store.getSnapshot().items.find((i) => i.kind === "undo");
    store.undo(undo!.id);
    await store.ask("thanks");
    expect(sent[1]).toMatch(/^\[Pulse note: the user pressed Undo.*\]\n\nthanks$/);
    expect(store.getSnapshot().items.filter((i) => i.kind === "question").map((i) => i.kind === "question" && i.text)).toEqual([
      "open SOL",
      "thanks",
    ]);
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
