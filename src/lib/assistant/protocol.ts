/**
 * The wire format between POST /api/assistant and the browser: one JSON
 * object per line. Text arrives as deltas for live display; the complete
 * assistant message (thinking, text and tool calls, exactly as the API
 * returned it) arrives once in "done", and is what the browser appends to
 * the conversation it sends next time.
 */
import type Anthropic from "@anthropic-ai/sdk";

export interface TurnUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export type StreamEvent =
  | { type: "text"; text: string }
  | {
      type: "done";
      content: Anthropic.Beta.BetaContentBlock[];
      stopReason: Anthropic.Beta.BetaStopReason | null;
      usage: TurnUsage;
      /** Milliseconds from the server starting the request to the first streamed event. */
      firstTokenMs: number | null;
    }
  | { type: "error"; error: AssistantErrorCode; message: string };

export type AssistantErrorCode =
  | "bad_request"
  | "rate_limited"
  | "not_configured"
  | "upstream_busy"
  | "upstream_error";

/** Response header with the caller's remaining questions for the current window. */
export const QUESTIONS_LEFT_HEADER = "x-assistant-questions-left";
