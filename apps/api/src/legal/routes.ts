import { AcceptTermsSchema, type LegalStatus, type OperatorResponse, toPublicOperator } from "@magdurlar/shared";
import type { FastifyInstance } from "fastify";
import type { SessionResolver } from "../auth/session.ts";
import { getAuthContext } from "../auth/session.ts";
import type { Env } from "../env.ts";
import { parseOrThrow } from "../errors.ts";
import { createSameOriginGuard } from "../http/origin.ts";
import type { LegalService } from "./service.ts";

export function registerLegalRoutes(
  app: FastifyInstance,
  deps: { env: Env; sessions: SessionResolver; legal: LegalService },
): void {
  const { env, sessions, legal } = deps;
  const sameOrigin = createSameOriginGuard(env.PUBLIC_ORIGIN);

  /** Public: the notices have to show who is responsible, also while registration is closed. */
  app.get(
    "/api/legal/operator",
    async (): Promise<OperatorResponse> => ({
      operator: env.LEGAL.operator ? toPublicOperator(env.LEGAL.operator) : null,
    }),
  );

  app.get("/api/me/legal", { preHandler: [sessions.requireSession] }, async (request): Promise<LegalStatus> => {
    return legal.status(getAuthContext(request).userId);
  });

  app.post(
    "/api/me/legal/accept",
    {
      preHandler: [sameOrigin, sessions.requireSession],
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (request): Promise<LegalStatus> => {
      const input = parseOrThrow(AcceptTermsSchema, request.body);
      return legal.accept(getAuthContext(request).userId, input);
    },
  );
}
