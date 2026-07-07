import { describe, expect, it } from "vitest";
import { RingBuffer } from "./ring-buffer";

describe("RingBuffer", () => {
  it("rejects non-positive or non-integer capacity", () => {
    expect(() => new RingBuffer(0)).toThrow();
    expect(() => new RingBuffer(-1)).toThrow();
    expect(() => new RingBuffer(2.5)).toThrow();
  });

  it("stores items in insertion order while under capacity", () => {
    const buf = new RingBuffer<number>(4);
    buf.push(1);
    buf.push(2);
    buf.push(3);
    expect(buf.size).toBe(3);
    expect(buf.isFull).toBe(false);
    expect(buf.toArray()).toEqual([1, 2, 3]);
    expect(buf.at(0)).toBe(1);
    expect(buf.last()).toBe(3);
  });

  it("overwrites the oldest item once full", () => {
    const buf = new RingBuffer<number>(3);
    for (const n of [1, 2, 3, 4, 5]) buf.push(n);
    expect(buf.size).toBe(3);
    expect(buf.isFull).toBe(true);
    expect(buf.toArray()).toEqual([3, 4, 5]);
    expect(buf.at(0)).toBe(3);
    expect(buf.last()).toBe(5);
  });

  it("keeps correct order across many wrap-arounds", () => {
    const buf = new RingBuffer<number>(5);
    for (let i = 0; i < 103; i++) buf.push(i);
    expect(buf.toArray()).toEqual([98, 99, 100, 101, 102]);
  });

  it("returns undefined for out-of-range reads", () => {
    const buf = new RingBuffer<number>(3);
    buf.push(1);
    expect(buf.at(-1)).toBeUndefined();
    expect(buf.at(1)).toBeUndefined();
    expect(new RingBuffer<number>(2).last()).toBeUndefined();
  });

  it("replaceLast overwrites the newest item, including after wrap-around", () => {
    const buf = new RingBuffer<number>(3);
    expect(() => buf.replaceLast(0)).toThrow();
    for (const n of [1, 2, 3, 4]) buf.push(n); // wrapped: [2, 3, 4]
    buf.replaceLast(40);
    expect(buf.toArray()).toEqual([2, 3, 40]);
    expect(buf.last()).toBe(40);
    expect(buf.size).toBe(3);
  });

  it("clear empties the buffer and allows reuse", () => {
    const buf = new RingBuffer<number>(3);
    for (const n of [1, 2, 3, 4]) buf.push(n);
    buf.clear();
    expect(buf.size).toBe(0);
    expect(buf.toArray()).toEqual([]);
    buf.push(9);
    expect(buf.toArray()).toEqual([9]);
  });
});
