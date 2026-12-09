import type { PrismaClient } from "@magdurlar/database";
import type { ClientToServerEvents, ServerToClientEvents } from "@magdurlar/shared";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { Server, type Socket } from "socket.io";
import type { SessionResolver } from "../auth/session.ts";
import type { Env } from "../env.ts";
import type { ActivityTracker } from "../privacy/activity.ts";
import { isAllowedSocketOrigin } from "./origin.ts";

export interface SocketData {
  userId: string;
  sessionId: string;
  /** Epoch ms; refreshed by the revalidation sweep. */
  sessionExpiresAt: number;
}

export type IoServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export const userChannel = (userId: string) => `user:${userId}`;
export const sessionChannel = (sessionId: string) => `session:${sessionId}`;

export interface RealtimeDeps {
  app: FastifyInstance;
  env: Env;
  prisma: PrismaClient;
  sessions: SessionResolver;
  activity: ActivityTracker;
  log: FastifyBaseLogger;
  /** Session revalidation interval (ms). */
  revalidateIntervalMs?: number;
  /** False while the API is in maintenance: new connections are refused. */
  accepting?: () => boolean;
}

export interface Realtime {
  io: IoServer;
  /** Register per-connection handlers (lobby, game). */
  onConnection(handler: (socket: AppSocket) => void): void;
  /** Disconnect every socket bound to a session (sign-out, revocation). */
  endSession(sessionId: string, reason: "signed_out" | "expired"): void;
  /** Re-check the sessions of one user's sockets (after password change), optionally leaving one session alone. */
  revalidateUser(userId: string, options?: { except?: string }): Promise<void>;
  /**
   * A session about to be replaced: until the returned function is called, nothing ends its sockets for the
   * client (its data and actions are still refused). Called with true, their transport is dropped and the
   * client reconnects with the new cookie.
   */
  beginRotation(sessionId: string): (rotated: boolean) => void;
  /** Re-check all connected sockets' sessions. */
  revalidateAll(): Promise<void>;
  isUserOnline(userId: string): boolean;
  /**
   * Emit private data (e.g. a player's hand) only to the user's sockets whose session is still valid
   * in Postgres at send time; sockets with a revoked or expired session are disconnected instead.
   */
  emitPrivate<E extends keyof ServerToClientEvents>(
    userId: string,
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ): Promise<void>;
  /**
   * Send an acknowledgment that carries private data only if the socket's session is still valid in
   * Postgres. The row is held under FOR SHARE while `send` runs (synchronously), so a concurrent
   * sign-out is ordered strictly before or after it. Returns false (and sends nothing) otherwise.
   */
  replyPrivately(socket: AppSocket, send: () => void): Promise<boolean>;
  close(): Promise<void>;
}

