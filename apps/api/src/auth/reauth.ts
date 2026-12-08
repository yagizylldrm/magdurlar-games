import { APIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { Auth } from "./auth.ts";

/**
 * Password confirmation for sensitive actions. Attempts are counted per account, so a stolen session cannot
 * guess the password from many addresses; a correct password clears the count.
 */
export class Reauthenticator {
  constructor(
    private readonly auth: Auth,
    private readonly attempts: AttemptLimiter,
  ) {}

  async guard<T>(userId: string, check: () => Promise<T>): Promise<T> {
    if (!(await this.attempts.reserve(userId))) {
      throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
    }
    try {
      const result = await check();
      await this.attempts.reset(userId);
      return result;
    } catch (error) {
      if (error instanceof APIError) throw new DomainError("INVALID_CREDENTIALS", "Mevcut şifre hatalı.");
      throw error;
    }
  }

  async verify(request: FastifyRequest, userId: string, password: string): Promise<void> {
    await this.guard(userId, () =>
      this.auth.api.verifyPassword({ body: { password }, headers: fromNodeHeaders(request.headers) }),
    );
  }
}
