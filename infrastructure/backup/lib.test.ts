import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIB = join(import.meta.dir, "lib.sh");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function backupDir(): string {
  const d = mkdtempSync(join(tmpdir(), "mg-backup-lock-"));
  dirs.push(d);
  return d;
}

/** A script that takes the lock, works for a moment inside a mutual-exclusion probe, and releases it. */
const worker = (dir: string) => `
  set -uo pipefail
  source "${LIB}"
  BACKUP_DIR="${dir}"
  trap release_lock EXIT
  acquire_lock
  if ! mkdir "${dir}/in-section" 2>/dev/null; then echo VIOLATION; exit 0; fi
  sleep 0.6
  rmdir "${dir}/in-section"
  echo OK
`;

describe("backup lock", () => {
  test("simultaneous takeover of one stale lock: exactly one proceeds at a time", async () => {
    const dir = backupDir();
    mkdirSync(join(dir, ".lock"));
    writeFileSync(join(dir, ".lock", "pid"), "999999|Thu Jan  1 00:00:00 1970");
    const procs = Array.from({ length: 8 }, () =>
      Bun.spawn(["bash", "-c", worker(dir)], { stdout: "pipe", stderr: "pipe" }),
    );
    const results = await Promise.all(
      procs.map(async (p) => ({ out: await new Response(p.stdout).text(), code: await p.exited })),
    );
    expect(results.some((r) => r.out.includes("VIOLATION"))).toBe(false);
    expect(results.some((r) => r.out.includes("OK"))).toBe(true);
    for (const r of results) expect([0, 75]).toContain(r.code);
  });

  test("a live owner keeps the lock (exit 75); a reused pid with another start time does not", () => {
    const dir = backupDir();
    const holder = Bun.spawn(["sleep", "30"]);
    try {
      const start = Bun.spawnSync(["bash", "-c", `source "${LIB}"; proc_id ${holder.pid}`]).stdout.toString();
      mkdirSync(join(dir, ".lock"));
      writeFileSync(join(dir, ".lock", "pid"), start);
      const blocked = Bun.spawnSync(["bash", "-c", worker(dir)], { stderr: "pipe", stdout: "pipe" });
      expect(blocked.exitCode).toBe(75);
      // The same pid number, but it started at another time: that is a different process.
      writeFileSync(join(dir, ".lock", "pid"), `${holder.pid}|Thu Jan  1 00:00:00 1970`);
      const taken = Bun.spawnSync(["bash", "-c", worker(dir)], { stderr: "pipe", stdout: "pipe" });
      expect(taken.stdout.toString()).toContain("OK");
    } finally {
      holder.kill();
    }
  });

  test("a lock without an owner pid is never taken over", () => {
    const dir = backupDir();
    mkdirSync(join(dir, ".lock"));
    const r = Bun.spawnSync(["bash", "-c", worker(dir)], { stderr: "pipe", stdout: "pipe" });
    expect(r.exitCode).toBe(75);
  }, 20_000);
});
