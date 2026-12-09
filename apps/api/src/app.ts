import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { PrismaClient } from "@magdurlar/database";
import { type AnyGameDefinition, CryptoRng, createRegistry, type Rng } from "@magdurlar/game-engine";
import { fixtureGame } from "@magdurlar/game-fixture";
import { LEGAL_REGISTRY, type PolicyRegistry } from "@magdurlar/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAccountRoutes } from "./account/routes.ts";
import { createAuth } from "./auth/auth.ts";
import { LoginGuard } from "./auth/login-guard.ts";
import { Reauthenticator } from "./auth/reauth.ts";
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
import { LOG_REDACT_PATHS, logSerializers } from "./infra/log-redaction.ts";
import type { Redis } from "./infra/redis.ts";
import { TokenBuckets } from "./infra/token-bucket.ts";
import { registerLegalRoutes } from "./legal/routes.ts";
import { LegalService } from "./legal/service.ts";
import { LobbyGateway } from "./lobby/gateway.ts";
import { PresencePolicy } from "./lobby/presence-policy.ts";
import { RoomService } from "./lobby/room-service.ts";
import { registerLobbyRoutes } from "./lobby/routes.ts";
import { AccountLifecycle } from "./privacy/account-lifecycle.ts";
import { ActivityTracker } from "./privacy/activity.ts";
import { checkLedger, type LedgerCheck, syncJournalFromDatabase } from "./privacy/ledger-guard.ts";
import { LedgerJournal } from "./privacy/ledger-journal.ts";
import { createEventBinder } from "./realtime/events.ts";
import { createRealtime, type Realtime } from "./realtime/server.ts";
import { RetentionScheduler } from "./retention/scheduler.ts";

export interface AppDeps {
  env: Env;
  prisma: PrismaClient;
  redis: Redis;
  /** Override the Fastify logger (tests pass false, or a stream to inspect what is written). */
  logger?: boolean | { stream: { write(line: string): void } };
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
  /** Policy versions (tests inject approved fixtures; production uses the shared registry). */
  legalRegistry?: PolicyRegistry;
  /** Socket event rate limit: burst capacity and refill per second. */
  socketRateLimit?: { capacity: number; refillPerSecond: number };
}

export interface AppServer {
  app: FastifyInstance;
  realtime: Realtime;
  rooms: RoomService;
  lobby: LobbyGateway;
  games: GameService;
  /** Reached by `POST /api/me/delete` after reauthentication. */
  accounts: AccountLifecycle;
  retention: RetentionScheduler;
  /** Result of the start-up ledger check (null when no journal is configured). */
  ledgerCheck(): LedgerCheck | null;
  listen(): Promise<string>;
  close(): Promise<void>;
}

