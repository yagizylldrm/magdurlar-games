import { createHmac } from "node:crypto";
import { ipScope } from "../infra/ip-scope.ts";
import type { Redis } from "../infra/redis.ts";

/**
 * Layered sign-in throttling (docs/phase6/SECURITY-HARDENING.md has the threat model and the trade-offs).
 *
 * Every attempt is counted before the password is checked, against four scopes:
 *
 *  - source:  attempts from one address (its /64 for IPv6), whatever the account. Stops one machine from
 *             trying many accounts. Never refunded, so an attacker's own valid account cannot top it up.
 *  - pair:    attempts from one address at one account. Stops one machine from hammering one account, and
 *             is the only scope a stranger can use up for somebody else's account, from their own address only.
 *  - account: attempts at one account from anywhere. Slows a distributed guess. Once over its ceiling it
 *             refuses only addresses that have never signed in to this account; an address that has (within
 *             30 days) still gets its own pair budget, so the owner is not locked out by strangers.
 *
 * All keys are HMACs of the normalised name and the address scope, so Redis never holds a raw name or address.
 * Every key carries a TTL (fixed windows that end by themselves; nothing is a permanent lock). Names that do
 * not exist are counted exactly like names that do, and the answer is the same, so limits reveal nothing.
 * A correct password clears the pair and account counters of that name and remembers the address.
 */
export const LOGIN_LIMITS = {
  /** Attempts per source address per window. */
  source: { max: 40, windowSec: 15 * 60 },
  /** Attempts per source address at one account per window. */
  pair: { max: 5, windowSec: 15 * 60 },
  /** Attempts at one account from all addresses per window, before unknown addresses are refused. */
  account: { max: 30, windowSec: 60 * 60 },
  /** Addresses remembered per account, and for how long. */
  known: { max: 20, ttlSec: 30 * 24 * 60 * 60 },
} as const;

export type LoginVerdict = "allowed" | "source" | "pair" | "account";

export class LoginGuard {
  private readonly key: Buffer;

  constructor(
    private readonly redis: Redis,
    secret: string,
    private readonly clock: () => number = Date.now,
  ) {
    this.key = createHmac("sha256", secret).update("magdurlar:login-guard:v1").digest();
  }

  private id(scope: string, value: string): string {
    return createHmac("sha256", this.key).update(`${scope}\0${value}`).digest("hex").slice(0, 32);
  }

  private keys(username: string, ip: string | undefined) {
    const scope = ipScope(ip);
    const account = this.id("account", username);
    const source = this.id("source", scope);
    return {
      source: `rl:login-src:${source}`,
      pair: `rl:login-pair:${this.id("pair", `${username}\0${scope}`)}`,
      account: `rl:login-acct:${account}`,
      known: `rl:login-known:${account}`,
      knownMember: source,
    };
  }

  /**
   * Count one attempt and say whether it may proceed. Throws when Redis is unavailable (fail closed).
   * The account counter only counts attempts that got past the address limits, i.e. that reach password
   * verification: otherwise one address could push the account over its ceiling with requests that are
   * refused anyway, and keep the owner out of every unfamiliar network.
   */
  async admit(username: string, ip: string | undefined): Promise<LoginVerdict> {
    const k = this.keys(username, ip);
    const { source, pair, account } = LOGIN_LIMITS;
    const count = (result: Array<[Error | null, unknown]> | null, i: number) => {
      const value = result?.[i]?.[1];
      if (typeof value !== "number") throw new Error("login limiter unavailable");
      return value;
    };
    // The source counter first: a request refused for its address creates no per-username key, so addresses of
    // one /64 rotating through usernames cannot grow Redis beyond the source ceiling.
    const bySource = await this.redis.multi().incr(k.source).expire(k.source, source.windowSec, "NX").exec();
    if (count(bySource, 0) > source.max) return "source";
    const first = await this.redis
      .multi()
      .incr(k.pair)
      .expire(k.pair, pair.windowSec, "NX")
      .zscore(k.known, k.knownMember)
      .exec();
    if (count(first, 0) > pair.max) return "pair";
    const second = await this.redis.multi().incr(k.account).expire(k.account, account.windowSec, "NX").exec();
    const knownUntil = first?.[2]?.[1];
    if (count(second, 0) > account.max && !(typeof knownUntil === "string" && Number(knownUntil) > this.clock())) {
      return "account";
    }
    return "allowed";
  }

  /** A correct password: the owner's counters start again and this address becomes a known one. */
  async succeeded(username: string, ip: string | undefined): Promise<void> {
    const k = this.keys(username, ip);
    const now = this.clock();
    await this.redis
      .multi()
      .del(k.pair, k.account)
      .zadd(k.known, now + LOGIN_LIMITS.known.ttlSec * 1000, k.knownMember)
      .zremrangebyscore(k.known, "-inf", now)
      .zremrangebyrank(k.known, 0, -(LOGIN_LIMITS.known.max + 1))
      .expire(k.known, LOGIN_LIMITS.known.ttlSec)
      .exec();
  }

  /** Account erased: nothing about it stays, apart from counters that end within the hour. */
  async forget(username: string): Promise<void> {
    const account = this.id("account", username);
    await this.redis.del(`rl:login-acct:${account}`, `rl:login-known:${account}`);
  }
}
