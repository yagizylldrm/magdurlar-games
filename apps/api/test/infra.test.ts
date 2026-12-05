import { describe, expect, test } from "bun:test";
import { KeyedQueue } from "../src/infra/keyed-queue.ts";
import { TokenBuckets } from "../src/infra/token-bucket.ts";

describe("TokenBuckets", () => {
  test("allows bursts up to capacity then refills over time", () => {
    let now = 0;
    const buckets = new TokenBuckets(3, 1, () => now);
    expect([1, 2, 3, 4].map(() => buckets.take("u"))).toEqual([true, true, true, false]);
    expect(buckets.take("other")).toBe(true);
    now += 1000;
    expect(buckets.take("u")).toBe(true);
    expect(buckets.take("u")).toBe(false);
  });

  test("prunes idle buckets", () => {
    let now = 0;
    const buckets = new TokenBuckets(3, 1, () => now);
    buckets.take("a");
    now += 10_000;
    buckets.prune(5_000);
    expect(buckets.size).toBe(0);
  });
});

describe("KeyedQueue", () => {
  test("serializes tasks per key and continues after failures", async () => {
    const queue = new KeyedQueue();
    const order: string[] = [];
    const slow = queue.run("k", async () => {
      await Bun.sleep(20);
      order.push("first");
    });
    const failing = queue.run("k", async () => {
      order.push("second");
      throw new Error("boom");
    });
    const third = queue.run("k", async () => {
      order.push("third");
      return 3;
    });
    const other = queue.run("other", async () => {
      order.push("other");
    });
    await Promise.all([slow, failing.catch(() => undefined), third, other]);
    expect(order).toEqual(["other", "first", "second", "third"]);
    expect(await third).toBe(3);
    await Bun.sleep(0);
    expect(queue.size).toBe(0);
  });
});
