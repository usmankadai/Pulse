import { describe, expect, it } from "vitest";
import { FrameBatcher } from "./raf-batcher";

/** Manual scheduler standing in for requestAnimationFrame. */
function manualScheduler() {
  const queue: (() => void)[] = [];
  return {
    schedule: (flush: () => void) => queue.push(flush),
    runFrame: () => {
      const callbacks = queue.splice(0);
      for (const cb of callbacks) cb();
    },
    pendingFrames: () => queue.length,
  };
}

describe("FrameBatcher", () => {
  it("coalesces many pushes into a single flush per frame", () => {
    const frame = manualScheduler();
    const batcher = new FrameBatcher<number>(frame.schedule);
    const received: (readonly number[])[] = [];
    batcher.subscribe((batch) => received.push(batch));

    batcher.push(1);
    batcher.push(2);
    batcher.pushMany([3, 4]);

    expect(received).toEqual([]); // nothing delivered until the frame fires
    expect(frame.pendingFrames()).toBe(1); // one flush scheduled, not four

    frame.runFrame();
    expect(received).toEqual([[1, 2, 3, 4]]); // one batch, arrival order kept
  });

  it("delivers pushes from different frames as separate batches", () => {
    const frame = manualScheduler();
    const batcher = new FrameBatcher<string>(frame.schedule);
    const received: (readonly string[])[] = [];
    batcher.subscribe((batch) => received.push(batch));

    batcher.push("a");
    frame.runFrame();
    batcher.push("b");
    batcher.push("c");
    frame.runFrame();

    expect(received).toEqual([["a"], ["b", "c"]]);
  });

  it("does not notify subscribers on an empty frame", () => {
    const frame = manualScheduler();
    const batcher = new FrameBatcher<number>(frame.schedule);
    let calls = 0;
    batcher.subscribe(() => calls++);

    batcher.pushMany([]); // no-op: schedules nothing
    expect(frame.pendingFrames()).toBe(0);
    expect(calls).toBe(0);
  });

  it("stops delivering after unsubscribe", () => {
    const frame = manualScheduler();
    const batcher = new FrameBatcher<number>(frame.schedule);
    const received: (readonly number[])[] = [];
    const unsubscribe = batcher.subscribe((batch) => received.push(batch));

    batcher.push(1);
    frame.runFrame();
    unsubscribe();
    batcher.push(2);
    frame.runFrame();

    expect(received).toEqual([[1]]);
  });

  it("flushes via the timer fallback when the frame scheduler never fires", async () => {
    // Simulates a hidden tab: browsers suspend rAF but timers keep running.
    const { vi } = await import("vitest");
    vi.useFakeTimers();
    try {
      const batcher = new FrameBatcher<number>(() => {}); // rAF never fires
      const received: (readonly number[])[] = [];
      batcher.subscribe((batch) => received.push(batch));

      batcher.push(1);
      batcher.push(2);
      expect(received).toEqual([]);
      vi.advanceTimersByTime(1000);
      expect(received).toEqual([[1, 2]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports multiple subscribers receiving the same batch", () => {
    const frame = manualScheduler();
    const batcher = new FrameBatcher<number>(frame.schedule);
    const a: (readonly number[])[] = [];
    const b: (readonly number[])[] = [];
    batcher.subscribe((batch) => a.push(batch));
    batcher.subscribe((batch) => b.push(batch));

    batcher.push(7);
    frame.runFrame();

    expect(a).toEqual([[7]]);
    expect(b).toEqual([[7]]);
  });
});
