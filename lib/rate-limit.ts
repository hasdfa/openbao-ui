import { createHash } from "node:crypto";

// Fixed windows in insertion order. Prune expired entries and evict the oldest
// at capacity. Hash identities so keys retain neither credentials nor login IDs.
export class AttemptLimiter {
  private readonly entries = new Map<string, { count: number; until: number }>();

  constructor(private readonly limit: number, private readonly capacity = 4096) {}

  reserve(identity: string[]): (() => void) | undefined {
    const now = Date.now();
    const key = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
    for (const [old, entry] of this.entries) {
      if (entry.until > now) break;
      this.entries.delete(old);
    }
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
      entry = { count: 0, until: now + 60_000 };
      this.entries.set(key, entry);
    }
    if (entry.count >= this.limit) return;
    entry.count++;
    const reservation = entry;
    return () => {
      if (--reservation.count === 0 && this.entries.get(key) === reservation) this.entries.delete(key);
    };
  }
}
