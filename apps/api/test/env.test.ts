import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deprecatedEnvWarnings, legalLaunchWarnings, loadEnv } from "../src/env.ts";
import { loadOperatorConfig } from "../src/legal/config.ts";
import { approvedRegistry, fictionalOperator } from "./helpers/legal.ts";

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
    const approved = {
      ...production,
      COMPLIANCE_LAUNCH_APPROVED: "true",
      DELETION_LEDGER_KEY: "k".repeat(40),
      LEDGER_JOURNAL_DIR: "/var/lib/magdurlar/ledger",
    };
    // The owner's approval is necessary but not enough: the documents are drafts and no operator file exists.
    const blocked = loadEnv(approved);
    expect(blocked.REGISTRATION_MODE).toBe("closed");
    expect(blocked.LEGAL.blockers).toContain("operator_config_missing");
    expect(blocked.LEGAL.blockers).toContain("document_not_approved:terms");
    expect(legalLaunchWarnings(blocked)[0]).toContain("legal readiness blockers");
    // With approved documents and a complete operator file (fixtures) it opens, as the owner asked.
    const dir = mkdtempSync(join(tmpdir(), "legal-config-"));
    const file = join(dir, "operator.json");
    writeFileSync(file, JSON.stringify(fictionalOperator()));
    const ready = loadEnv({ ...approved, LEGAL_CONFIG_FILE: file }, { registry: approvedRegistry() });
    expect(ready.LEGAL.blockers).toEqual([]);
    expect(ready.REGISTRATION_MODE).toBe("open");
    expect(legalLaunchWarnings(ready)).toEqual([]);
    // Ready legal state without the launch approval stays closed, and so does "closed".
    expect(
      loadEnv({ ...production, LEGAL_CONFIG_FILE: file }, { registry: approvedRegistry() }).REGISTRATION_MODE,
    ).toBe("closed");
    expect(
      loadEnv({ ...approved, REGISTRATION_MODE: "closed", LEGAL_CONFIG_FILE: file }, { registry: approvedRegistry() })
        .REGISTRATION_MODE,
    ).toBe("closed");
    // Approval alone does not open registration.
    expect(loadEnv({ ...approved, REGISTRATION_MODE: "closed" }).REGISTRATION_MODE).toBe("closed");
    // Development and test stacks follow REGISTRATION_MODE directly.
    expect(loadEnv({ ...base, REGISTRATION_MODE: "open" }).REGISTRATION_MODE).toBe("open");
  });

  test("production without the ledger key cannot open registration, and says so", () => {
    const ready = {
      ...base,
      NODE_ENV: "production",
      REGISTRATION_MODE: "open",
      COMPLIANCE_LAUNCH_APPROVED: "true",
    };
    const dir = mkdtempSync(join(tmpdir(), "legal-config-"));
    const file = join(dir, "operator.json");
    writeFileSync(file, JSON.stringify(fictionalOperator()));
    const withoutKey = loadEnv({ ...ready, LEGAL_CONFIG_FILE: file }, { registry: approvedRegistry() });
    expect(withoutKey.LEGAL.blockers).toEqual([]);
    expect(withoutKey.REGISTRATION_MODE).toBe("closed");
    const warnings = legalLaunchWarnings(withoutKey);
    expect(warnings.some((w) => w.includes("DELETION_LEDGER_KEY"))).toBe(true);
    expect(warnings.some((w) => w.includes("LEDGER_JOURNAL_DIR"))).toBe(true);
    const withKey = loadEnv(
      { ...ready, LEGAL_CONFIG_FILE: file, DELETION_LEDGER_KEY: "k".repeat(40) },
      { registry: approvedRegistry() },
    );
    expect(withKey.REGISTRATION_MODE).toBe("open");
    // Outside production nothing changes, so development and tests keep working without a key.
    expect(loadEnv({ ...base, REGISTRATION_MODE: "open" }).REGISTRATION_MODE).toBe("open");
    expect(legalLaunchWarnings(loadEnv(base))).toEqual([]);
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
    expect(loadEnv({ ...base, NODE_ENV: "test", GLOBAL_RATE_LIMIT_MAX: "3000" }).GLOBAL_RATE_LIMIT_MAX).toBe(3000);
    expect(loadEnv(base).GLOBAL_RATE_LIMIT_MAX).toBe(300);
    expect(() => loadEnv({ ...base, NODE_ENV: "production", GLOBAL_RATE_LIMIT_MAX: "301" })).toThrow(
      /GLOBAL_RATE_LIMIT_MAX/,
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

describe("operator configuration file", () => {
  const write = (content: string) => {
    const file = join(mkdtempSync(join(tmpdir(), "legal-config-")), "operator.json");
    writeFileSync(file, content);
    return file;
  };

  test("unset, unreadable, malformed and invalid files are told apart and never echo their content", () => {
    expect(loadOperatorConfig("").state).toBe("unset");
    expect(loadOperatorConfig("/nonexistent/operator.json").state).toBe("unreadable");
    const malformed = loadOperatorConfig(write("{ not json"));
    expect(malformed.state).toBe("invalid");
    const secret = "Jane Q. Secret";
    const invalid = loadOperatorConfig(write(JSON.stringify({ schemaVersion: 1, controller: { legalName: secret } })));
    expect(invalid.state).toBe("invalid");
    expect(JSON.stringify(invalid)).not.toContain(secret);
  });

  test("a valid file loads; a missing or broken file keeps registration closed in production", () => {
    const valid = loadOperatorConfig(write(JSON.stringify(fictionalOperator())));
    expect(valid.state).toBe("ok");
    const production = {
      ...base,
      NODE_ENV: "production",
      REGISTRATION_MODE: "open",
      COMPLIANCE_LAUNCH_APPROVED: "true",
    };
    for (const LEGAL_CONFIG_FILE of ["", "/nonexistent.json", write("{}")]) {
      const env = loadEnv({ ...production, LEGAL_CONFIG_FILE }, { registry: approvedRegistry() });
      expect(env.REGISTRATION_MODE).toBe("closed");
      expect(env.LEGAL.blockers.some((b) => b.startsWith("operator_config"))).toBe(true);
    }
  });

  test("placeholders from the shipped example do not count as configured", () => {
    const path = `${import.meta.dir}/../../../infrastructure/legal-config.example.json`;
    const load = loadOperatorConfig(path);
    expect(load.state).toBe("ok");
    const env = loadEnv(
      {
        ...base,
        NODE_ENV: "production",
        REGISTRATION_MODE: "open",
        COMPLIANCE_LAUNCH_APPROVED: "true",
        LEGAL_CONFIG_FILE: path,
      },
      { registry: approvedRegistry() },
    );
    expect(env.LEGAL.blockers).toContain("operator_placeholder");
    expect(env.REGISTRATION_MODE).toBe("closed");
  });
});
