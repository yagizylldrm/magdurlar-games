import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { PrismaClient } from "@magdurlar/database";
import Fastify, { type FastifyInstance } from "fastify";
import { createAuth } from "./auth/auth.ts";
import { registerAuthRoutes } from "./auth/routes.ts";
import { SessionResolver } from "./auth/session.ts";
import type { Env } from "./env.ts";
import { registerErrorHandling } from "./http/errors.ts";
import { registerHealthRoutes } from "./http/health.ts";
import { FailureLimiter } from "./infra/limiter.ts";
import type { Redis } from "./infra/redis.ts";
import { createRealtime, type Realtime } from "./realtime/server.ts";

export interface AppDeps {
  env: Env;
  prisma: PrismaClient;
  redis: Redis;
  /** Override the Fastify logger (tests pass false). */
  logger?: boolean;
  /** Session revalidation interval for sockets (tests shorten it). */
  sessionRevalidateMs?: number;
}

export interface AppServer {
  app: FastifyInstance;
  realtime: Realtime;
  listen(): Promise<string>;
  close(): Promise<void>;
}

export async function createAppServer(deps: AppDeps): Promise<AppServer> {
  const { env, prisma, redis } = deps;
  let shuttingDown = false;

  const app = Fastify({
    logger:
      deps.logger === false
        ? false
        : {
            level: env.LOG_LEVEL,
            redact: ["req.headers.cookie", "req.headers.authorization", 'res.headers["set-cookie"]'],
          },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 64 * 1024,
    // Default Fastify request IDs are sequential; use random IDs so they can't be guessed.
    genReqId: () => crypto.randomUUID(),
  });
  app.decorateRequest("authContext", null);
  registerErrorHandling(app);

  await app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    frameguard: { action: "deny" },
    crossOriginResourcePolicy: { policy: "same-origin" },
  });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    redis,
    nameSpace: "rl:http:",
    skipOnError: false,
  });

  registerHealthRoutes(app, { prisma, redis, isShuttingDown: () => shuttingDown });

  const auth = createAuth({ env, prisma, redis });
  const sessions = new SessionResolver(auth);
  const realtime = createRealtime({
    app,
    env,
    prisma,
    sessions,
    log: app.log,
    ...(deps.sessionRevalidateMs ? { revalidateIntervalMs: deps.sessionRevalidateMs } : {}),
  });

  registerAuthRoutes(app, {
    env,
    auth,
    sessions,
    loginFailures: new FailureLimiter(redis, "rl:login:", 10, 15 * 60),
    onSessionEnded: (sessionId) => realtime.endSession(sessionId, "signed_out"),
    onUserSessionsChanged: (userId) => realtime.revalidateUser(userId),
    onProfileUpdated: async () => {},
  });

  return {
    app,
    realtime,
    async listen() {
      return app.listen({ host: env.HOST, port: env.PORT });
    },
    async close() {
      if (shuttingDown) return;
      shuttingDown = true;
      await realtime.close();
      await app.close();
    },
  };
}
