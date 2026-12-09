import { APIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { Auth } from "./auth.ts";

/**
 * Password confirmation for sensitive actions, limited twice.
 *
 * Per session (few attempts, short window): a stolen cookie gets few guesses and cannot lock the owner out.
 * Per account (more attempts, longer window): guesses spread over many sessions of one account still add up, so
 * holding several sessions does not multiply them. Both counters are keyed by opaque ids, never by anything
 * derived from a password.
 *
 * Per session over an hour (8 attempts): one stolen cookie can use up only 8 of the account's 20, so it cannot
 * exhaust the budget the owner's other sessions need; it takes three sessions to do that.
 *
 * The account ceiling is a fixed window that expires by itself (never an indefinite lock-out). It is cleared by
 * a correct password, and by a successful sign-in with the password (`clearAccount`), so the owner always has a
 * way back that an attacker without the password does not.
 */
export class Reauthenticator {
  constructor(
    private readonly auth: Auth,
    private readonly sessionAttempts: AttemptLimiter,
    private readonly accountAttempts: AttemptLimiter,
    /** Per session over a longer window, so one stolen cookie can never use up the account's whole budget. */
    private readonly sessionHourAttempts: AttemptLimiter,
    /** False once the session is gone (revoked or its account erased); counters made for it are then removed. */
    private readonly sessionAlive: (sessionId: string) => Promise<boolean>,
  ) {}

  async guard<T>(who: { userId: string; sessionId: string }, check: () => Promise<T>): Promise<T> {
    // Session first: a session already over its own limits does not use up the account's budget.
    const within =
      (await this.sessionAttempts.reserve(who.sessionId)) &&
      (await this.sessionHourAttempts.reserve(who.sessionId)) &&
      (await this.accountAttempts.reserve(who.userId));
    // Counted first, looked up second: an erasure that commits after this lookup also clears these counters,
    // and one that committed before it is caught here, so a request racing a deletion leaves no key behind.
    if (!(await this.sessionAlive(who.sessionId))) {
      await this.clear(who).catch(() => undefined);
      throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
    }
    if (!within) throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
    try {
      const result = await check();
      // The action has already happened: an unreachable counter store must not turn it into a failure.
      await this.clear(who).catch(() => undefined);
      return result;
    } catch (error) {
      if (error instanceof APIError) throw new DomainError("INVALID_CREDENTIALS", "Mevcut şifre hatalı.");
      throw error;
    }
  }

  private clear(who: { userId: string; sessionId: string }): Promise<unknown> {
    return Promise.all([
      this.sessionAttempts.reset(who.sessionId),
      this.sessionHourAttempts.reset(who.sessionId),
      this.accountAttempts.reset(who.userId),
    ]);
  }

  async verify(request: FastifyRequest, who: { userId: string; sessionId: string }, password: string): Promise<void> {
    await this.guard(who, () =>
      this.auth.api.verifyPassword({ body: { password }, headers: fromNodeHeaders(request.headers) }),
    );
  }

  /** A successful password sign-in proves knowledge of the password: the account counter starts again. */
  async clearAccount(userId: string): Promise<void> {
    await this.accountAttempts.reset(userId).catch(() => undefined);
  }
}
