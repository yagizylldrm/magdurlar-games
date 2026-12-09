import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createPrismaClient } from "@magdurlar/database";
import { createAppServer } from "../src/app.ts";
import { loadEnv } from "../src/env.ts";
import { redactPath, serializeError, serializeRequest } from "../src/infra/log-redaction.ts";
import { createRedis } from "../src/infra/redis.ts";
import { cookieHeader, freshIp, http, resetState, TEST_ORIGIN, type TestContext } from "./helpers/server.ts";

const PASSWORD = "correct-horse-battery";
const SECRET_PASSWORD = "Sup3r-secret-unique-password-ZQX";
const lines: string[] = [];
let ctx: TestContext;
let stop: () => Promise<void>;

beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: "0",
    PUBLIC_ORIGIN: TEST_ORIGIN,
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
    REDIS_URL: process.env.TEST_REDIS_URL ?? "",
    BETTER_AUTH_SECRET: "integration-test-secret-integration-test-secret",
    TRUST_PROXY: "true",
    LOG_LEVEL: "trace",
    REGISTRATION_MODE: "open",
    RETENTION_MODE: "off",
    ENABLE_TEST_GAMES: "true",
    DELETION_LEDGER_KEY: "integration-test-ledger-key-0123456789",
  });
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  await redis.connect();
  const server = await createAppServer({
    env,
    prisma,
    redis,
    logger: { stream: { write: (l) => void lines.push(l) } },
  });
  const baseUrl = await server.listen();
  ctx = { env, prisma, redis, server, baseUrl, stop: async () => undefined } as unknown as TestContext;
  stop = async () => {
    await server.close();
    await prisma.$disconnect();
    await redis.quit();
  };
});
afterAll(async () => stop());
beforeEach(async () => {
  await resetState(ctx);
  lines.length = 0;
});

const logged = () => lines.join("\n");

describe("what application logs contain", () => {
  test("no password, cookie, session token or query string reaches a log line", async () => {
    const username = "logcheck1";
    const reg = await http<{ user: { id: string } }>(ctx, "POST", "/api/register", {
      body: {
        username,
        displayName: "Log Check",
        password: SECRET_PASSWORD,
        acceptedTermsVersion: "stale-on-purpose",
      },
    });
    // The registration itself may be refused (declarations); what matters is what was written either way.
    const login = await http(ctx, "POST", "/api/login", {
      body: { username, password: SECRET_PASSWORD },
      ip: freshIp(),
    });
    const cookie = cookieHeader(login.cookies) || cookieHeader(reg.cookies) || "magdurlar.session_token=abc.def";
    const token = decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0] ?? "";
    await http(ctx, "GET", "/api/me?token=querysecret1234567890&invite=ROOMCODE1", { cookie });
    await http(ctx, "GET", "/api/me/sessions?x=y", { cookie });
    await http(ctx, "POST", "/api/me/password", {
      cookie,
      body: { currentPassword: "wrong-current-password-ABC", newPassword: SECRET_PASSWORD },
    });
    await http(ctx, "GET", "/api/oda/ABC123XYZ/state?code=ABC123XYZ");
    const text = logged();
    expect(text.length).toBeGreaterThan(0);
    for (const secret of [
      SECRET_PASSWORD,
      "wrong-current-password-ABC",
      "querysecret1234567890",
      "ROOMCODE1",
      "ABC123XYZ",
    ]) {
      expect(text).not.toContain(secret);
    }
    if (token.length > 8) expect(text).not.toContain(token);
    expect(text).not.toMatch(/session_token=/);
    expect(text).not.toContain("set-cookie");
    expect(text).not.toContain("remoteAddress");
    expect(text).not.toContain("cookie");
  });

  test("a failing database call is logged by type and code, not by the arguments it quotes", () => {
    const error = Object.assign(
      new Error('Invalid `prisma.user.create()` invocation: Unique constraint failed on username = "secretname"'),
      {
        name: "PrismaClientKnownRequestError",
        code: "P2002",
        clientVersion: "7.0.0",
        meta: { modelName: "User" },
      },
    );
    const out = serializeError(error);
    expect(JSON.stringify(out)).not.toContain("secretname");
    expect(out).toMatchObject({ type: "PrismaClientKnownRequestError", code: "P2002", model: "User" });
  });

  test("ordinary errors keep a short message with long token-like strings removed", () => {
    const out = serializeError(new Error(`bad token ${"a1".repeat(30)} for something`));
    expect(out.message).toBe("bad token [redacted] for something");
    expect(String(out.stack)).not.toContain("bad token");
  });
});

describe("redactPath and serializeRequest", () => {
  test("drops queries and fragments and cuts room codes", () => {
    expect(redactPath("/api/me?x=1&token=abc")).toBe("/api/me");
    expect(redactPath("/oda/ABC123?x=1")).toBe("/oda/-");
    expect(redactPath("/socket.io/?EIO=4&sid=secretsid")).toBe("/socket.io/");
    expect(redactPath(undefined)).toBe("");
    expect(serializeRequest({ method: "GET", url: "/oda/QWERTY/x?y=z" })).toEqual({ method: "GET", path: "/oda/-/x" });
  });
});
