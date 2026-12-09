import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@magdurlar/database";
import {
  ChangePasswordSchema,
  LoginSchema,
  type MeResponse,
  type PublicConfig,
  RegisterSchema,
  UpdateProfileSchema,
} from "@magdurlar/shared";
import { APIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Env } from "../env.ts";
import { DomainError, parseOrThrow } from "../errors.ts";
import { createSameOriginGuard } from "../http/origin.ts";
import type { KeyedQueue } from "../infra/keyed-queue.ts";
import type { LegalService } from "../legal/service.ts";
import type { ActivityTracker } from "../privacy/activity.ts";
import type { Auth } from "./auth.ts";
import type { LoginGuard } from "./login-guard.ts";
import type { Reauthenticator } from "./reauth.ts";
import { getAuthContext, type SessionResolver, toMe } from "./session.ts";
import { endSessionRows } from "./session-rows.ts";

export interface AuthRouteDeps {
  env: Env;
  auth: Auth;
  sessions: SessionResolver;
  loginGuard: LoginGuard;
  activity: ActivityTracker;
  /** Called after sign-out / password change so realtime can drop affected sockets. */
  onSessionEnded: (sessionId: string) => void;
  /** Tells realtime the session is about to be replaced; call the result with whether it was. */
  beginRotation: (sessionId: string) => (rotated: boolean) => void;
  /** Per account: sign-in, password change and revocation never interleave. */
  credentials: KeyedQueue;
  prisma: PrismaClient;
  reauth: Reauthenticator;
  legal: LegalService;
  onProfileUpdated: (userId: string) => Promise<void>;
}

/** Internal placeholder email: Better Auth requires one, players never see or use it. */
const PLACEHOLDER_EMAIL_DOMAIN = "users.invalid";

function forwardCookies(from: Headers, reply: FastifyReply): void {
  const cookies = from.getSetCookie();
  if (cookies.length > 0) reply.header("set-cookie", cookies);
}

