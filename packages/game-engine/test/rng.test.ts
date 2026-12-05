import { describe, expect, test } from "bun:test";
import { assertProductionRng, CryptoRng, createRng, SeededRng, uniformInt } from "../src/index.ts";

function chiSquare(counts: number[], expected: number): number {
  return counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
}

describe("uniformInt (rejection sampling)", () => {
  test("rejects values in the biased tail", () => {
    // For max = 3, 2^32 % 3 = 1, so exactly the value 2^32 - 1 must be rejected.
    const values = [0xffff_ffff, 0xffff_fffe];
    expect(uniformInt(() => values.shift() as number, 3)).toBe(0xffff_fffe % 3);
  });

  test("accepts every value when max is a power of two", () => {
    expect(uniformInt(() => 0xffff_ffff, 8)).toBe(7);
  });

  test.each([0, -1, 1.5, 2 ** 32 + 1, Number.NaN])("rejects invalid bound %p", (max) => {
    expect(() => uniformInt(() => 0, max)).toThrow(RangeError);
  });
});

describe("CryptoRng", () => {
  const rng = new CryptoRng();

  test("int stays in range and is roughly uniform (chi-square, df=5, p<0.001 bound)", () => {
    const counts = [0, 0, 0, 0, 0, 0];
    const n = 60_000;
    for (let i = 0; i < n; i++) {
      const v = rng.int(6);
      expect(v >= 0 && v < 6).toBe(true);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    expect(chiSquare(counts, n / 6)).toBeLessThan(20.52);
  });

  test("shuffle produces all permutations uniformly and never loses items", () => {
    const counts = new Map<string, number>();
    const n = 60_000;
    for (let i = 0; i < n; i++) {
      const s = rng.shuffle([0, 1, 2]);
      counts.set(s.join(""), (counts.get(s.join("")) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    expect(chiSquare([...counts.values()], n / 6)).toBeLessThan(20.52);
    const big = Array.from({ length: 32 }, (_, i) => i);
    expect(rng.shuffle(big).sort((a, b) => a - b)).toEqual(big);
  });
});

describe("SeededRng", () => {
  test("is deterministic per seed", () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const c = new SeededRng(43);
    const seqA = Array.from({ length: 20 }, () => a.int(1000));
    expect(Array.from({ length: 20 }, () => b.int(1000))).toEqual(seqA);
    expect(Array.from({ length: 20 }, () => c.int(1000))).not.toEqual(seqA);
  });

  test("is roughly uniform", () => {
    const rng = new SeededRng(7);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60_000; i++) {
      const v = rng.int(6);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    expect(chiSquare(counts, 10_000)).toBeLessThan(20.52);
  });
});

describe("rng factory", () => {
  test("production refuses seeded randomness", () => {
    expect(() => createRng({ production: true, seed: 1 })).toThrow(/production/);
    expect(createRng({ production: true }).kind).toBe("crypto");
    expect(createRng({ production: false, seed: 1 }).kind).toBe("seeded");
    expect(() => assertProductionRng(new SeededRng(1), true)).toThrow();
    expect(() => assertProductionRng(new CryptoRng(), true)).not.toThrow();
  });
});