export async function createAppServer(deps: AppDeps): Promise<AppServer> {
  const { env, prisma, redis } = deps;
  let shuttingDown = false;
  /** Set by the ledger check at start; every route but health answers 503 while it is. */
  let maintenance: string | null = null;
  /** Set when a committed erasure could not be journaled; cleared by a successful sync from the database ledger. */
  let journalWriteFailed = false;
  const currentMaintenance = (): string | null => maintenance ?? (journalWriteFailed ? "journal_write_failed" : null);
  const journal =
    env.LEDGER_JOURNAL_DIR && env.DELETION_LEDGER_KEY
      ? new LedgerJournal(env.LEDGER_JOURNAL_DIR, env.DELETION_LEDGER_KEY)
      : null;

  // Without the ledger key the journal cannot be read, but a restore marker next to it still must be obeyed.
  if (!journal && env.LEDGER_JOURNAL_DIR && LedgerJournal.markerPresent(env.LEDGER_JOURNAL_DIR)) {
    maintenance = "restore_pending";
  }

  const app = Fastify({
    logger:
      deps.logger === false
        ? false
        : {
            level: env.LOG_LEVEL,
            redact: LOG_REDACT_PATHS,
            // Fastify types the serializers' output as its own default shape; ours is deliberately smaller.
            serializers: logSerializers as never,
            ...(typeof deps.logger === "object" ? { stream: deps.logger.stream } : {}),
          },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 64 * 1024,
    // Default Fastify request IDs are sequential; use random IDs so they can't be guessed.
    genReqId: () => crypto.randomUUID(),
  });
  registerErrorHandling(app);
  app.addHook("onRequest", async (request, reply) => {
    if (currentMaintenance() && !request.url.startsWith("/api/health/")) {
      return reply
        .status(503)
        .header("retry-after", "300")
        .send({ error: { code: "MAINTENANCE" } });
    }
  });
  // API answers are per user or per moment: nothing here may be cached by a browser or proxy.
  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/api/")) reply.header("cache-control", "no-store");
  });

  await app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    frameguard: { action: "deny" },
    crossOriginResourcePolicy: { policy: "same-origin" },
  });
  await app.register(rateLimit, {
    global: true,
    max: deps.env.GLOBAL_RATE_LIMIT_MAX,
    timeWindow: "1 minute",
    redis,
    nameSpace: "rl:http:",
    skipOnError: false,
  });

  registerHealthRoutes(app, { prisma, redis, isShuttingDown: () => shuttingDown, maintenance: currentMaintenance });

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
    accepting: () => !currentMaintenance(),
    ...(deps.sessionRevalidateMs ? { revalidateIntervalMs: deps.sessionRevalidateMs } : {}),
  });

  let lastLedgerCheck: LedgerCheck | null = null;
  let checkpointTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setInterval> | undefined;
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
  const legal = new LegalService(prisma, deps.legalRegistry ?? LEGAL_REGISTRY);
  const lobby = new LobbyGateway({
    env,
    legal,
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

  const loginGuard = new LoginGuard(redis, env.BETTER_AUTH_SECRET);
  const reauthAttempts = new AttemptLimiter(redis, "rl:reauth:", 5, 15 * 60);
  // Across all sessions of one account; a fixed one-hour window, so it ends by itself.
  const reauthAccountAttempts = new AttemptLimiter(redis, "rl:reauth-acct:", 20, 60 * 60);
  const reauthSessionHour = new AttemptLimiter(redis, "rl:reauth-sess-hr:", 8, 60 * 60);
  const exportAttempts = new AttemptLimiter(redis, "rl:export:", 3, 60 * 60);
  const usernameChanges = new AttemptLimiter(redis, "rl:username:", 5, 24 * 60 * 60);
  const accounts = new AccountLifecycle({
    prisma,
    rooms,
    games,
    lobby,
    realtime,
    loginGuard,
    userCounters: [exportAttempts, usernameChanges, reauthAccountAttempts],
    sessionCounters: [reauthAttempts, reauthSessionHour],
    ledgerKey: env.DELETION_LEDGER_KEY,
    ...(journal ? { journal } : {}),
    onJournalFailure: () => {
      journalWriteFailed = true;
    },
    log: app.log,
  });
  const retention = new RetentionScheduler(prisma, env, app.log);

  const reauth = new Reauthenticator(auth, reauthAttempts, reauthAccountAttempts, reauthSessionHour, async (id) =>
    Boolean(await sessions.currentExpiry(id)),
  );
  const credentials = new KeyedQueue();
  registerAuthRoutes(app, {
    env,
    auth,
    sessions,
    activity,
    loginGuard,
    onSessionEnded: (sessionId) => realtime.endSession(sessionId, "signed_out"),
    beginRotation: (sessionId) => realtime.beginRotation(sessionId),
    reauth,
    legal,
    credentials,
    prisma,
    onProfileUpdated: (userId) => lobby.onProfileUpdated(userId),
  });
  registerAccountRoutes(app, {
    env,
    auth,
    prisma,
    sessions,
    reauth,
    credentials,
    realtime,
    accounts,
    exportAttempts,
    usernameChanges,
    onProfileUpdated: (userId) => lobby.onProfileUpdated(userId),
    forgetUsername: (username) => loginGuard.forget(username),
  });
  registerLegalRoutes(app, { env, sessions, legal });
  registerLobbyRoutes(app, { sessions, rooms, games });

  return {
    app,
    realtime,
    rooms,
    lobby,
    games,
    accounts,
    retention,
    ledgerCheck: () => lastLedgerCheck,
    async listen() {
      if (journal) {
        lastLedgerCheck = await checkLedger(prisma, journal, env.DELETION_LEDGER_KEY, app.log);
        maintenance = lastLedgerCheck.maintenance;
        // A checkpoint claims the journal is complete up to now, which a restore reconciliation relies on. It is
        // only written after the database ledger was copied in (a deletion whose journal write failed is caught
        // here), and never over a journal that does not verify.
        const heartbeat = async () => {
          try {
            // Taken BEFORE the database is read: the checkpoint only claims what was committed by then, so an
            // erasure that commits during this run (journal write still pending) is not covered by it.
            const at = new Date();
            await syncJournalFromDatabase(prisma, journal);
            journalWriteFailed = false; // every committed erasure is in the journal now
            const read = journal.read();
            // While a restore is unreconciled the database is a partly reconciled old one: never sign it as fresh.
            if (read.invalid === 0 && !read.keyMismatch && !journal.restorePending()) journal.checkpoint(at);
          } catch (error) {
            app.log.error({ err: error }, "journal checkpoint failed");
          }
        };
        await heartbeat();
        checkpointTimer = setInterval(() => void heartbeat(), 60 * 60 * 1000);
        checkpointTimer.unref();
        // After a failed journal write, retry quickly instead of waiting for the hourly run.
        retryTimer = setInterval(() => {
          if (journalWriteFailed) void heartbeat();
        }, 30 * 1000);
        retryTimer.unref();
      }
      await lobby.start();
      // Retention could delete data a restored legal hold still protects: not while the API is in maintenance.
      if (!currentMaintenance()) retention.start();
      return app.listen({ host: env.HOST, port: env.PORT });
    },
    async close() {
      if (shuttingDown) return;
      shuttingDown = true;
      if (checkpointTimer) clearInterval(checkpointTimer);
      if (retryTimer) clearInterval(retryTimer);
      lobby.stop();
      await retention.stop();
      await realtime.close();
      await app.close();
    },
  };
}
