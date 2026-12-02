import { describe, expect, it } from "vitest";
import { withAlpha } from "./canvas-palette";

describe("withAlpha", () => {
  it("converts #rrggbb to rgba", () => {
    expect(withAlpha("#2ebd85", 0.22)).toBe("rgba(46, 189, 133, 0.22)");
    expect(withAlpha("#0A0B0D", 0)).toBe("rgba(10, 11, 13, 0)");
  });

  it("returns non-hex input unchanged", () => {
    expect(withAlpha("rgb(1, 2, 3)", 0.5)).toBe("rgb(1, 2, 3)");
    expect(withAlpha("#abc", 0.5)).toBe("#abc");
  });
});
