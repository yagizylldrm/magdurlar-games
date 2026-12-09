import { createPrismaClient, type PrismaClient } from "@magdurlar/database";
import type { AnyGameDefinition, Rng } from "@magdurlar/game-engine";
import {
  type Ack,
  type ClientToServerEvents,
  LEGAL_REGISTRY,
  type PolicyRegistry,
  presentedVersions,
  type ServerToClientEvents,
} from "@magdurlar/shared";
import { io as ioClient, type Socket } from "socket.io-client";
import { type AppServer, createAppServer } from "../../src/app.ts";
import { type Env, loadEnv } from "../../src/env.ts";
import { createRedis, type Redis } from "../../src/infra/redis.ts";

export const TEST_ORIGIN = "http://games.test";
export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface TestContext {
  env: Env;
  prisma: PrismaClient;
  redis: Redis;
  server: AppServer;
  baseUrl: string;
  /** Declarations that match this server's policy versions (see LEGAL_OK for the shipped registry). */
  legalOk: typeof LEGAL_OK;
  stop(): Promise<void>;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for integration tests (see .env.example)`);
  return value;
}

/** Tests truncate tables and flush Redis: refuse anything that could be application data. */
function redisDbIndex(url: URL): number {
  const raw = url.pathname.replace(/^\//, "");
  if (raw === "") return 0;
  if (!/^\d+$/.test(raw)) throw new Error(`invalid Redis database index: ${raw}`);
  return Number(raw);
}

function sameRedisTarget(a: URL, b: URL): boolean {
  return a.hostname === b.hostname && (a.port || "6379") === (b.port || "6379") && redisDbIndex(a) === redisDbIndex(b);
}

function samePostgresTarget(a: URL, b: URL): boolean {
  return a.hostname === b.hostname && (a.port || "5432") === (b.port || "5432") && a.pathname === b.pathname;
}

/** Tests truncate tables and flush Redis: refuse anything that could be application data. */
export function assertSafeTestTargets(
  env: Record<string, string | undefined> = process.env,
  targets: { databaseUrl?: string; redisUrl?: string } = {},
): void {
  const db = new URL(targets.databaseUrl ?? requireEnv("TEST_DATABASE_URL"));
  const dbName = decodeURIComponent(db.pathname.slice(1));
  if (!dbName.endsWith("_test")) throw new Error(`TEST_DATABASE_URL database must end with _test (got ${dbName})`);
  if (env.DATABASE_URL && samePostgresTarget(new URL(env.DATABASE_URL), db)) {
    throw new Error("TEST_DATABASE_URL must not point at DATABASE_URL");
  }
  const redis = new URL(targets.redisUrl ?? requireEnv("TEST_REDIS_URL"));
  const index = redisDbIndex(redis);
  if (index < 1 || index > 15) throw new Error("TEST_REDIS_URL must select a dedicated non-zero Redis database (1-15)");
  if (env.REDIS_URL && sameRedisTarget(new URL(env.REDIS_URL), redis)) {
    throw new Error("TEST_REDIS_URL must not point at REDIS_URL's database");
  }
}

export async function startTestServer(
  overrides: Record<string, string> = {},
  options: {
    sessionRevalidateMs?: number;
    lobbySweepMs?: number;
    socketRateLimit?: { capacity: number; refillPerSecond: number };
    rng?: Rng;
    /** Time source for disconnect deadlines (default: the real clock). */
    clock?: () => number;
    /** Override the registered production games (default: all of production-games.ts). */
    games?: readonly AnyGameDefinition[];
    /** Policy versions to serve (default: the shipped registry, all drafts). */
    legalRegistry?: PolicyRegistry;
  } = {},
): Promise<TestContext> {
  const env = loadEnv(
    {
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      PORT: "0",
      PUBLIC_ORIGIN: TEST_ORIGIN,
      DATABASE_URL: requireEnv("TEST_DATABASE_URL"),
      REDIS_URL: requireEnv("TEST_REDIS_URL"),
      BETTER_AUTH_SECRET: "integration-test-secret-integration-test-secret",
      TRUST_PROXY: "true",
      LOG_LEVEL: "silent",
      ENABLE_TEST_GAMES: "true",
      ROOM_RECONNECT_GRACE_SEC: "300",
      REGISTRATION_MODE: "open",
      // Tests drive retention explicitly through runRetention with a controlled clock.
      RETENTION_MODE: "off",
      DELETION_LEDGER_KEY: "integration-test-ledger-key-0123456789",
      ...overrides,
    },
    { registry: options.legalRegistry ?? LEGAL_REGISTRY },
  );
  // Validate the final targets (after overrides) before anything can truncate or flush them.
  assertSafeTestTargets(process.env, { databaseUrl: env.DATABASE_URL, redisUrl: env.REDIS_URL });
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  await redis.connect();
  if (redis.options.db !== redisDbIndex(new URL(env.REDIS_URL)) || (redis.options.db ?? 0) === 0) {
    throw new Error("test Redis connection is not on the dedicated database");
  }
  let server: AppServer;
  try {
    server = await createAppServer({ env, prisma, redis, logger: false, ...options });
  } catch (error) {
    await prisma.$disconnect();
    await redis.quit();
    throw error;
  }
  const baseUrl = await server.listen();
  return {
    env,
    prisma,
    redis,
    server,
    baseUrl,
    legalOk: declarationsFor(options.legalRegistry ?? LEGAL_REGISTRY),
    async stop() {
      await server.close();
      await prisma.$disconnect();
      await redis.quit();
    },
  };
}

export async function resetState(ctx: Pick<TestContext, "prisma" | "redis">): Promise<void> {
  await ctx.prisma.$executeRawUnsafe(
    'TRUNCATE "game_event", "game_session", "room_member", "room", "session", "account", "verification", "user", "account_deletion", "legal_hold", "legal_acceptance" RESTART IDENTITY CASCADE',
  );
  await ctx.redis.flushdb();
}

let ipCounter = 1;
/** Unique client IP per call so IP-based rate limits don't bleed between tests. */
export function freshIp(): string {
  ipCounter++;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

export interface HttpResult<T = unknown> {
  status: number;
  body: T;
  cookies: string[];
}

export async function http<T = unknown>(
  ctx: Pick<TestContext, "baseUrl">,
  method: string,
  path: string,
  options: { body?: unknown; cookie?: string; origin?: string | null; ip?: string } = {},
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = { "x-forwarded-for": options.ip ?? freshIp() };
  if (options.origin !== null) headers.origin = options.origin ?? TEST_ORIGIN;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${ctx.baseUrl}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text ? JSON.parse(text) : null) as T,
    cookies: res.headers.getSetCookie(),
  };
}

export function cookieHeader(setCookies: string[]): string {
  return setCookies
    .map((c) => c.split(";")[0] ?? "")
    .filter((c) => c && !c.endsWith("="))
    .join("; ");
}

export interface TestUser {
  id: string;
  username: string;
  displayName: string;
  cookie: string;
}

let userCounter = 0;
/** The declarations a registration needs: both boxes ticked, the versions the form shows. */
function declarationsFor(registry: PolicyRegistry) {
  const shown = presentedVersions(registry);
  return {
    acceptedTermsVersion: shown.terms,
    adultConfirmed: true,
    privacyNoticeVersion: shown.privacy,
    kvkkNoticeVersion: shown.kvkk,
    locale: "tr" as const,
  };
}
export const LEGAL_OK = declarationsFor(LEGAL_REGISTRY);

export async function createUser(
  ctx: Pick<TestContext, "baseUrl"> & Partial<Pick<TestContext, "legalOk">>,
  prefix = "user",
): Promise<TestUser> {
  userCounter++;
  const username = `${prefix}${userCounter}`.toLowerCase();
  const displayName = `Oyuncu ${userCounter}`;
  const res = await http<{ user: { id: string } }>(ctx, "POST", "/api/register", {
    body: { username, displayName, password: "correct-horse-battery", ...(ctx.legalOk ?? LEGAL_OK) },
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.user.id, username, displayName, cookie: cookieHeader(res.cookies) };
}

export async function connectSocket(
  ctx: Pick<TestContext, "baseUrl">,
  cookie: string | undefined,
  options: { origin?: string } = {},
): Promise<ClientSocket> {
  const headers: Record<string, string> = { origin: options.origin ?? TEST_ORIGIN };
  if (cookie) headers.cookie = cookie;
  const socket: ClientSocket = ioClient(ctx.baseUrl, {
    transports: ["websocket"],
    extraHeaders: headers,
    forceNew: true,
    reconnection: false,
    timeout: 4_000,
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", (error) => {
      socket.close();
      reject(error);
    });
  });
  return socket;
}

export function waitForEvent<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
  timeoutMs = 3_000,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${String(event)}`)), timeoutMs);
    // socket.io's typed once() overloads don't accept a generic event key; narrow manually.
    const untyped = socket as unknown as { once(event: string, listener: (payload: unknown) => void): void };
    untyped.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload as Parameters<ServerToClientEvents[E]>[0]);
    });
  });
}

export function emit<T = unknown>(socket: ClientSocket, event: string, payload: unknown): Promise<Ack<T>> {
  const untyped = socket as unknown as {
    timeout(ms: number): { emit(event: string, payload: unknown, cb: (err: Error | null, res: Ack<T>) => void): void };
  };
  return new Promise((resolve, reject) => {
    untyped.timeout(4_000).emit(event, payload, (err, res) => (err ? reject(err) : resolve(res)));
  });
}

export async function emitOk<T = unknown>(socket: ClientSocket, event: string, payload: unknown): Promise<T> {
  const res = await emit<T>(socket, event, payload);
  if (!res.ok) throw new Error(`${event} failed: ${res.error.code} ${res.error.message}`);
  return res.data;
}

export function errorCode(res: Ack<unknown>): string | null {
  return res.ok ? null : res.error.code;
}

export function waitForDisconnect(socket: ClientSocket, timeoutMs = 3_000): Promise<string> {
  return new Promise((resolve, reject) => {
    if (socket.disconnected) return resolve("already");
    const timer = setTimeout(() => reject(new Error("timed out waiting for disconnect")), timeoutMs);
    socket.once("disconnect", (reason) => {
      clearTimeout(timer);
      resolve(reason);
    });
  });
}
