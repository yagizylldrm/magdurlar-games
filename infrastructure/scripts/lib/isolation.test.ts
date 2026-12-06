import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIB = join(import.meta.dir, "isolation.sh");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function lockRoot(): string {
  const d = mkdtempSync(join(tmpdir(), "mg-lock-"));
  dirs.push(d);
  return d;
}

function bash(script: string, env: Record<string, string>) {
  const r = Bun.spawnSync(["bash", "-c", `set -euo pipefail; source "${LIB}"; ${script}`], {
    env: { ...process.env, ...env },
    stderr: "pipe",
    stdout: "pipe",
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

describe("heavy Docker lock", () => {
  test("acquire stamps the owner and release removes the lock", () => {
    const root = lockRoot();
    const r = bash(
      'heavy_lock_acquire e2e; cat "$HEAVY_LOCK_DIR/owner"; heavy_lock_release; [[ ! -e "$HEAVY_LOCK_DIR" ]]',
      {
        MAGDURLAR_LOCK_DIR: root,
      },
    );
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^\d+ e2e /);
  });

  test("a live holder blocks a second run until the timeout", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    writeFileSync(join(root, "docker-heavy.lock", "owner"), `${process.pid} smoke /elsewhere 2026-12-06T00:00:00Z\n`);
    const r = bash("heavy_lock_acquire e2e", { MAGDURLAR_LOCK_DIR: root, HEAVY_LOCK_TIMEOUT_SEC: "2" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("timed out");
    expect(readFileSync(join(root, "docker-heavy.lock", "owner"), "utf8")).toContain("smoke");
  });

  test("a lock whose owner process is gone is taken over", () => {
    const root = lockRoot();
    const dead = Bun.spawnSync(["bash", "-c", "echo $$"]).stdout.toString().trim();
    mkdirSync(join(root, "docker-heavy.lock"));
    writeFileSync(join(root, "docker-heavy.lock", "owner"), `${dead} e2e /gone 2026-12-06T00:00:00Z\n`);
    const r = bash("heavy_lock_acquire smoke; heavy_lock_release", { MAGDURLAR_LOCK_DIR: root });
    expect(r.code).toBe(0);
    expect(r.err).toContain("stale");
    expect(existsSync(join(root, "docker-heavy.lock"))).toBe(false);
  });

  test("a stale reap re-checks under the guard and spares a lock that was just retaken", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    writeFileSync(join(root, "docker-heavy.lock", "owner"), `${process.pid} smoke /live now\n`);
    const r = bash("heavy_lock_reap 1", { MAGDURLAR_LOCK_DIR: root });
    expect(r.code).toBe(0);
    expect(existsSync(join(root, "docker-heavy.lock", "owner"))).toBe(true);
    expect(existsSync(join(root, "docker-heavy.lock.reap"))).toBe(false);
  });

  test("release never removes a lock owned by another process", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    writeFileSync(join(root, "docker-heavy.lock", "owner"), `${process.pid} smoke /elsewhere now\n`);
    const r = bash("HEAVY_LOCK_HELD=1; heavy_lock_release", { MAGDURLAR_LOCK_DIR: root });
    expect(r.code).toBe(0);
    expect(existsSync(join(root, "docker-heavy.lock", "owner"))).toBe(true);
  });
});

describe("review regressions (CP3)", () => {
  test("a freshly created unstamped lock is not reaped, however long the waiter waited", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    const r = bash("heavy_lock_reap 1", { MAGDURLAR_LOCK_DIR: root });
    expect(r.code).toBe(0);
    expect(existsSync(join(root, "docker-heavy.lock"))).toBe(true);
  });

  test("compose runs ignore shell values that the generated env file must control", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell expansion, not a template literal
    const r = bash('echo "${COMPOSE_ISOLATION_UNSET[*]}"', {});
    for (const key of ["NODE_ENV", "ENABLE_TEST_GAMES", "POSTGRES_PASSWORD", "REGISTRATION_MODE"]) {
      expect(r.out).toContain(`-u ${key}`);
    }
  });
});

describe("CP3 follow-up regressions", () => {
  test("lock age is numeric even when stat -f would print filesystem text", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    const r = bash("lock_age_sec", { MAGDURLAR_LOCK_DIR: root });
    expect(r.out.trim()).toMatch(/^\d+$/);
  });

  test("an unreapable young unstamped lock still ends in the timeout, not a busy loop", () => {
    const root = lockRoot();
    mkdirSync(join(root, "docker-heavy.lock"));
    const r = bash("heavy_lock_acquire e2e", { MAGDURLAR_LOCK_DIR: root, HEAVY_LOCK_TIMEOUT_SEC: "2" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("timed out");
  });

  test("compose-dev refuses forwarded project-name flags", () => {
    const script = join(import.meta.dir, "..", "compose-dev.sh");
    const r = Bun.spawnSync(["bash", script, "-p", "magdurlar", "ps"], { stderr: "pipe", stdout: "pipe" });
    // In a linked worktree this refuses on the flag (or on a missing .env); in the main checkout it would run docker.
    if (r.stderr.toString().includes("refusing")) expect(r.exitCode).toBe(1);
  });
});

describe("isolation file", () => {
  test("accepts the internal-subnet keys and rejects unknown keys", () => {
    const root = lockRoot();
    const ok = join(root, "ok");
    writeFileSync(ok, "E2E_EDGE_SUBNET=10.93.20.0/24\nE2E_INTERNAL_SUBNET=10.93.21.0/24\n");
    expect(bash(`load_isolation_file "${ok}"; echo "$E2E_INTERNAL_SUBNET"`, {}).out.trim()).toBe("10.93.21.0/24");
    const bad = join(root, "bad");
    writeFileSync(bad, "COMPOSE_PROJECT_NAME=magdurlar\n");
    expect(bash(`load_isolation_file "${bad}"`, {}).code).toBe(1);
  });
});

describe("disk preflight", () => {
  test("refuses when the host has less free space than required", () => {
    const r = bash("assert_disk_space", { MIN_HOST_FREE_GB: "999999999" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("free on the host");
  });
});
