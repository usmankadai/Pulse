import { describe, expect, it } from "vitest";
import { checkConversation, MAX_MESSAGES } from "./conversation-check";
import { FixedWindowLimiter } from "./rate-limit";

describe("FixedWindowLimiter", () => {
  it("allows up to the limit per window, then resets", () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(2, 1_000, () => now);
    expect(limiter.take("a")).toEqual({ allowed: true, remaining: 1 });
    expect(limiter.take("a")).toEqual({ allowed: true, remaining: 0 });
    expect(limiter.take("a")).toEqual({ allowed: false, remaining: 0 });
    expect(limiter.take("b").allowed).toBe(true); // keys are independent
    limiter.refund("a");
    expect(limiter.peek("a")).toBe(1);
    now = 1_000;
    limiter.refund("a"); // expired window: nothing to give back
    expect(limiter.peek("a")).toBe(2);
    expect(limiter.take("a").allowed).toBe(true);
  });
});

const question = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const answer = { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "get_top_movers", input: {} }] };
const toolResult = { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] };

describe("checkConversation", () => {
  it("accepts a question, and flags a tool-result turn as not a new question", () => {
    const first = checkConversation({ messages: [question("hi")] }, 10);
    expect(first).toMatchObject({ ok: true, isNewQuestion: true });
    const followUp = checkConversation({ messages: [question("hi"), answer, toolResult] }, 10);
    expect(followUp).toMatchObject({ ok: true, isNewQuestion: false });
  });

  it("rejects bad shapes", () => {
    expect(checkConversation(null, 0)).toMatchObject({ ok: false });
    expect(checkConversation({ messages: [] }, 0)).toMatchObject({ ok: false });
    expect(checkConversation({ messages: [answer] }, 0)).toMatchObject({ ok: false });
    expect(checkConversation({ messages: [question("a"), question("b")] }, 0)).toMatchObject({ ok: false });
  });

  it("rejects images, oversized questions and long conversations", () => {
    const image = { role: "user", content: [{ type: "image", source: {} }] };
    expect(checkConversation({ messages: [image] }, 0)).toMatchObject({ ok: false });
    expect(checkConversation({ messages: [question("x".repeat(2_001))] }, 0)).toMatchObject({ ok: false });
    const long = Array.from({ length: MAX_MESSAGES + 1 }, (_, i) => (i % 2 === 0 ? question("q") : answer));
    expect(checkConversation({ messages: long }, 0)).toMatchObject({ ok: false });
    expect(checkConversation({ messages: [question("q")] }, 300_000)).toMatchObject({ ok: false });
  });
});
