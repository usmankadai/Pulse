/**
 * POST /api/assistant: the one server route (see CLAUDE.md scope). It proxies
 * a single model turn to Claude so the API key never reaches the browser,
 * and streams the reply back as newline-delimited JSON (lib/assistant/protocol).
 * The model, system prompt, tools and limits are fixed here; the browser
 * sends only the conversation, runs the tools itself and calls again.
 */
import Anthropic from "@anthropic-ai/sdk";
import { checkConversation } from "@/lib/assistant/conversation-check";
import { QUESTIONS_LEFT_HEADER, type StreamEvent } from "@/lib/assistant/protocol";
import { FixedWindowLimiter } from "@/lib/assistant/rate-limit";
import { SYSTEM_PROMPT } from "@/lib/assistant/system-prompt";
import { toolDefinitions } from "@/lib/assistant/tool-definitions";

const MODEL = "claude-opus-5-5";

const DAILY_QUESTIONS = Number(process.env.ASSISTANT_DAILY_QUESTIONS ?? 20);
/** Every tool step is a request; this caps a runaway loop even within the question quota. */
const REQUESTS_PER_10_MIN = 120;

const questionLimiter = new FixedWindowLimiter(DAILY_QUESTIONS, 24 * 60 * 60 * 1000);
const requestLimiter = new FixedWindowLimiter(REQUESTS_PER_10_MIN, 10 * 60 * 1000);

let client: Anthropic | null = null;

function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

const encoder = new TextEncoder();
const line = (event: StreamEvent) => encoder.encode(`${JSON.stringify(event)}\n`);

function errorResponse(status: number, event: Extract<StreamEvent, { type: "error" }>, questionsLeft: number) {
  return new Response(`${JSON.stringify(event)}\n`, {
    status,
    headers: { "content-type": "application/x-ndjson", [QUESTIONS_LEFT_HEADER]: String(questionsLeft) },
  });
}

export async function POST(request: Request): Promise<Response> {
  const ip = clientIp(request);
  const raw = await request.text();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }

  const checked = checkConversation(body, raw.length);
  if (!checked.ok) {
    return errorResponse(400, { type: "error", error: "bad_request", message: checked.error }, questionLimiter.peek(ip));
  }

  // Checked before the limiters, so a misconfigured server never uses up anyone's quota.
  if (!process.env.ANTHROPIC_API_KEY) {
    return errorResponse(
      503,
      { type: "error", error: "not_configured", message: "Pulse Assistant isn't configured on this server." },
      questionLimiter.peek(ip),
    );
  }

  if (!requestLimiter.take(ip).allowed) {
    return errorResponse(
      429,
      { type: "error", error: "rate_limited", message: "Too many requests. Try again in a few minutes." },
      questionLimiter.peek(ip),
    );
  }
  // Only a new question uses up the daily quota; tool-result follow-ups within it don't.
  const questions = checked.isNewQuestion ? questionLimiter.take(ip) : { allowed: true, remaining: questionLimiter.peek(ip) };
  if (!questions.allowed) {
    return errorResponse(
      429,
      { type: "error", error: "rate_limited", message: `The demo allows ${DAILY_QUESTIONS} questions a day. Try again tomorrow.` },
      0,
    );
  }

  client ??= new Anthropic();
  const anthropic = client;

  const startedAt = Date.now();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let firstTokenMs: number | null = null;
      try {
        const messageStream = anthropic.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: 16_000,
            // Short, tool-driven answers; the tools do the arithmetic.
            output_config: { effort: "low" },
            system: SYSTEM_PROMPT,
            tools: toolDefinitions,
            messages: checked.messages,
            // Caches the stable prefix (tools, system, earlier turns) between tool steps.
            cache_control: { type: "ephemeral" },
            // If a safety classifier declines, the API retries on a fallback model in the same call.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal: request.signal },
        );

        for await (const event of messageStream) {
          if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(line({ type: "text", text: event.delta.text }));
          }
        }
        const message = await messageStream.finalMessage();
        controller.enqueue(
          line({
            type: "done",
            content: message.content,
            stopReason: message.stop_reason,
            usage: {
              input_tokens: message.usage.input_tokens,
              output_tokens: message.usage.output_tokens,
              cache_read_input_tokens: message.usage.cache_read_input_tokens ?? 0,
              cache_creation_input_tokens: message.usage.cache_creation_input_tokens ?? 0,
            },
            firstTokenMs,
          }),
        );
      } catch (error) {
        if (request.signal.aborted) {
          controller.close();
          return;
        }
        // The question didn't get an answer, so it shouldn't count against the visitor.
        if (checked.isNewQuestion) questionLimiter.refund(ip);
        const busy =
          error instanceof Anthropic.RateLimitError ||
          (error instanceof Anthropic.APIError && (error.status === 529 || error.status === 503));
        // Status and API message only: they never contain the key or the conversation.
        console.error(
          "assistant upstream error",
          error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error,
        );
        controller.enqueue(
          line({
            type: "error",
            error: busy ? "upstream_busy" : "upstream_error",
            message: busy ? "Claude is busy right now. Try again in a moment." : "Something went wrong reaching Claude.",
          }),
        );
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson",
      "cache-control": "no-store",
      [QUESTIONS_LEFT_HEADER]: String(questions.remaining),
    },
  });
}
