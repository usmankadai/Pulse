import { describe, expect, it } from "vitest";
import { formatDayMonth, formatTime, formatTimeHm, isMidnight } from "./format";

// 2026-07-07T23:30:15Z: late enough that most local zones east of UTC are already on 8 Jul.
const MS = Date.UTC(2026, 6, 7, 23, 30, 15);

describe("UTC time formatting", () => {
  it("formats in UTC regardless of the machine's zone", () => {
    expect(formatTime(MS, "utc")).toBe("23:30:15");
    expect(formatTimeHm(MS, "utc")).toBe("23:30");
    expect(formatDayMonth(MS, "utc")).toBe("7 Jul");
  });

  it("detects midnight in UTC", () => {
    expect(isMidnight(Date.UTC(2026, 6, 8, 0, 0), "utc")).toBe(true);
    expect(isMidnight(MS, "utc")).toBe(false);
  });

  it("local formatting matches the machine's own clock", () => {
    const date = new Date(MS);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(formatTime(MS, "local")).toBe(
      `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    );
  });
});
