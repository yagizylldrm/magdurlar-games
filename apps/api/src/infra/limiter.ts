import type { Redis } from "./redis.ts";

/** Fixed-window counter in Redis, used for per-username login throttling. */
export class FailureLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
    private readonly limit: number,
    private readonly windowSec: number,
  ) {}

  private key(id: string): string {
    return `${this.prefix}${id}`;
  }

  async isBlocked(id: string): Promise<boolean> {
    const count = Number((await this.redis.get(this.key(id))) ?? 0);
    return count >= this.limit;
  }

  async recordFailure(id: string): Promise<void> {
    const key = this.key(id);
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, this.windowSec);
  }

  async reset(id: string): Promise<void> {
    await this.redis.del(this.key(id));
  }
}
