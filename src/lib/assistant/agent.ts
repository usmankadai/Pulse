/**
 * The agent loop, run in the browser: send the conversation, stream the
 * reply, run any tool calls locally, send the results, repeat until Claude
 * answers. Transport and tool execution are injected, so the loop is tested
 * without a network or a market.
 *
 * The conversation it returns is only ever the input plus whole, valid turns:
 * if anything fails midway the caller keeps the conversation it had, so the
 * next request never carries a tool call without its result.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { StreamEvent, TurnUsage } from "./protocol";

type Message = Anthropic.Beta.BetaMessageParam;

export interface ToolRun {
  content: string;
  isError: boolean;
}

export interface AgentDeps {
  /** One model turn: POST the conversation, yield the streamed events. */
  requestTurn: (messages: Message[], signal: AbortSignal) => AsyncIterable<StreamEvent>;
  runTool: (name: string, input: unknown) => Promise<ToolRun>;
  onText: (text: string) => void;
  onToolStart: (id: string, name: string, input: unknown) => void;
  onToolEnd: (id: string, result: ToolRun, ms: number) => void;
  onTurnDone: (usage: TurnUsage, firstTokenMs: number | null) => void;
  now?: () => number;
}

export type AgentOutcome =
  | { kind: "answered"; messages: Message[] }
  | { kind: "refused"; messages: Message[] }
  | { kind: "failed"; message: string };

/** Model calls per question. The last one is told to answer with what it has. */
export const MAX_STEPS = 8;

const STEP_LIMIT_RESULT = JSON.stringify({
  error: "tool_budget_used",
  detail: "No more tool calls for this question. Answer now with the data you already have.",
});

export async function runAgent(
  history: readonly Message[],
  question: string,
  deps: AgentDeps,
  signal: AbortSignal,
): Promise<AgentOutcome> {
  const now = deps.now ?? Date.now;
  const messages: Message[] = [...history, { role: "user", content: [{ type: "text", text: question }] }];

  for (let step = 1; step <= MAX_STEPS + 1; step++) {
    let done: Extract<StreamEvent, { type: "done" }> | null = null;
    try {
      for await (const event of deps.requestTurn(messages, signal)) {
        if (event.type === "text") deps.onText(event.text);
        else if (event.type === "error") return { kind: "failed", message: event.message };
        else done = event;
      }
    } catch (error) {
      if (signal.aborted) return { kind: "failed", message: "Stopped." };
      return { kind: "failed", message: error instanceof Error ? error.message : "Network error." };
    }
    if (done === null) return { kind: "failed", message: "The reply was cut off." };

    deps.onTurnDone(done.usage, done.firstTokenMs);
    // Appended exactly as returned: thinking blocks must go back unchanged.
    messages.push({ role: "assistant", content: done.content });

    if (done.stopReason === "refusal") return { kind: "refused", messages };
    const toolUses = done.content.filter(
      (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use",
    );
    if (toolUses.length === 0) {
      return done.stopReason === "max_tokens"
        ? { kind: "failed", message: "The answer was too long and got cut off." }
        : { kind: "answered", messages };
    }
    // A tool call cut off by max_tokens may carry partial input: never run it.
    if (done.stopReason === "max_tokens") return { kind: "failed", message: "The reply was cut off." };
    if (step > MAX_STEPS) return { kind: "failed", message: "The assistant kept calling tools without answering." };

    const lastStep = step === MAX_STEPS;
    const results = await Promise.all(
      toolUses.map(async (use): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        deps.onToolStart(use.id, use.name, use.input);
        const started = now();
        const result = lastStep
          ? { content: STEP_LIMIT_RESULT, isError: true }
          : await deps.runTool(use.name, use.input);
        deps.onToolEnd(use.id, result, now() - started);
        return { type: "tool_result", tool_use_id: use.id, content: result.content, is_error: result.isError };
      }),
    );
    if (signal.aborted) return { kind: "failed", message: "Stopped." };
    // All results in one user message, so Claude keeps making parallel calls.
    messages.push({ role: "user", content: results });
  }
  return { kind: "failed", message: "The assistant kept calling tools without answering." };
}
