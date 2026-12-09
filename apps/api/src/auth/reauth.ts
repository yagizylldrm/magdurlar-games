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
 * The account ceiling is a fixed window that expires by itself (never an indefinite lock-out). It is cleared by
 * a correct password, and by a successful sign-in with the password (`clearAccount`), so the owner always has a
 * way back that an attacker without the password does not.
 */
export class Reauthenticator {
  constructor(
    private readonly auth: Auth,
    private readonly sessionAttempts: AttemptLimiter,
    private readonly accountAttempts: AttemptLimiter,
  ) {}

  async guard<T>(who: { userId: string; sessionId: string }, check: () => Promise<T>): Promise<T> {
    // Session first: a session already over its own limit does not use up the account's budget.
    if (!(await this.sessionAttempts.reserve(who.sessionId)) || !(await this.accountAttempts.reserve(who.userId))) {
      throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
    }
    try {
      const result = await check();
      // The action has already happened: an unreachable counter store must not turn it into a failure.
      await Promise.all([this.sessionAttempts.reset(who.sessionId), this.accountAttempts.reset(who.userId)]).catch(
        () => undefined,
      );
      return result;
    } catch (error) {
      if (error instanceof APIError) throw new DomainError("INVALID_CREDENTIALS", "Mevcut şifre hatalı.");
      throw error;
    }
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
