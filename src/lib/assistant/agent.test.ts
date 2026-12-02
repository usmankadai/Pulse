import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { MAX_STEPS, runAgent, type AgentDeps } from "./agent";
import type { StreamEvent } from "./protocol";

type Done = Extract<StreamEvent, { type: "done" }>;
const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

function done(content: unknown[], stopReason: Done["stopReason"]): Done {
  // Cast justified: test fixtures build only the block fields the loop reads.
  return { type: "done", content: content as Anthropic.Beta.BetaContentBlock[], stopReason, usage, firstTokenMs: 5 };
}
const text = (t: string) => ({ type: "text", text: t, citations: null });
const toolUse = (id: string) => ({ type: "tool_use", id, name: "get_top_movers", input: { limit: 3 } });

/** Fake transport that replays one scripted turn per request and records what was sent. */
function scripted(turns: StreamEvent[][]) {
  const sent: Anthropic.Beta.BetaMessageParam[][] = [];
  const log: string[] = [];
  const deps: AgentDeps = {
    async *requestTurn(messages) {
      sent.push(structuredClone(messages));
      for (const event of turns[sent.length - 1] ?? []) yield event;
    },
    runTool: async (name) => ({ content: `{"tool":"${name}"}`, isError: false }),
    onText: (t) => log.push(`text:${t}`),
    onToolStart: (id) => log.push(`start:${id}`),
    onToolEnd: (id) => log.push(`end:${id}`),
    onTurnDone: () => log.push("turn"),
    now: () => 0,
  };
  return { deps, sent, log };
}

const signal = () => new AbortController().signal;

describe("runAgent", () => {
  it("answers directly without tools", async () => {
    const { deps, log } = scripted([[{ type: "text", text: "Hi" }, done([text("Hi")], "end_turn")]]);
    const outcome = await runAgent([], "hello", deps, signal());
    expect(outcome.kind).toBe("answered");
    expect(log).toEqual(["text:Hi", "turn"]);
    if (outcome.kind === "answered") expect(outcome.messages).toHaveLength(2);
  });

  it("runs tool calls, returns all results in one user message, then answers", async () => {
    const { deps, sent, log } = scripted([
      [done([toolUse("a"), toolUse("b")], "tool_use")],
      [done([text("SOL leads")], "end_turn")],
    ]);
    const outcome = await runAgent([], "what's moving?", deps, signal());
    expect(outcome.kind).toBe("answered");
    expect(log).toEqual(["turn", "start:a", "start:b", "end:a", "end:b", "turn"]);
    const second = sent[1];
    expect(second).toHaveLength(3);
    const results = second[2].content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(results.map((r) => r.tool_use_id)).toEqual(["a", "b"]);
  });

  it("passes assistant content back unchanged", async () => {
    const thinking = { type: "thinking", thinking: "", signature: "sig" };
    const { deps, sent } = scripted([
      [done([thinking, toolUse("a")], "tool_use")],
      [done([text("ok")], "end_turn")],
    ]);
    await runAgent([], "q", deps, signal());
    expect(sent[1][1].content).toEqual([thinking, toolUse("a")]);
  });

  it("never runs a tool call cut off by max_tokens", async () => {
    const { deps, log } = scripted([[done([toolUse("a")], "max_tokens")]]);
    const outcome = await runAgent([], "q", deps, signal());
    expect(outcome.kind).toBe("failed");
    expect(log).not.toContain("start:a");
  });

  it("reports refusals and server errors", async () => {
    const refused = scripted([[done([], "refusal")]]);
    expect((await runAgent([], "q", refused.deps, signal())).kind).toBe("refused");
    const errored = scripted([[{ type: "error", error: "rate_limited", message: "slow down" }]]);
    expect(await runAgent([], "q", errored.deps, signal())).toEqual({ kind: "failed", message: "slow down" });
  });

  it("fails when the stream ends without a final message", async () => {
    const { deps } = scripted([[{ type: "text", text: "partial" }]]);
    expect((await runAgent([], "q", deps, signal())).kind).toBe("failed");
  });

  it("tells the model to answer on the last allowed step", async () => {
    const loop = Array.from({ length: MAX_STEPS }, () => [done([toolUse("x")], "tool_use")]);
    const { deps, sent } = scripted([...loop, [done([text("final")], "end_turn")]]);
    const outcome = await runAgent([], "q", deps, signal());
    expect(outcome.kind).toBe("answered");
    const lastResults = sent[MAX_STEPS].at(-1)?.content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(lastResults[0].is_error).toBe(true);
    expect(String(lastResults[0].content)).toContain("tool_budget_used");
  });

  it("leaves the caller's history untouched", async () => {
    const history: Anthropic.Beta.BetaMessageParam[] = [];
    const { deps } = scripted([[done([text("hi")], "end_turn")]]);
    await runAgent(history, "q", deps, signal());
    expect(history).toEqual([]);
  });
});