export function createRealtime(deps: RealtimeDeps): Realtime {
  const { app, env, prisma, sessions, log } = deps;
  const handlers: ((socket: AppSocket) => void)[] = [];

  const io: IoServer = new Server(app.server, {
    path: "/socket.io/",
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    allowRequest: (req, callback) => {
      callback(null, (deps.accepting?.() ?? true) && isAllowedSocketOrigin(req.headers, env.PUBLIC_ORIGIN));
    },
  });

  io.use(async (socket, next) => {
    try {
      const resolved = await sessions.resolve(socket.request.headers, { refresh: false });
      const ctx = resolved?.ctx;
      if (!ctx) {
        const error = new Error("UNAUTHENTICATED") as Error & { data?: unknown };
        error.data = { code: "UNAUTHENTICATED" };
        return next(error);
      }
      socket.data.userId = ctx.userId;
      socket.data.sessionId = ctx.sessionId;
      socket.data.sessionExpiresAt = ctx.expiresAt.getTime();
      void deps.activity.touch(ctx.userId);
      next();
    } catch (error) {
      log.error({ err: error }, "socket auth failed");
      next(new Error("INTERNAL"));
    }
  });

  io.on("connection", (socket) => {
    void socket.join([userChannel(socket.data.userId), sessionChannel(socket.data.sessionId)]);
    for (const handler of handlers) handler(socket);
    // A revocation between the handshake check and joining the session channel would miss this socket.
    sessions
      .currentExpiry(socket.data.sessionId)
      .then((expiresAt) => {
        if (!expiresAt) endSession(socket.data.sessionId, "expired");
      })
      .catch((error: unknown) => log.error({ err: error }, "socket session check failed"));
  });

  const rotating = new Set<string>();

  function endSession(sessionId: string, reason: "signed_out" | "expired"): void {
    if (rotating.has(sessionId)) return;
    const channel = sessionChannel(sessionId);
    io.to(channel).emit("session:ended", { reason });
    io.in(channel).disconnectSockets();
  }

  async function revalidate(sockets: Iterable<AppSocket>): Promise<void> {
    const bySession = new Map<string, AppSocket[]>();
    for (const socket of sockets) {
      const list = bySession.get(socket.data.sessionId) ?? [];
      list.push(socket);
      bySession.set(socket.data.sessionId, list);
    }
    if (bySession.size === 0) return;
    const rows = await prisma.session.findMany({
      where: { id: { in: [...bySession.keys()] } },
      select: { id: true, expiresAt: true },
    });
    const valid = new Map(rows.map((r) => [r.id, r.expiresAt.getTime()]));
    const now = Date.now();
    for (const [sessionId, list] of bySession) {
      const expiresAt = valid.get(sessionId);
      if (expiresAt === undefined || expiresAt <= now) {
        endSession(sessionId, "expired");
      } else {
        for (const socket of list) socket.data.sessionExpiresAt = expiresAt;
      }
    }
  }

  const interval = setInterval(() => {
    revalidate(io.of("/").sockets.values()).catch((error: unknown) =>
      log.error({ err: error }, "session sweep failed"),
    );
  }, deps.revalidateIntervalMs ?? 60_000);
  interval.unref();

  return {
    io,
    onConnection(handler) {
      handlers.push(handler);
    },
    endSession,
    async revalidateUser(userId, options = {}) {
      const sockets = await io.in(userChannel(userId)).fetchSockets();
      const ids = new Set(sockets.map((s) => s.id));
      await revalidate(
        [...io.of("/").sockets.values()].filter((s) => ids.has(s.id) && s.data.sessionId !== options.except),
      );
    },
    beginRotation(sessionId) {
      rotating.add(sessionId);
      const finish = (rotated: boolean) => {
        clearTimeout(timer);
        if (!rotating.delete(sessionId) || !rotated) return;
        for (const socket of io.of("/").sockets.values()) {
          if (socket.data.sessionId === sessionId) socket.conn.close();
        }
      };
      // Whatever happens to the request, the suppression ends.
      const timer = setTimeout(() => finish(true), 60_000);
      timer.unref();
      return finish;
    },
    revalidateAll: () => revalidate(io.of("/").sockets.values()),
    isUserOnline(userId) {
      return (io.of("/").adapter.rooms.get(userChannel(userId))?.size ?? 0) > 0;
    },
    async emitPrivate(userId, event, ...args) {
      const ids = io.of("/").adapter.rooms.get(userChannel(userId));
      if (!ids) return;
      const recipients = [...ids].flatMap((id) => {
        const socket = io.of("/").sockets.get(id);
        return socket ? [socket] : [];
      });
      if (recipients.length === 0) return;
      const sessionIds = [...new Set(recipients.map((s) => s.data.sessionId))];
      const ended = new Set<string>();
      // Authoritative check in Postgres. FOR SHARE holds the session rows until the (synchronous)
      // emits are queued, so a concurrent sign-out/revocation is ordered strictly before or after.
      await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string; expiresAt: Date }[]>`
          SELECT "id", "expiresAt" FROM "session" WHERE "id" = ANY(${sessionIds}) FOR SHARE`;
        const valid = new Map(rows.map((r) => [r.id, r.expiresAt.getTime()]));
        const now = Date.now();
        for (const socket of recipients) {
          const expiresAt = valid.get(socket.data.sessionId);
          if (expiresAt === undefined || expiresAt <= now) {
            ended.add(socket.data.sessionId);
            continue;
          }
          socket.data.sessionExpiresAt = expiresAt;
          if (socket.connected) socket.emit(event, ...args);
        }
      });
      for (const sessionId of ended) endSession(sessionId, "expired");
    },
    async replyPrivately(socket, send) {
      const sessionId = socket.data.sessionId;
      return prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ expiresAt: Date }[]>`
          SELECT "expiresAt" FROM "session" WHERE "id" = ${sessionId} FOR SHARE`;
        const expiresAt = row?.expiresAt.getTime();
        if (expiresAt === undefined || expiresAt <= Date.now()) return false;
        socket.data.sessionExpiresAt = expiresAt;
        send();
        return true;
      });
    },
    async close() {
      clearInterval(interval);
      // No explicit disconnectSockets(): it sends a server-initiated disconnect, which the browser treats as final
      // (no retry). io.close() drops the transport instead, so open tabs reconnect to the restarted API.
      // io.close() also closes the shared HTTP server; Fastify closes it afterwards and tolerates that.
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
