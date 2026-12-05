import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";

/** CSRF defence for state-changing routes: the browser-supplied Origin must be our public origin. */
export function createSameOriginGuard(publicOrigin: string) {
  return async function requireSameOrigin(request: FastifyRequest): Promise<void> {
    if (request.headers.origin !== publicOrigin) {
      throw new DomainError("FORBIDDEN", "İstek kaynağı reddedildi.");
    }
  };
}
