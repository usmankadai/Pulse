/**
 * Browser side of the wire protocol: POST the conversation to
 * /api/assistant and yield each newline-delimited JSON event as it arrives.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { QUESTIONS_LEFT_HEADER, type StreamEvent } from "./protocol";

const EVENT_TYPES = new Set(["text", "done", "error"]);

/** Parse one line; anything that isn't a known event is dropped rather than trusted. */
export function parseEventLine(line: string): StreamEvent | null {
  if (line.trim() === "") return null;
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== "object" || value === null) return null;
    const type = (value as { type?: unknown }).type; // narrowed to a non-null object above
    // Cast justified: our own server wrote this line in the StreamEvent shape; the type tag is checked.
    return typeof type === "string" && EVENT_TYPES.has(type) ? (value as StreamEvent) : null;
  } catch {
    return null;
  }
}

/** Split a growing text buffer into complete lines, keeping the unfinished tail. */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts, rest };
}

export async function* requestTurn(
  messages: Anthropic.Beta.BetaMessageParam[],
  signal: AbortSignal,
  onQuestionsLeft: (remaining: number) => void,
): AsyncIterable<StreamEvent> {
  const response = await fetch("/api/assistant", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  const left = Number(response.headers.get(QUESTIONS_LEFT_HEADER));
  if (Number.isFinite(left) && response.headers.has(QUESTIONS_LEFT_HEADER)) onQuestionsLeft(left);
  if (!response.body) throw new Error(`Request failed: HTTP ${response.status}`);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const { lines, rest } = splitLines(buffer + value);
    buffer = rest;
    for (const line of lines) {
      const event = parseEventLine(line);
      if (event) yield event;
    }
  }
  const last = parseEventLine(buffer);
  if (last) yield last;
}
