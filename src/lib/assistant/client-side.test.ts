import { describe, expect, it } from "vitest";
import { parseBold, toParagraphs } from "./text";
import { parseEventLine, splitLines } from "./transport";

describe("transport parsing", () => {
  it("keeps the unfinished tail of a chunk", () => {
    expect(splitLines('{"a":1}\n{"b":')).toEqual({ lines: ['{"a":1}'], rest: '{"b":' });
  });

  it("accepts known events and drops anything else", () => {
    expect(parseEventLine('{"type":"text","text":"hi"}')).toEqual({ type: "text", text: "hi" });
    expect(parseEventLine('{"type":"script"}')).toBeNull();
    expect(parseEventLine("not json")).toBeNull();
    expect(parseEventLine("   ")).toBeNull();
  });
});

describe("answer formatting", () => {
  it("splits paragraphs and bold spans", () => {
    expect(toParagraphs("SOL is **+6.8%**.\n\nBTC is flat.")).toEqual([
      [
        { text: "SOL is ", bold: false },
        { text: "+6.8%", bold: true },
        { text: ".", bold: false },
      ],
      [{ text: "BTC is flat.", bold: false }],
    ]);
  });

  it("leaves an unclosed marker as text while streaming", () => {
    expect(parseBold("up **6.8")).toEqual([{ text: "up **6.8", bold: false }]);
  });
});
