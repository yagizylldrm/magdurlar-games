import { ackError, ackOk, type ClientToServerEvents } from "@magdurlar/shared";
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import type { SessionResolver } from "../auth/session.ts";
import { DomainError, parseOrThrow } from "../errors.ts";
import type { TokenBuckets } from "../infra/token-bucket.ts";
import type { ActivityTracker } from "../privacy/activity.ts";
import type { AppSocket, Realtime } from "./server.ts";

export interface EventContext {
  socket: AppSocket;
  /** Server-derived identity: always from the authenticated session, never from the payload. */
  userId: string;
}

type Listener = (payload: unknown, ack: unknown) => void;

export function createEventBinder(deps: {
  realtime: Realtime;
  sessions: SessionResolver;
  activity: ActivityTracker;
  buckets: TokenBuckets;
  log: FastifyBaseLogger;
}) {
  return function bind<S extends z.ZodType, R>(
    socket: AppSocket,
    event: keyof ClientToServerEvents,
    schema: S,
    handler: (input: z.output<S>, ctx: EventContext) => Promise<R>,
    options: { privateReply?: boolean } = {},
  ): void {
    const listener: Listener = (payload, ack) => {
      // Every client event must carry an acknowledgment callback; ignore malformed emits.
      if (typeof ack !== "function") return;
      const respond = ack as (response: unknown) => void;
      const { userId, sessionId } = socket.data;
      void (async () => {
        try {
          if (!deps.buckets.take(userId)) throw new DomainError("RATE_LIMITED", "Çok hızlı. Biraz yavaşlayın.");
          // Revocation is checked against Postgres before every event, so a revoked session cannot act.
          const expiresAt = await deps.sessions.currentExpiry(sessionId);
          if (!expiresAt) {
            // Answer first, then drop the session's sockets (an ack sent after disconnect would be lost).
            respond(ackError("UNAUTHENTICATED", "Oturum sona erdi."));
            deps.realtime.endSession(sessionId, "expired");
            return;
          }
          socket.data.sessionExpiresAt = expiresAt.getTime();
          void deps.activity.touch(userId);
          const input = parseOrThrow(schema, payload);
          const result = await handler(input, { socket, userId });
          if (!options.privateReply) return respond(ackOk(result));
          // Private data (e.g. a hand): re-check the session under lock, since it may have been revoked
          // while the handler ran.
          if (!(await deps.realtime.replyPrivately(socket, () => respond(ackOk(result))))) {
            respond(ackError("UNAUTHENTICATED", "Oturum sona erdi."));
            deps.realtime.endSession(sessionId, "expired");
          }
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
