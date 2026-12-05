import { ackError, ackOk, type ClientToServerEvents } from "@magdurlar/shared";
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import { DomainError, parseOrThrow } from "../errors.ts";
import type { TokenBuckets } from "../infra/token-bucket.ts";
import type { AppSocket, Realtime } from "./server.ts";

export interface EventContext {
  socket: AppSocket;
  /** Server-derived identity: always from the authenticated session, never from the payload. */
  userId: string;
}

type Listener = (payload: unknown, ack: unknown) => void;

export function createEventBinder(deps: { realtime: Realtime; buckets: TokenBuckets; log: FastifyBaseLogger }) {
  return function bind<S extends z.ZodType, R>(
    socket: AppSocket,
    event: keyof ClientToServerEvents,
    schema: S,
    handler: (input: z.output<S>, ctx: EventContext) => Promise<R>,
  ): void {
    const listener: Listener = (payload, ack) => {
      // Every client event must carry an acknowledgment callback; ignore malformed emits.
      if (typeof ack !== "function") return;
      const respond = ack as (response: unknown) => void;
      const { userId, sessionId, sessionExpiresAt } = socket.data;
      void (async () => {
        try {
          if (Date.now() >= sessionExpiresAt) {
            deps.realtime.endSession(sessionId, "expired");
            throw new DomainError("UNAUTHENTICATED", "Oturum süresi doldu.");
          }
          if (!deps.buckets.take(userId)) throw new DomainError("RATE_LIMITED", "Çok hızlı. Biraz yavaşlayın.");
          const input = parseOrThrow(schema, payload);
          respond(ackOk(await handler(input, { socket, userId })));
        } catch (error) {
          if (error instanceof DomainError) {
            respond(ackError(error.code, error.message, error.details));
          } else {
            deps.log.error({ err: error, event }, "socket event failed");
            respond(ackError("INTERNAL", "Beklenmeyen bir hata oluştu."));
          }
        }
      })();
    };
    (socket as unknown as { on(event: string, listener: Listener): void }).on(event, listener);
  };
}

export type EventBinder = ReturnType<typeof createEventBinder>;