function authHeaders(request: FastifyRequest): Headers {
  return fromNodeHeaders(request.headers);
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthRouteDeps): void {
  const { env, auth, sessions, loginGuard } = deps;
  const sameOrigin = createSameOriginGuard(env.PUBLIC_ORIGIN);
  const authed = [sessions.requireSession];
  const authedMutation = [sameOrigin, sessions.requireSession];

  app.get(
    "/api/config",
    async (): Promise<PublicConfig> => ({ registrationMode: env.REGISTRATION_MODE, legal: deps.legal.presented() }),
  );

  app.post(
    "/api/register",
    {
      preHandler: [sameOrigin],
      config: { rateLimit: { max: env.REGISTER_RATE_LIMIT_MAX, timeWindow: "10 minutes" } },
    },
    async (request, reply): Promise<{ user: MeResponse }> => {
      if (env.REGISTRATION_MODE === "closed") {
        throw new DomainError("REGISTRATION_CLOSED", "Kayıtlar şu anda kapalı.");
      }
      const { acceptedTermsVersion, adultConfirmed, privacyNoticeVersion, kvkkNoticeVersion, locale, ...account } =
        parseOrThrow(RegisterSchema, request.body);
      // Before any account exists: missing or stale declarations are refused here, whatever the browser checked.
      const declared = deps.legal.validateRegistration({
        acceptedTermsVersion,
        adultConfirmed,
        privacyNoticeVersion,
        kvkkNoticeVersion,
        locale,
      });
      const input = account;
      try {
        const result = await auth.api.signUpEmail({
          body: {
            email: `${randomUUID()}@${PLACEHOLDER_EMAIL_DOMAIN}`,
            password: input.password,
            name: input.displayName,
            username: input.username,
            displayUsername: input.username,
          },
          headers: authHeaders(request),
          returnHeaders: true,
        });
        try {
          await deps.legal.recordRegistration(result.response.user.id, declared);
        } catch (error) {
          // No account without its acceptance record: remove the half-made account (sessions and credential cascade).
          await deps.prisma.user.delete({ where: { id: result.response.user.id } }).catch(() => undefined);
          throw error;
        }
        forwardCookies(result.headers, reply);
        reply.status(201);
        return { user: toMe({ ...result.response.user, username: input.username }) };
      } catch (error) {
        if (error instanceof APIError) {
          const code = (error.body as { code?: string } | undefined)?.code;
          if (code === "USERNAME_IS_ALREADY_TAKEN") {
            throw new DomainError("USERNAME_TAKEN", "Bu kullanıcı adı alınmış.");
          }
          throw new DomainError("VALIDATION_ERROR", "Kayıt bilgileri geçersiz.");
        }
        throw error;
      }
    },
  );

  app.post(
    "/api/login",
    { preHandler: [sameOrigin], config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply): Promise<{ user: MeResponse }> => {
      const input = parseOrThrow(LoginSchema, request.body);
      if ((await loginGuard.admit(input.username, request.ip)) !== "allowed") {
        throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
      }
      try {
        const signIn = () =>
          auth.api.signInUsername({
            body: { username: input.username, password: input.password },
            headers: authHeaders(request),
            returnHeaders: true,
          });
        // Otherwise a sign-in that checked the old password could create its session after a password change.
        const known = await deps.prisma.user.findUnique({ where: { username: input.username }, select: { id: true } });
        const result = known ? await deps.credentials.run(known.id, signIn) : await signIn();
        if (result.response && result.response.user.id !== known?.id) {
          // The name changed hands between the two lookups, so this session was issued outside its queue.
          const issued = await deps.prisma.session.findUnique({
            where: { token: result.response.token },
            select: { id: true, userId: true },
          });
          if (issued) {
            await deps.prisma.$transaction((tx) => endSessionRows(tx, issued.userId, { id: issued.id }), {
              isolationLevel: "ReadCommitted",
            });
          }
          throw new DomainError("INVALID_CREDENTIALS", "Kullanıcı adı veya şifre hatalı.");
        }
        if (!result.response) throw new DomainError("INVALID_CREDENTIALS", "Kullanıcı adı veya şifre hatalı.");
        await loginGuard.succeeded(input.username, request.ip);
        await deps.reauth.clearAccount(result.response.user.id);
        await deps.activity.touch(result.response.user.id);
        forwardCookies(result.headers, reply);
        return { user: toMe(result.response.user) };
      } catch (error) {
        if (error instanceof APIError || error instanceof DomainError) {
          throw new DomainError("INVALID_CREDENTIALS", "Kullanıcı adı veya şifre hatalı.");
        }
        throw error;
      }
    },
  );

  app.post("/api/logout", { preHandler: [sameOrigin] }, async (request, reply) => {
    const resolved = await sessions.resolve(request.headers, { refresh: false });
    if (resolved) {
      const { userId, sessionId } = resolved.ctx;
      await deps.credentials.run(userId, () =>
        deps.prisma.$transaction((tx) => endSessionRows(tx, userId, { id: sessionId }), {
          isolationLevel: "ReadCommitted",
        }),
      );
      const result = await auth.api.signOut({ headers: authHeaders(request), returnHeaders: true });
      forwardCookies(result.headers, reply);
      deps.onSessionEnded(resolved.ctx.sessionId);
    }
    return reply.status(204).send();
  });

  app.get("/api/me", { preHandler: authed }, async (request): Promise<{ user: MeResponse }> => {
    return { user: getAuthContext(request).user };
  });

  app.patch("/api/me", { preHandler: authedMutation }, async (request): Promise<{ user: MeResponse }> => {
    const ctx = getAuthContext(request);
    const input = parseOrThrow(UpdateProfileSchema, request.body);
    await auth.api.updateUser({ body: { name: input.displayName }, headers: authHeaders(request) });
    await deps.onProfileUpdated(ctx.userId);
    return { user: { ...ctx.user, displayName: input.displayName } };
  });

  app.post(
    "/api/me/password",
    { preHandler: authedMutation, config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } },
    async (request, reply) => {
      const ctx = getAuthContext(request);
      const input = parseOrThrow(ChangePasswordSchema, request.body);
      if (input.newPassword === input.currentPassword) {
        throw new DomainError("VALIDATION_ERROR", "Yeni şifre mevcut şifreden farklı olmalı.");
      }
      await deps.credentials.run(ctx.userId, async () => {
        if (!(await sessions.currentExpiry(ctx.sessionId))) {
          throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
        }
        await deps.reauth.verify(request, ctx, input.currentPassword);
        const hash = await (await auth.$context).password.hash(input.newPassword);
        const rotation = deps.beginRotation(ctx.sessionId);
        let ended: string[];
        try {
          // One transaction, so no session from before can ever stand next to the new password. Better Auth's
          // own change would delete session rows without the legal-hold check.
          ended = await deps.prisma.$transaction(
            async (tx) => {
              const ids = await endSessionRows(tx, ctx.userId, { except: "" });
              const { count } = await tx.account.updateMany({
                where: { userId: ctx.userId, providerId: "credential" },
                data: { password: hash },
              });
              // Without a credential row (account erased meanwhile) nothing may be reported as changed.
              if (count !== 1) throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
              return ids;
            },
            { isolationLevel: "ReadCommitted" },
          );
        } catch (error) {
          rotation(false);
          throw error;
        }
        for (const sessionId of ended) deps.onSessionEnded(sessionId);
        try {
          const { username } = await deps.prisma.user.findUniqueOrThrow({
            where: { id: ctx.userId },
            select: { username: true },
          });
          const fresh = await auth.api.signInUsername({
            body: { username: username ?? "", password: input.newPassword },
            headers: authHeaders(request),
            returnHeaders: true,
          });
          forwardCookies(fresh.headers, reply);
        } catch (error) {
          // The password is changed; only this browser has to sign in again.
          request.log.error({ err: error }, "sign-in after password change failed");
          rotation(false);
          deps.onSessionEnded(ctx.sessionId);
          return;
        }
        // The browser has the new cookie once the response is out; only then may its sockets reconnect.
        const rotate = () => rotation(true);
        if (reply.raw.destroyed) rotate();
        else reply.raw.once("finish", rotate).once("close", rotate);
      });
      return reply.status(204).send();
    },
  );
}
