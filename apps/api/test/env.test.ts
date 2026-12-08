import { describe, expect, test } from "bun:test";
import { deprecatedEnvWarnings, loadEnv } from "../src/env.ts";

const base = {
  PUBLIC_ORIGIN: "https://games.example.test/some/path",
  DATABASE_URL: "postgresql://u:p@db:5432/d",
  REDIS_URL: "redis://redis:6379",
  BETTER_AUTH_SECRET: "x".repeat(40),
};

describe("loadEnv", () => {
  test("applies defaults and normalizes the public origin", () => {
    const env = loadEnv(base);
    expect(env.PUBLIC_ORIGIN).toBe("https://games.example.test");
    expect(env.REGISTRATION_MODE).toBe("closed");
    expect(env.RETENTION_MODE).toBe("dry-run");
    expect(env.RETENTION_EXECUTE_POLICIES).toEqual([]);
    expect(env.ENABLE_TEST_GAMES).toBe(false);
    expect(env.PORT).toBe(3000);
  });

  test.each([
    ["PUBLIC_ORIGIN", "file:///tmp/example"],
    ["PUBLIC_ORIGIN", "javascript:alert(1)"],
    ["DATABASE_URL", "not a url"],
    ["DATABASE_URL", "postgresql://u:pa#ss@db:5432/d"],
    ["REDIS_URL", "http://redis:6379"],
  ])("rejects unusable %s %p", (key, value) => {
    expect(() => loadEnv({ ...base, [key]: value })).toThrow(new RegExp(key));
  });

  test("rejects short secrets", () => {
    expect(() => loadEnv({ ...base, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  test("leftover invite settings mean closed registration, with a warning per variable", () => {
    for (const extra of [{}, { REGISTRATION_INVITE_CODE: "abcdefgh" }]) {
      const source = { ...base, NODE_ENV: "production", REGISTRATION_MODE: "invite", ...extra };
      expect(loadEnv(source).REGISTRATION_MODE).toBe("closed");
      const warnings = deprecatedEnvWarnings(source);
      expect(warnings).toHaveLength(Object.keys(extra).length + 1);
      expect(warnings.join(" ")).not.toContain("abcdefgh");
    }
    expect(deprecatedEnvWarnings({ ...base, REGISTRATION_MODE: "open" })).toEqual([]);
    expect(() => loadEnv({ ...base, REGISTRATION_MODE: "friends" })).toThrow(/REGISTRATION_MODE/);
  });

  test("production registration opens only with the explicit launch approval", () => {
    const production = { ...base, NODE_ENV: "production", REGISTRATION_MODE: "open" };
    expect(loadEnv(production).REGISTRATION_MODE).toBe("closed");
    expect(deprecatedEnvWarnings(production)).toHaveLength(1);
    for (const value of ["false", "", "0"]) {
      expect(loadEnv({ ...production, COMPLIANCE_LAUNCH_APPROVED: value }).REGISTRATION_MODE).toBe("closed");
    }
    const approved = { ...production, COMPLIANCE_LAUNCH_APPROVED: "true" };
    expect(loadEnv(approved).REGISTRATION_MODE).toBe("open");
    expect(deprecatedEnvWarnings(approved)).toEqual([]);
    // Approval alone does not open registration.
    expect(loadEnv({ ...approved, REGISTRATION_MODE: "closed" }).REGISTRATION_MODE).toBe("closed");
    // Development and test stacks follow REGISTRATION_MODE directly.
    expect(loadEnv({ ...base, REGISTRATION_MODE: "open" }).REGISTRATION_MODE).toBe("open");
  });

  test("retention accepts only executable policy names", () => {
    const env = loadEnv({ ...base, RETENTION_EXECUTE_POLICIES: "expired_sessions, game_events" });
    expect(env.RETENTION_EXECUTE_POLICIES).toEqual(["expired_sessions", "game_events"]);
    for (const value of ["inactive_accounts", "everything"]) {
      expect(() => loadEnv({ ...base, RETENTION_EXECUTE_POLICIES: value })).toThrow(/RETENTION_EXECUTE_POLICIES/);
    }
    expect(() => loadEnv({ ...base, DELETION_LEDGER_KEY: "short" })).toThrow(/DELETION_LEDGER_KEY/);
  });

  test("refuses test games and placeholder secrets in production", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production", ENABLE_TEST_GAMES: "true" })).toThrow(/ENABLE_TEST_GAMES/);
    const placeholder = `change-me-${"x".repeat(30)}`;
    expect(() => loadEnv({ ...base, NODE_ENV: "production", BETTER_AUTH_SECRET: placeholder })).toThrow(/placeholder/);
  });

  test("the registration rate limit defaults to 5 and can only be raised outside production", () => {
    expect(loadEnv(base).REGISTER_RATE_LIMIT_MAX).toBe(5);
    expect(loadEnv({ ...base, NODE_ENV: "test", REGISTER_RATE_LIMIT_MAX: "1000" }).REGISTER_RATE_LIMIT_MAX).toBe(1000);
    expect(loadEnv({ ...base, NODE_ENV: "production", REGISTER_RATE_LIMIT_MAX: "3" }).REGISTER_RATE_LIMIT_MAX).toBe(3);
    expect(() => loadEnv({ ...base, NODE_ENV: "production", REGISTER_RATE_LIMIT_MAX: "6" })).toThrow(
      /REGISTER_RATE_LIMIT_MAX/,
    );
    expect(() => loadEnv({ ...base, REGISTER_RATE_LIMIT_MAX: "0" })).toThrow(/REGISTER_RATE_LIMIT_MAX/);
  });

  test("error messages never echo secret values", () => {
    expect(() => loadEnv({ ...base, BETTER_AUTH_SECRET: "tiny-secret" })).toThrow();
    try {
      loadEnv({ ...base, BETTER_AUTH_SECRET: "tiny-secret" });
    } catch (error) {
      expect(String(error)).not.toContain("tiny-secret");
    }
  });
});
