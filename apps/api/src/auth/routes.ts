import { randomUUID } from "node:crypto";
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
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { ActivityTracker } from "../privacy/activity.ts";
import type { Auth } from "./auth.ts";
import type { Reauthenticator } from "./reauth.ts";
import { getAuthContext, type SessionResolver, toMe } from "./session.ts";

export interface AuthRouteDeps {
  env: Env;
  auth: Auth;
  sessions: SessionResolver;
  loginAttempts: AttemptLimiter;
  activity: ActivityTracker;
  /** Called after sign-out / password change so realtime can drop affected sockets. */
  onSessionEnded: (sessionId: string) => void;
  /** The current session was replaced by a new one: end the others, move this browser's sockets over. */
  onPasswordChanged: (
    userId: string,
    oldSessionId: string,
    whenAnswered: (rotate: () => void) => void,
  ) => Promise<void>;
  reauth: Reauthenticator;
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
  const { env, auth, sessions, loginAttempts } = deps;
  const sameOrigin = createSameOriginGuard(env.PUBLIC_ORIGIN);
  const authed = [sessions.requireSession];
  const authedMutation = [sameOrigin, sessions.requireSession];

  app.get("/api/config", async (): Promise<PublicConfig> => ({ registrationMode: env.REGISTRATION_MODE }));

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
      const input = parseOrThrow(RegisterSchema, request.body);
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
      if (!(await loginAttempts.reserve(input.username))) {
        throw new DomainError("RATE_LIMITED", "Çok fazla deneme. Daha sonra tekrar deneyin.");
      }
      try {
        const result = await auth.api.signInUsername({
          body: { username: input.username, password: input.password },
          headers: authHeaders(request),
          returnHeaders: true,
        });
        if (!result.response) throw new DomainError("INVALID_CREDENTIALS", "Kullanıcı adı veya şifre hatalı.");
        await loginAttempts.reset(input.username);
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
      const result = await deps.reauth.guard(ctx.userId, () =>
        auth.api.changePassword({
          body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
          headers: authHeaders(request),
          returnHeaders: true,
        }),
      );
      forwardCookies(result.headers, reply);
      await deps.onPasswordChanged(ctx.userId, ctx.sessionId, (rotate) => reply.raw.once("finish", rotate));
      return reply.status(204).send();
    },
  );
}
