import { describe, expect, test } from "bun:test";
import { assertSafeTestTargets } from "./helpers/server.ts";

describe("assertSafeTestTargets", () => {
  const ok = {
    TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/app_test",
    TEST_REDIS_URL: "redis://localhost:6379/15",
    DATABASE_URL: "postgresql://u:p@localhost:5432/app",
    REDIS_URL: "redis://localhost:6379",
  };

  function withEnv(env: Record<string, string>, fn: () => void) {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      fn();
    } finally {
      for (const key of Object.keys(env)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  }

  test("accepts dedicated test targets", () => {
    withEnv(ok, () => expect(() => assertSafeTestTargets(ok)).not.toThrow());
  });

  test.each([
    [{ TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/app" }, /_test/],
    [{ TEST_REDIS_URL: "redis://localhost:6379" }, /non-zero/],
    [{ TEST_REDIS_URL: "redis://localhost:6379/0" }, /non-zero/],
    [{ TEST_REDIS_URL: "redis://localhost:6379/00" }, /non-zero/],
    [{ TEST_REDIS_URL: "redis://localhost:6379/99" }, /non-zero/],
    [{ TEST_REDIS_URL: "redis://localhost:6379/1x" }, /invalid/],
    [{ REDIS_URL: "redis://localhost:6379/15" }, /REDIS_URL/],
  ])("rejects unsafe configuration %#", (override, message) => {
    const env = { ...ok, ...override };
    withEnv(env, () => expect(() => assertSafeTestTargets(env)).toThrow(message));
  });
});
