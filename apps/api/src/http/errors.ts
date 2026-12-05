import type { FastifyError, FastifyInstance } from "fastify";
import { DomainError } from "../errors.ts";

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | DomainError, request, reply) => {
    if (error instanceof DomainError) {
      return reply.status(error.statusCode).send({ error: error.toPayload() });
    }
    const status = typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status === 429) {
      return reply.status(429).send({ error: { code: "RATE_LIMITED", message: "Çok fazla istek. Biraz bekleyin." } });
    }
    if (status >= 400 && status < 500) {
      // Fastify-level client errors: bad JSON, wrong content type, body too large.
      return reply.status(status).send({ error: { code: "VALIDATION_ERROR", message: "Geçersiz istek." } });
    }
    request.log.error({ err: error }, "unhandled error");
    return reply.status(500).send({ error: { code: "INTERNAL", message: "Beklenmeyen bir hata oluştu." } });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Bulunamadı." } });
  });
}
