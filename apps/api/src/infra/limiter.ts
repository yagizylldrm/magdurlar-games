import type { Redis } from "./redis.ts";

/**
 * Per-identifier attempt limiter (login throttling). Each attempt is reserved atomically
 * (INCR + EXPIRE NX in one MULTI) before the password is checked, so concurrent attempts
 * cannot slip past the limit and counters always carry a TTL. A successful login resets it.
 */
export class AttemptLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
    private readonly limit: number,
    private readonly windowSec: number,
  ) {}

  /** Reserve one attempt. Returns false when the identifier is over its limit. */
  async reserve(id: string): Promise<boolean> {
    const key = `${this.prefix}${id}`;
    const result = await this.redis.multi().incr(key).expire(key, this.windowSec, "NX").exec();
    const count = result?.[0]?.[1];
    if (typeof count !== "number") throw new Error("attempt limiter unavailable");
    return count <= this.limit;
  }

  async reset(id: string): Promise<void> {
    await this.redis.del(`${this.prefix}${id}`);
  }
}
