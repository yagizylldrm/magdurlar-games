/** Randomness injected into game setup and actions. */
export interface Rng {
  readonly kind: "crypto" | "seeded";
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** New array with the items in uniformly random order (Fisher-Yates). */
  shuffle<T>(items: readonly T[]): T[];
}

const TWO_32 = 0x1_0000_0000;

function assertRange(maxExclusive: number): void {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > TWO_32) {
    throw new RangeError(`maxExclusive must be an integer in [1, 2^32], got ${maxExclusive}`);
  }
}

/**
 * Unbiased mapping of uniform 32-bit values onto [0, max): values at or above the largest
 * multiple of `max` are rejected and redrawn, so every residue is equally likely.
 */
export function uniformInt(next32: () => number, maxExclusive: number): number {
  assertRange(maxExclusive);
  const limit = TWO_32 - (TWO_32 % maxExclusive);
  for (;;) {
    const value = next32();
    if (value < limit) return value % maxExclusive;
  }
}

function fisherYates<T>(rng: Rng, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/** Production randomness: Web Crypto CSPRNG with rejection sampling. */
export class CryptoRng implements Rng {
  readonly kind = "crypto" as const;
  private readonly buffer = new Uint32Array(64);
  private index = 64;

  private next32(): number {
    if (this.index >= this.buffer.length) {
      crypto.getRandomValues(this.buffer);
      this.index = 0;
    }
    return this.buffer[this.index++] as number;
  }

  int(maxExclusive: number): number {
    return uniformInt(() => this.next32(), maxExclusive);
  }

  shuffle<T>(items: readonly T[]): T[] {
    return fisherYates(this, items);
  }
}

/**
 * Deterministic PRNG (sfc32 seeded via splitmix32) for tests and replays only.
 * Not cryptographically secure; the factory refuses it in production.
 */
export class SeededRng implements Rng {
  readonly kind = "seeded" as const;
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    let s = seed >>> 0;
    const splitmix = () => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = splitmix();
    this.b = splitmix();
    this.c = splitmix();
    this.d = splitmix();
    for (let i = 0; i < 12; i++) this.next32();
  }

  next32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) >>> 0;
    this.c = (this.c + t) >>> 0;
    return t;
  }

  int(maxExclusive: number): number {
    return uniformInt(() => this.next32(), maxExclusive);
  }

  shuffle<T>(items: readonly T[]): T[] {
    return fisherYates(this, items);
  }
}

/** Returns the production RNG unless a seed is supplied outside production. */
export function createRng(options: { production: boolean; seed?: number }): Rng {
  if (options.seed !== undefined) {
    if (options.production) throw new Error("seeded randomness is not allowed in production");
    return new SeededRng(options.seed);
  }
  return new CryptoRng();
}

/** Guard used by servers: refuse non-crypto randomness in production. */
export function assertProductionRng(rng: Rng, production: boolean): void {
  if (production && rng.kind !== "crypto") throw new Error("production requires cryptographically secure randomness");
}
