/**
 * The signed-in user's own account: sessions, username, export and deletion. Every query is scoped to the
 * session's user id; no route accepts another user's id.
 */
import type { PrismaClient } from "@magdurlar/database";
import {
  ChangeUsernameSchema,
  DeleteAccountSchema,
  type DeletionPreview,
  type MeResponse,
  normalizeUsername,
  PRIVACY_CONTACT,
  ReauthSchema,
  type SessionListItem,
} from "@magdurlar/shared";
import { APIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import type { Reauthenticator } from "../auth/reauth.ts";
import { getAuthContext, type SessionResolver } from "../auth/session.ts";
import { endSessionRows } from "../auth/session-rows.ts";
import type { Env } from "../env.ts";
import { DomainError, parseOrThrow } from "../errors.ts";
import { createSameOriginGuard } from "../http/origin.ts";
import type { KeyedQueue } from "../infra/keyed-queue.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { AccountLifecycle } from "../privacy/account-lifecycle.ts";
import { buildAccountExport } from "../privacy/export.ts";
import { type Realtime, userChannel } from "../realtime/server.ts";

export interface AccountRouteDeps {
  env: Env;
  auth: Auth;
  prisma: PrismaClient;
  sessions: SessionResolver;
  reauth: Reauthenticator;
  credentials: KeyedQueue;
  realtime: Realtime;
  accounts: AccountLifecycle;
  exportAttempts: AttemptLimiter;
  usernameChanges: AttemptLimiter;
  onProfileUpdated: (userId: string) => Promise<void>;
  /** Drops the sign-in counters and remembered addresses of a username the account no longer holds. */
  forgetUsername?: (username: string) => Promise<void>;
}

const SessionParams = z.strictObject({ id: z.string().min(1).max(128) });
const limit = (max: number) => ({ rateLimit: { max, timeWindow: "10 minutes" } });

export function registerAccountRoutes(app: FastifyInstance, deps: AccountRouteDeps): void {
  const { env, auth, prisma, sessions, reauth, realtime, accounts } = deps;
  const sameOrigin = createSameOriginGuard(env.PUBLIC_ORIGIN);
  const authed = [sessions.requireSession];
  const mutation = [sameOrigin, sessions.requireSession];

  /**
   * Runs in the account's credential queue (with sign-in and password change), and only on behalf of a session
   * that is still valid, so two devices cannot sign each other out.
   */
  function revoke(userId: string, currentSessionId: string, which: { id: string } | { except: string }) {
    return deps.credentials.run(userId, async () => {
      if (!(await sessions.currentExpiry(currentSessionId))) {
        throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
      }
      const ended = await prisma.$transaction((tx) => endSessionRows(tx, userId, which), {
        isolationLevel: "ReadCommitted",
      });
      for (const id of ended) realtime.endSession(id, "signed_out");
    });
  }

  app.get("/api/me/sessions", { preHandler: authed }, async (request): Promise<{ sessions: SessionListItem[] }> => {
    const ctx = getAuthContext(request);
    const rows = await prisma.session.findMany({
      where: { userId: ctx.userId, expiresAt: { gt: new Date() } },
      orderBy: { updatedAt: "desc" },
      take: 100,
      // Never the token.
      select: { id: true, createdAt: true, updatedAt: true, expiresAt: true, userAgent: true, ipAddress: true },
    });
    return {
      sessions: rows.map((r) => ({
        id: r.id,
        current: r.id === ctx.sessionId,
        createdAt: r.createdAt.toISOString(),
        lastRefreshedAt: r.updatedAt.toISOString(),
        expiresAt: r.expiresAt.toISOString(),
        userAgent: r.userAgent || null,
        ipAddress: r.ipAddress || null,
      })),
    };
  });

  app.delete("/api/me/sessions/:id", { preHandler: mutation }, async (request, reply) => {
    const ctx = getAuthContext(request);
    const { id } = parseOrThrow(SessionParams, request.params);
    if (id === ctx.sessionId) throw new DomainError("VALIDATION_ERROR", "Bu oturum için çıkış yapın.");
    // Same answer whether or not the id exists or belongs to somebody else.
    await revoke(ctx.userId, ctx.sessionId, { id });
    return reply.status(204).send();
  });

  app.post("/api/me/sessions/revoke-others", { preHandler: mutation }, async (request, reply) => {
    const ctx = getAuthContext(request);
    await revoke(ctx.userId, ctx.sessionId, { except: ctx.sessionId });
    return reply.status(204).send();
  });

  app.post(
    "/api/me/username",
    { preHandler: mutation, config: limit(10) },
    async (request): Promise<{ user: MeResponse }> => {
      const ctx = getAuthContext(request);
      const input = parseOrThrow(ChangeUsernameSchema, request.body);
      await reauth.verify(request, ctx, input.password);
      if (input.username === ctx.user.username) return { user: ctx.user };
      // Counted after the password check: "taken" reveals that a name exists, so tries are scarce.
      const withinNameLimit = await deps.usernameChanges.reserve(ctx.userId);
      if (!(await sessions.currentExpiry(ctx.sessionId))) {
        await deps.usernameChanges.reset(ctx.userId).catch(() => undefined);
        throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
      }
      if (!withinNameLimit) {
        throw new DomainError("RATE_LIMITED", "Kullanıcı adı denemesi sınırına ulaştın. Yarın tekrar dene.", {
          limit: "username_change",
        });
      }
      const unavailable = new DomainError("USERNAME_TAKEN", "Bu kullanıcı adı kullanılamıyor.");
      try {
        await deps.credentials.run(ctx.userId, () =>
          auth.api.updateUser({
            body: { username: input.username, displayUsername: input.username },
            headers: fromNodeHeaders(request.headers),
          }),
        );
      } catch (error) {
        // A concurrent claim surfaces as the database's unique violation instead of the plugin's check.
        if (error instanceof APIError || (error as { code?: string }).code === "P2002") throw unavailable;
        throw error;
      }
      // The old name's remembered addresses must not become a head start for whoever claims that name next.
      await deps.forgetUsername?.(ctx.user.username).catch(() => undefined);
      await deps.onProfileUpdated(ctx.userId);
      return { user: { ...ctx.user, username: input.username } };
    },
  );

  app.post("/api/me/export", { preHandler: mutation, config: limit(10) }, async (request, reply) => {
    const ctx = getAuthContext(request);
    const input = parseOrThrow(ReauthSchema, request.body);
    await reauth.verify(request, ctx, input.password);
    const withinExportLimit = await deps.exportAttempts.reserve(ctx.userId);
    // Counted first, looked up second (see Reauthenticator.guard): no counter outlives an erased account.
    if (!(await sessions.currentExpiry(ctx.sessionId))) {
      await deps.exportAttempts.reset(ctx.userId).catch(() => undefined);
      throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
    }
    if (!withinExportLimit) {
      throw new DomainError("RATE_LIMITED", "Saatte en fazla 3 kez indirebilirsin. Daha sonra tekrar dene.", {
        limit: "export",
      });
    }
    const data = await buildAccountExport(prisma, ctx.userId, ctx.sessionId);
    // Revoked (or the password changed) while the file was being built: release nothing.
    if (!(await sessions.currentExpiry(ctx.sessionId))) {
      throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
    }
    // Built in memory for this response only: no file and no download link exist afterwards.
    reply.header("content-disposition", 'attachment; filename="magdurlar-verilerim.json"');
    return data;
  });

  app.get("/api/me/deletion-preview", { preHandler: authed }, async (request): Promise<DeletionPreview> => {
    const { userId } = getAuthContext(request);
    const seat = await prisma.roomMember.findUnique({
      where: { userId },
      select: {
        room: { select: { name: true, status: true, ownerId: true, _count: { select: { members: true } } } },
      },
    });
    return {
      room: seat
        ? {
            name: seat.room.name,
            inGame: seat.room.status === "IN_GAME",
            isOwner: seat.room.ownerId === userId,
            otherPlayers: seat.room._count.members - 1,
          }
        : null,
    };
  });

  app.post("/api/me/delete", { preHandler: mutation, config: limit(10) }, async (request, reply) => {
    const ctx = getAuthContext(request);
    const input = parseOrThrow(DeleteAccountSchema, request.body);
    if (normalizeUsername(input.confirmation) !== ctx.user.username) {
      throw new DomainError("VALIDATION_ERROR", "Onay için kullanıcı adını aynen yaz.");
    }
    await reauth.verify(request, ctx, input.password);
    // Taken now: afterwards the session it identifies no longer exists.
    const cleared = await auth.api
      .signOut({ headers: new Headers(), returnHeaders: true })
      .then((r) => r.headers.getSetCookie());

    let status: Awaited<ReturnType<AccountLifecycle["deleteAccount"]>>;
    try {
      status = await accounts.deleteAccount(ctx.userId, { sessionId: ctx.sessionId });
    } catch (error) {
      request.log.error({ err: error }, "account deletion failed");
      // The commit may have happened even though an error came back: ask the database before answering.
      const still = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true } }).catch(() => "?");
      if (still !== null) {
        throw new DomainError(
          "DELETION_FAILED",
          still === "?"
            ? `Silme sonucu doğrulanamadı. Tekrar giriş yapmayı dene; sorun sürerse ${PRIVACY_CONTACT} adresine yaz.`
            : "Hesabın silinemedi; hiçbir verin silinmedi. Biraz sonra tekrar dene.",
        );
      }
      realtime.io.in(userChannel(ctx.userId)).disconnectSockets();
      status = "deleted";
    }
    if (status === "revoked") throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
    if (status === "held") {
      // Deliberately silent about the reason: it can concern somebody else.
      throw new DomainError(
        "DELETION_RESTRICTED",
        `Hesabın şu anda otomatik olarak silinemiyor; hiçbir verin silinmedi. Talebini ${PRIVACY_CONTACT} adresine ilet.`,
      );
    }
    if (cleared.length > 0) reply.header("set-cookie", cleared);
    return { status: "deleted" as const };
  });
}
