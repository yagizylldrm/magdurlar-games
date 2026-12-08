import { APIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { Auth } from "./auth.ts";

/**
 * Password confirmation for sensitive actions. Attempts are counted per session: a stolen cookie gets few
 * guesses from any number of addresses, and cannot lock the owner (who signs in anew) out of changing the
 * password. A correct password clears the count.
 */
export class Reauthenticator {
  constructor(
    private readonly auth: Auth,
    private readonly attempts: AttemptLimiter,
  ) {}

  async guard<T>(sessionId: string, check: () => Promise<T>): Promise<T> {
    if (!(await this.attempts.reserve(sessionId))) {
      throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
    }
    try {
      const result = await check();
      // The action has already happened: an unreachable counter store must not turn it into a failure.
      await this.attempts.reset(sessionId).catch(() => undefined);
      return result;
    } catch (error) {
      if (error instanceof APIError) throw new DomainError("INVALID_CREDENTIALS", "Mevcut şifre hatalı.");
      throw error;
    }
  }

  async verify(request: FastifyRequest, sessionId: string, password: string): Promise<void> {
    await this.guard(sessionId, () =>
      this.auth.api.verifyPassword({ body: { password }, headers: fromNodeHeaders(request.headers) }),
    );
  }
}
