/**
 * Fixed-capacity ring buffer: preallocated storage, constant-time push that
 * overwrites the oldest item when full. Backs the trade tape and sparkline
 * history so hot-path memory stays bounded no matter how long the app runs.
 */
export class RingBuffer<T> {
  private readonly items: (T | undefined)[];
  private start = 0; // index of the oldest item
  private count = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`RingBuffer capacity must be a positive integer, got ${capacity}`);
    }
    this.items = new Array<T | undefined>(capacity).fill(undefined);
  }

  get size(): number {
    return this.count;
  }

  get isFull(): boolean {
    return this.count === this.capacity;
  }

  /** Append an item, overwriting the oldest one when the buffer is full. */
  push(item: T): void {
    this.items[(this.start + this.count) % this.capacity] = item;
    if (this.count === this.capacity) {
      this.start = (this.start + 1) % this.capacity;
    } else {
      this.count++;
    }
  }

  /** Item at logical index `i`, where 0 is the oldest. Undefined if out of range. */
  at(i: number): T | undefined {
    if (i < 0 || i >= this.count) return undefined;
    return this.items[(this.start + i) % this.capacity];
  }

  /** The most recently pushed item. */
  last(): T | undefined {
    return this.at(this.count - 1);
  }

  /** Overwrite the most recent item in place (live candle updates). */
  replaceLast(item: T): void {
    if (this.count === 0) throw new Error("replaceLast on an empty RingBuffer");
    this.items[(this.start + this.count - 1) % this.capacity] = item;
  }

  /** Oldest → newest copy. Allocates: call from flush/render code, not per message. */
  toArray(): T[] {
    const out = new Array<T>(this.count);
    for (let i = 0; i < this.count; i++) {
      // Non-null: indices < count always hold a pushed item.
      out[i] = this.items[(this.start + i) % this.capacity] as T;
    }
    return out;
  }

  clear(): void {
    this.items.fill(undefined);
    this.start = 0;
    this.count = 0;
  }
}
