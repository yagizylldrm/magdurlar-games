import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { PrismaClient } from "@magdurlar/database";
import { type AnyGameDefinition, CryptoRng, createRegistry, type Rng } from "@magdurlar/game-engine";
import { fixtureGame } from "@magdurlar/game-fixture";
import Fastify, { type FastifyInstance } from "fastify";
import { createAuth } from "./auth/auth.ts";
import { registerAuthRoutes } from "./auth/routes.ts";
import { SessionResolver } from "./auth/session.ts";
import type { Env } from "./env.ts";
import { GameService } from "./games/game-service.ts";
import { attachGameHandlers } from "./games/gateway.ts";
import { productionGames } from "./games/production-games.ts";
import { registerErrorHandling } from "./http/errors.ts";
import { registerHealthRoutes } from "./http/health.ts";
import { KeyedQueue } from "./infra/keyed-queue.ts";
import { AttemptLimiter } from "./infra/limiter.ts";
import type { Redis } from "./infra/redis.ts";
import { TokenBuckets } from "./infra/token-bucket.ts";
import { LobbyGateway } from "./lobby/gateway.ts";
import { PresencePolicy } from "./lobby/presence-policy.ts";
import { RoomService } from "./lobby/room-service.ts";
import { registerLobbyRoutes } from "./lobby/routes.ts";
import { AccountLifecycle } from "./privacy/account-lifecycle.ts";
import { ActivityTracker } from "./privacy/activity.ts";
import { createEventBinder } from "./realtime/events.ts";
import { createRealtime, type Realtime } from "./realtime/server.ts";
import { RetentionScheduler } from "./retention/scheduler.ts";

export interface AppDeps {
  env: Env;
  prisma: PrismaClient;
  redis: Redis;
  /** Override the Fastify logger (tests pass false). */
  logger?: boolean;
  /** Time source for disconnect deadlines (tests control it). */
  clock?: () => number;
  /** Session revalidation interval for sockets (tests shorten it). */
  sessionRevalidateMs?: number;
  /** Lobby cleanup interval (tests shorten it). */
  lobbySweepMs?: number;
  /** Randomness for games. Defaults to CryptoRng; a seeded RNG is refused in production. */
  rng?: Rng;
  /**
   * Production game definitions to register. Defaults to every package in production-games.ts; tests
   * override it to exercise catalog games that are not (yet) available. main.ts never sets it.
   */
  games?: readonly AnyGameDefinition[];
  /** Socket event rate limit: burst capacity and refill per second. */
  socketRateLimit?: { capacity: number; refillPerSecond: number };
}

export interface AppServer {
  app: FastifyInstance;
  realtime: Realtime;
  rooms: RoomService;
  lobby: LobbyGateway;
  games: GameService;
  /** Internal only: no route exposes account deletion yet. */
  accounts: AccountLifecycle;
  retention: RetentionScheduler;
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

  const auth = createAuth({ env, prisma });
  const activity = new ActivityTracker(prisma, app.log, deps.clock);
  const sessions = new SessionResolver(auth, prisma, activity);
  sessions.register(app);
  const realtime = createRealtime({
    app,
    env,
    prisma,
    sessions,
    activity,
    log: app.log,
    ...(deps.sessionRevalidateMs ? { revalidateIntervalMs: deps.sessionRevalidateMs } : {}),
  });

  const production = env.NODE_ENV === "production";
  const registry = createRegistry({
    production,
    games: [...(deps.games ?? productionGames)],
    testGames: [fixtureGame as unknown as AnyGameDefinition],
    includeTestGames: env.ENABLE_TEST_GAMES,
  });
  const games = new GameService({
    prisma,
    registry,
    rng: deps.rng ?? new CryptoRng(),
    realtime,
    sessions,
    log: app.log,
    production,
  });
  const presence = new PresencePolicy(env.ROOM_RECONNECT_GRACE_SEC * 1000, deps.clock);
  const rooms = new RoomService(prisma, games, presence);
  const buckets = new TokenBuckets(deps.socketRateLimit?.capacity ?? 20, deps.socketRateLimit?.refillPerSecond ?? 10);
  const bind = createEventBinder({ realtime, sessions, activity, buckets, log: app.log });
  const lobby = new LobbyGateway({
    env,
    log: app.log,
    realtime,
    sessions,
    rooms,
    presence,
    bind,
    buckets,
    presenceQueue: new KeyedQueue(),
    ...(deps.lobbySweepMs ? { sweepIntervalMs: deps.lobbySweepMs } : {}),
  });
  lobby.attach();
  attachGameHandlers({ realtime, bind, games });
  games.onRoomChanged = async (roomId) => {
    await lobby.publishRoom(roomId);
    lobby.scheduleLobbyBroadcast();
  };

  const loginAttempts = new AttemptLimiter(redis, "rl:login:", 10, 15 * 60);
  const accounts = new AccountLifecycle({
    prisma,
    rooms,
    games,
    lobby,
    realtime,
    loginAttempts,
    ledgerKey: env.DELETION_LEDGER_KEY,
    log: app.log,
  });
  const retention = new RetentionScheduler(prisma, env, app.log);

  registerAuthRoutes(app, {
    env,
    auth,
    sessions,
    activity,
    loginAttempts,
    onSessionEnded: (sessionId) => realtime.endSession(sessionId, "signed_out"),
    onUserSessionsChanged: (userId) => realtime.revalidateUser(userId),
    onProfileUpdated: (userId) => lobby.onProfileUpdated(userId),
  });
  registerLobbyRoutes(app, { sessions, rooms, games });

  return {
    app,
    realtime,
    rooms,
    lobby,
    games,
    accounts,
    retention,
    async listen() {
      await lobby.start();
      retention.start();
      return app.listen({ host: env.HOST, port: env.PORT });
    },
    async close() {
      if (shuttingDown) return;
      shuttingDown = true;
      lobby.stop();
      await retention.stop();
      await realtime.close();
      await app.close();
    },
  };
}
