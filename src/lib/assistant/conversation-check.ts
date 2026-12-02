/**
 * Server-side check of the conversation the browser sends. The server fixes
 * everything else about the request, so this is the only client input: it
 * must alternate user/assistant, end on the user, stay small, and carry only
 * the block types this feature produces (no images or documents to run up
 * cost). Content inside the blocks is left for the API to validate.
 */
import type Anthropic from "@anthropic-ai/sdk";

export const MAX_MESSAGES = 60;
export const MAX_BODY_CHARS = 200_000;
export const MAX_QUESTION_CHARS = 2_000;

const USER_BLOCKS = new Set(["text", "tool_result"]);
const ASSISTANT_BLOCKS = new Set(["text", "thinking", "redacted_thinking", "tool_use", "fallback"]);

type Checked =
  | { ok: true; messages: Anthropic.Beta.BetaMessageParam[]; isNewQuestion: boolean }
  | { ok: false; error: string };

export function checkConversation(body: unknown, rawLength: number): Checked {
  if (rawLength > MAX_BODY_CHARS) return { ok: false, error: "Conversation is too long. Start a new chat." };
  if (typeof body !== "object" || body === null) return { ok: false, error: "Invalid request body." };
  const messages = (body as { messages?: unknown }).messages; // narrowed to a non-null object above
  if (!Array.isArray(messages) || messages.length === 0) return { ok: false, error: "No messages." };
  if (messages.length > MAX_MESSAGES) return { ok: false, error: "Conversation is too long. Start a new chat." };

  for (let i = 0; i < messages.length; i++) {
    const message: unknown = messages[i];
    if (typeof message !== "object" || message === null) return { ok: false, error: "Invalid message." };
    const { role, content } = message as { role?: unknown; content?: unknown }; // narrowed above
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (role !== expected) return { ok: false, error: "Messages must alternate, starting with the user." };
    if (!Array.isArray(content) || content.length === 0) return { ok: false, error: "Invalid message content." };
    const allowed = role === "user" ? USER_BLOCKS : ASSISTANT_BLOCKS;
    for (const block of content) {
      const type = typeof block === "object" && block !== null ? (block as { type?: unknown }).type : null; // narrowed
      if (typeof type !== "string" || !allowed.has(type)) {
        return { ok: false, error: `Unsupported content block in a ${role} message.` };
      }
      if (type === "text") {
        const text = (block as { text?: unknown }).text; // block is an object with type "text"
        if (typeof text !== "string") return { ok: false, error: "Invalid text block." };
        if (role === "user" && text.length > MAX_QUESTION_CHARS) {
          return { ok: false, error: `Questions are limited to ${MAX_QUESTION_CHARS} characters.` };
        }
      }
    }
  }

  const last = messages[messages.length - 1] as { content: { type: string }[] }; // shape checked in the loop
  return {
    ok: true,
    // Cast justified: every message was checked above for role, alternation and allowed block types.
    messages: messages as Anthropic.Beta.BetaMessageParam[],
    isNewQuestion: last.content.some((block) => block.type === "text"),
  };
}
