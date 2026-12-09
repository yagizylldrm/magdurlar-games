import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ledgerHash } from "../../src/privacy/account-lifecycle.ts";
import {
  assertFresh,
  exportLedger,
  LedgerFileSchema,
  replayLedger,
  signLedgerBody,
  verifyLedgerFile,
} from "../../src/privacy/ledger.ts";
import { JOURNAL_FILE, LedgerJournal, parseJournal } from "../../src/privacy/ledger-journal.ts";
import { startGame } from "../helpers/game-flow.ts";
import {
  connectSocket,
  createUser,
  freshIp,
  http,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

const KEY = "integration-test-ledger-key-0123456789";
const OTHER_KEY = "another-ledger-key-0123456789abcdefghij";
const PASSWORD = "correct-horse-battery";
let ctx: TestContext;
const dirs: string[] = [];

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "mg-ledger-"));
  dirs.push(dir);
  return dir;
};

beforeAll(async () => {
  ctx = await startTestServer();
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const parsed = async () => LedgerFileSchema.parse(JSON.parse(JSON.stringify(await exportLedger(ctx.prisma, KEY))));

describe("signed ledger files", () => {
  test("a fresh export verifies; edits, a foreign key and truncation do not", async () => {
    const user = await createUser(ctx, "signed");
    await ctx.server.accounts.deleteAccount(user.id);
    const file = await parsed();
    expect(() => verifyLedgerFile(file, KEY)).not.toThrow();

    const extra = {
      ...file,
      entries: [...file.entries, { userIdHmac: "a".repeat(64), deletedAt: new Date().toISOString() }],
    };
    expect(() => verifyLedgerFile(extra, KEY)).toThrow(/integrity/);
    expect(() => verifyLedgerFile({ ...file, entries: [] }, KEY)).toThrow(/integrity/);
    expect(() => verifyLedgerFile({ ...file, exportedAt: new Date(Date.now() + 1000).toISOString() }, KEY)).toThrow(
      /integrity/,
    );
    expect(() =>
      verifyLedgerFile(
        {
          ...file,
          holds: [
            {
              id: crypto.randomUUID(),
              subjectType: "USER",
              subjectId: "x",
              reference: "r",
              createdAt: file.exportedAt,
              releasedAt: null,
            },
          ],
        },
        KEY,
      ),
    ).toThrow(/integrity/);
    expect(() => verifyLedgerFile(file, OTHER_KEY)).toThrow(/DELETION_LEDGER_KEY/);
    expect(() => verifyLedgerFile(file, "")).toThrow(/DELETION_LEDGER_KEY/);
    // Recomputing the check value with a key the attacker invented still fails the MAC under the real key.
    expect(() => verifyLedgerFile({ ...file, mac: "0".repeat(64) }, KEY)).toThrow(/integrity/);
    expect(LedgerFileSchema.safeParse({ ...file, extra: 1 }).success).toBe(false);
    expect(LedgerFileSchema.safeParse({ ...file, version: 2 }).success).toBe(false);
  });

  test("a damaged file changes nothing", async () => {
    const gone = await createUser(ctx, "gone1");
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: gone.id } });
    await ctx.server.accounts.deleteAccount(gone.id);
    const file = await parsed();
    await ctx.prisma.user.create({ data: row });
    await ctx.prisma.accountDeletion.deleteMany();
    const broken = { ...file, entries: [] };
    await expect(replayLedger(ctx.prisma, ctx.server.accounts, KEY, broken)).rejects.toThrow(/integrity/);
    expect(await ctx.prisma.user.count()).toBe(1);
    expect(await ctx.prisma.accountDeletion.count()).toBe(0);
  });
});

describe("freshness", () => {
  test("old sources are refused unless accepted; the journal's heartbeat counts as coverage", async () => {
    const file = await parsed();
    const later = new Date(Date.parse(file.exportedAt) + 100 * 3_600_000);
    expect(() => assertFresh(file, null, { now: later })).toThrow(/older than 72 hours/);
    expect(() => assertFresh(file, null, { now: later, acceptStale: true })).not.toThrow();
    expect(() => assertFresh(file, null, { now: later, maxAgeHours: 200 })).not.toThrow();
    const journal = {
      entries: [],
      acknowledged: [],
      checkpoint: new Date(later.getTime() - 3_600_000).toISOString(),
      invalid: 0,
      incompleteTail: false,
      keyMismatch: false,
    };
    expect(assertFresh(file, journal, { now: later }).toISOString()).toBe(journal.checkpoint);
    expect(() =>
      assertFresh(file, null, { now: new Date(), requireCoversUntil: new Date(Date.parse(file.exportedAt) + 60_000) }),
    ).toThrow(/before the required/);
  });
});

describe("deletion journal", () => {
  test("lines are authenticated: edits, truncation and another key are all detected", () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    const a = { userIdHmac: "a".repeat(64), deletedAt: "2026-01-01T00:00:00.000Z" };
    journal.append(a);
    journal.append({ userIdHmac: "b".repeat(64), deletedAt: "2026-01-02T00:00:00.000Z" });
    journal.checkpoint(new Date("2026-01-03T00:00:00.000Z"));
    const text = readFileSync(join(dir, JOURNAL_FILE), "utf8");

    const ok = parseJournal(text, KEY);
    expect(ok).toMatchObject({
      invalid: 0,
      incompleteTail: false,
      keyMismatch: false,
      checkpoint: "2026-01-03T00:00:00.000Z",
    });
    expect(ok.entries).toHaveLength(2);

    const edited = parseJournal(text.replace("a".repeat(64), "c".repeat(64)), KEY);
    expect(edited.invalid).toBe(1);
    expect(edited.entries).toHaveLength(1);

    const cut = parseJournal(text.slice(0, text.length - 20), KEY);
    expect(cut.incompleteTail).toBe(true);
    expect(cut.entries).toHaveLength(2);

    const foreign = parseJournal(text, OTHER_KEY);
    expect(foreign.keyMismatch).toBe(true);
    expect(foreign.entries).toHaveLength(0);

    expect(parseJournal("", KEY)).toMatchObject({ invalid: 0, keyMismatch: false });
    expect(parseJournal("not json\n", KEY).invalid).toBe(1);
  });

  test("removing, reordering or inserting a line breaks the chain, even with a fresh checkpoint kept", () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    for (const c of ["1", "2", "3"]) {
      journal.append({ userIdHmac: c.repeat(64), deletedAt: "2026-01-01T00:00:00.000Z" });
    }
    journal.checkpoint(new Date("2026-02-01T00:00:00.000Z"));
    const lines = readFileSync(join(dir, JOURNAL_FILE), "utf8").trimEnd().split("\n");
    const join_ = (l: string[]) => `${l.join("\n")}\n`;
    const removed = parseJournal(join_([lines[0] as string, lines[2] as string, lines[3] as string]), KEY);
    expect(removed.invalid).toBeGreaterThan(0);
    const swapped = parseJournal(
      join_([lines[1] as string, lines[0] as string, lines[2] as string, lines[3] as string]),
      KEY,
    );
    expect(swapped.invalid).toBeGreaterThan(0);
    // The checkpoint alone, copied from a complete journal onto an incomplete one, does not verify either.
    const spliced = parseJournal(join_([lines[0] as string, lines[3] as string]), KEY);
    expect(spliced.invalid).toBeGreaterThan(0);
    expect(parseJournal(join_(lines), KEY).invalid).toBe(0);
  });

  test("a torn last line is cut off before the next append, and quarantine keeps what verified", () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: "a".repeat(64), deletedAt: "2026-01-01T00:00:00.000Z" });
    writeFileSync(join(dir, JOURNAL_FILE), `${readFileSync(join(dir, JOURNAL_FILE), "utf8")}{"v":2,"t":"dele`);
    expect(journal.read().incompleteTail).toBe(true);
    journal.append({ userIdHmac: "b".repeat(64), deletedAt: "2026-01-02T00:00:00.000Z" });
    expect(journal.read()).toMatchObject({ invalid: 0, incompleteTail: false });
    expect(journal.read().entries).toHaveLength(2);

    const text = readFileSync(join(dir, JOURNAL_FILE), "utf8");
    writeFileSync(join(dir, JOURNAL_FILE), text.replace("a".repeat(64), "c".repeat(64)));
    expect(journal.read().invalid).toBe(1);
    const { moved, kept } = journal.quarantine();
    expect(moved).not.toBeNull();
    expect(kept).toBe(1);
    expect(journal.read()).toMatchObject({ invalid: 0 });
    expect(readFileSync(moved as string, "utf8")).toContain("c".repeat(64));
  });

  test("file and directory are private, and sync adds only what is missing", () => {
    const dir = join(tmp(), "nested");
    const journal = new LedgerJournal(dir, KEY);
    const entry = { userIdHmac: "d".repeat(64), deletedAt: "2026-02-01T00:00:00.000Z" };
    expect(journal.syncFrom([entry])).toBe(1);
    expect(journal.syncFrom([entry])).toBe(0);
    const mode = (path: string) =>
      Bun.spawnSync([
        "stat",
        process.platform === "darwin" ? "-f" : "-c",
        process.platform === "darwin" ? "%Lp" : "%a",
        path,
      ])
        .stdout.toString()
        .trim();
    expect(mode(dir)).toBe("700");
    expect(mode(join(dir, JOURNAL_FILE))).toBe("600");
  });

  test("a deletion through the API is written to the journal, without any user id", async () => {
    const dir = tmp();
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      const user = await createUser(server, "journaled");
      const del = await http(server, "POST", "/api/me/delete", {
        cookie: user.cookie,
        body: { password: PASSWORD, confirmation: user.username },
      });
      expect(del.status).toBe(200);
      const text = readFileSync(join(dir, JOURNAL_FILE), "utf8");
      expect(text).toContain(ledgerHash(KEY, user.id));
      expect(text).not.toContain(user.id);
      expect(text).not.toContain(user.username);
      expect(parseJournal(text, KEY).entries.map((e) => e.userIdHmac)).toEqual([ledgerHash(KEY, user.id)]);
    } finally {
      await server.stop();
    }
  });

  test("a deletion the journal missed (crash after commit) is added at the next start", async () => {
    const dir = tmp();
    const user = await createUser(ctx, "crashgap");
    await ctx.server.accounts.deleteAccount(user.id);
    expect(new LedgerJournal(dir, KEY).read().entries).toHaveLength(0);
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()?.synced).toBe(1);
      expect(new LedgerJournal(dir, KEY).read().entries.map((e) => e.userIdHmac)).toEqual([ledgerHash(KEY, user.id)]);
    } finally {
      await server.stop();
    }
  });
});

describe("restoring a backup that predates deletions and holds", () => {
  const COPY = ["user", "account", "session", "room", "room_member", "game_session", "game_event", "legal_acceptance"];

  async function snapshot() {
    for (const t of COPY)
      await ctx.prisma.$executeRawUnsafe(
        `DROP TABLE IF EXISTS "bk_${t}"; CREATE TABLE "bk_${t}" AS SELECT * FROM "${t}"`,
      );
  }
  async function restoreSnapshot() {
    await ctx.prisma.$executeRawUnsafe(
      'TRUNCATE "game_event","game_session","room_member","room","session","account","verification","user","account_deletion","legal_hold","legal_acceptance" CASCADE',
    );
    for (const t of COPY) await ctx.prisma.$executeRawUnsafe(`INSERT INTO "${t}" SELECT * FROM "bk_${t}"`);
  }

  test("deleted accounts go again, holds return, others' history survives, old sessions are dead, replay is idempotent", async () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    // Alice and Bob play a finished game; Carol is an unrelated account.
    const t = await startGame(ctx, "dama", 2);
    const [alice, bob] = t.seats.map((s) => s.user);
    await t.actOk(1, { type: "resign" });
    t.close();
    const carol = await createUser(ctx, "carol");
    const dave = await createUser(ctx, "dave");
    await snapshot();

    // After the backup: Alice is erased, Dave is erased too, and a hold is placed on Carol.
    await ctx.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() + 86_400_000) } });
    for (const gone of [alice, dave])
      expect(await ctx.server.accounts.deleteAccount((gone as { id: string }).id)).toBe("deleted");
    const hold = await ctx.prisma.legalHold.create({
      data: { subjectType: "USER", subjectId: carol.id, reference: "case-9" },
    });
    const file = await parsed();
    journal.syncFrom(file.entries);
    const gamesAfter = await ctx.prisma.gameSession.count();

    // Disaster: the old database comes back, with its old ledger and no hold.
    await restoreSnapshot();
    expect(await ctx.prisma.user.count({ where: { id: { in: [(alice as { id: string }).id, dave.id] } } })).toBe(2);
    expect(await ctx.prisma.legalHold.count()).toBe(0);

    // Old sessions are made unusable first (restore step 3), so nobody is silently signed back in.
    await ctx.prisma.$executeRawUnsafe(`UPDATE session SET "expiresAt" = now() AT TIME ZONE 'utc'`);
    expect((await http(ctx, "GET", "/api/me", { cookie: dave.cookie })).status).toBe(401);

    // Reconcile with the signed snapshot plus the journal.
    const result = await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file, journal.read().entries);
    expect(result).toEqual({ listed: 2, deleted: 2, held: 0, heldHashes: [] });
    const left = await ctx.prisma.user.findMany({ select: { id: true } });
    expect(left.map((u) => u.id).sort()).toEqual([bob?.id, carol.id].filter(Boolean).sort() as string[]);
    // The hold is back, with its original identity, and still active.
    expect(await ctx.prisma.legalHold.findUnique({ where: { id: hold.id } })).toMatchObject({
      reference: "case-9",
      releasedAt: null,
    });
    // Bob's side of the finished game is still there; only the stand-in for Alice changed.
    expect(await ctx.prisma.gameSession.count()).toBe(gamesAfter);
    expect(await ctx.prisma.user.findUnique({ where: { id: bob?.id } })).not.toBeNull();
    // Deleted accounts cannot sign in or be found by id.
    expect(
      (await http(ctx, "POST", "/api/login", { body: { username: dave.username, password: PASSWORD }, ip: freshIp() }))
        .status,
    ).toBe(401);
    // Idempotent.
    expect(await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file, journal.read().entries)).toEqual({
      listed: 2,
      deleted: 0,
      held: 0,
      heldHashes: [],
    });
    for (const t of COPY) await ctx.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "bk_${t}"`);
  });

  test("a restored account under a legal hold is kept, reported, and the restore stays pending", async () => {
    const held = await createUser(ctx, "heldrestore");
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: held.id } });
    await ctx.server.accounts.deleteAccount(held.id);
    const file = await parsed();
    // Back in the database, and now under a hold that was placed in the meantime.
    await ctx.prisma.user.create({ data: row });
    await ctx.prisma.legalHold.create({ data: { subjectType: "USER", subjectId: held.id, reference: "case-1" } });
    const result = await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file);
    expect(result).toEqual({ listed: 1, deleted: 0, held: 1, heldHashes: [ledgerHash(KEY, held.id)] });
    expect(await ctx.prisma.user.findUnique({ where: { id: held.id } })).not.toBeNull();
  });
});

describe("maintenance mode", () => {
  test("a restore marker keeps every route but health closed, refuses sockets, and clears only after reconciliation", async () => {
    const dir = tmp();
    new LedgerJournal(dir, KEY).markRestorePending("restore of backup-test");
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      for (const [method, path] of [
        ["GET", "/api/config"],
        ["GET", "/api/games"],
        ["POST", "/api/login"],
        ["POST", "/api/register"],
      ] as const) {
        const res = await http<{ error?: { code: string } }>(server, method, path, {
          body: method === "POST" ? {} : undefined,
        });
        expect(res.status).toBe(503);
        expect(res.body?.error?.code).toBe("MAINTENANCE");
      }
      const health = await fetch(`${server.baseUrl}/api/health/ready`);
      expect(health.status).toBe(503);
      expect(await health.json()).toEqual({ status: "restore_pending" });
      expect((await fetch(`${server.baseUrl}/api/health/live`)).status).toBe(200);
      await expect(connectSocket(server, undefined)).rejects.toThrow();
    } finally {
      await server.stop();
    }
    new LedgerJournal(dir, KEY).clearRestorePending();
    const open = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect((await http(open, "GET", "/api/games")).status).toBe(200);
      expect((await fetch(`${open.baseUrl}/api/health/ready`)).status).toBe(200);
    } finally {
      await open.stop();
    }
  });

  test("an older database that holds an account the journal says was deleted is refused without any marker", async () => {
    const dir = tmp();
    const user = await createUser(ctx, "stalerow");
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    await ctx.server.accounts.deleteAccount(user.id);
    new LedgerJournal(dir, KEY).syncFrom(
      (await ctx.prisma.accountDeletion.findMany()).map((r) => ({
        userIdHmac: r.userIdHmac,
        deletedAt: r.deletedAt.toISOString(),
      })),
    );
    // The restore: the account is back and the database's own ledger is gone.
    await ctx.prisma.user.create({ data: row });
    await ctx.prisma.accountDeletion.deleteMany();
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()).toMatchObject({ maintenance: "deleted_accounts_present", resurrected: 1 });
      expect((await http(server, "POST", "/api/register", { body: {} })).status).toBe(503);
      expect(await (await fetch(`${server.baseUrl}/api/health/ready`)).json()).toEqual({
        status: "deleted_accounts_present",
      });
    } finally {
      await server.stop();
    }
  });

  test("a journal written with another key does not silently pass: it is reported", async () => {
    const dir = tmp();
    new LedgerJournal(dir, OTHER_KEY).append({ userIdHmac: "e".repeat(64), deletedAt: "2026-03-01T00:00:00.000Z" });
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()?.journalProblems).toMatchObject({ keyMismatch: true });
    } finally {
      await server.stop();
    }
    truncateSync(join(dir, JOURNAL_FILE), 5);
    writeFileSync(join(dir, JOURNAL_FILE), "{");
    expect(new LedgerJournal(dir, KEY).read().incompleteTail).toBe(true);
  });
});

describe("review findings", () => {
  test("a journal with a line that does not verify keeps the API closed", async () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: "a".repeat(64), deletedAt: "2026-03-01T00:00:00.000Z" });
    const text = readFileSync(join(dir, JOURNAL_FILE), "utf8");
    writeFileSync(join(dir, JOURNAL_FILE), text.replace("a".repeat(64), "d".repeat(64)));
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()).toMatchObject({ maintenance: "journal_damaged" });
      expect((await http(server, "POST", "/api/register", { body: {} })).status).toBe(503);
    } finally {
      await server.stop();
    }
    // The operator sets the damaged file aside; what verified carries over and the API opens.
    new LedgerJournal(dir, KEY).quarantine();
    const again = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(again.server.ledgerCheck()?.maintenance).toBeNull();
    } finally {
      await again.stop();
    }
  });

  test("a deletion whose journal write failed is added before the next checkpoint", async () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    const user = await createUser(ctx, "missedwrite");
    await ctx.server.accounts.deleteAccount(user.id);
    expect(journal.read().entries).toHaveLength(0);
    const { syncJournalFromDatabase } = await import("../../src/privacy/ledger-guard.ts");
    expect(await syncJournalFromDatabase(ctx.prisma, journal)).toBeGreaterThan(0);
    expect(journal.read().entries.map((e) => e.userIdHmac)).toContain(ledgerHash(KEY, user.id));
  });

  test("an active hold row does not reopen the API: only the operator's recorded acknowledgement does", async () => {
    const dir = tmp();
    const user = await createUser(ctx, "heldopen");
    await ctx.prisma.legalHold.create({
      data: { id: crypto.randomUUID(), subjectType: "USER", subjectId: user.id, reference: "case-x" },
    });
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: ledgerHash(KEY, user.id), deletedAt: new Date().toISOString() });
    const closed = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      // A restored old database can carry a hold that was lifted later: the row alone proves nothing.
      expect(closed.server.ledgerCheck()).toMatchObject({ maintenance: "deleted_accounts_present", resurrected: 1 });
    } finally {
      await closed.stop();
    }
    journal.acknowledge([ledgerHash(KEY, user.id)]);
    const open = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(open.server.ledgerCheck()).toMatchObject({ maintenance: null, resurrected: 0, held: 1 });
    } finally {
      await open.stop();
    }
  });

  test("an account held through a room or game (no direct user hold) can be acknowledged too", async () => {
    const dir = tmp();
    const user = await createUser(ctx, "roomheld");
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: ledgerHash(KEY, user.id), deletedAt: new Date().toISOString() });
    journal.acknowledge([ledgerHash(KEY, user.id), ledgerHash(KEY, user.id)]); // twice: recorded once
    expect(journal.read().acknowledged).toHaveLength(1);
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()?.maintenance).toBeNull();
    } finally {
      await server.stop();
    }
  });

  test("holds-only replay restores a hold and deletes nothing", async () => {
    const user = await createUser(ctx, "holdsonly");
    await ctx.prisma.legalHold.create({
      data: { id: crypto.randomUUID(), subjectType: "USER", subjectId: user.id, reference: "case-y" },
    });
    const withHold = await parsed();
    await ctx.prisma.legalHold.deleteMany();
    const file = signLedgerBody(KEY, {
      ...withHold,
      entries: [{ userIdHmac: ledgerHash(KEY, user.id), deletedAt: new Date().toISOString() }],
    });
    const result = await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file, [], true);
    expect(result).toEqual({ listed: 0, deleted: 0, held: 0, heldHashes: [] });
    expect(await ctx.prisma.legalHold.count()).toBe(1);
    expect(await ctx.prisma.user.count({ where: { id: user.id } })).toBe(1);
  });
});

describe("closure review findings", () => {
  test("a last line that lost only its newline but authenticates is kept, not cut off", () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: "a".repeat(64), deletedAt: "2026-01-01T00:00:00.000Z" });
    journal.append({ userIdHmac: "b".repeat(64), deletedAt: "2026-01-02T00:00:00.000Z" });
    const file = join(dir, JOURNAL_FILE);
    writeFileSync(file, readFileSync(file, "utf8").trimEnd());
    expect(journal.read()).toMatchObject({ invalid: 0, incompleteTail: false });
    journal.checkpoint(new Date("2026-01-03T00:00:00.000Z"));
    const after = journal.read();
    expect(after.invalid).toBe(0);
    expect(after.entries.map((e) => e.userIdHmac)).toEqual(["a".repeat(64), "b".repeat(64)]);
  });

  test("quarantine swaps the file in one step, keeps the evidence and the acknowledgements", () => {
    const dir = tmp();
    const journal = new LedgerJournal(dir, KEY);
    journal.append({ userIdHmac: "a".repeat(64), deletedAt: "2026-01-01T00:00:00.000Z" });
    journal.append({ userIdHmac: "b".repeat(64), deletedAt: "2026-01-02T00:00:00.000Z" });
    journal.acknowledge(["a".repeat(64)]);
    const file = join(dir, JOURNAL_FILE);
    writeFileSync(file, readFileSync(file, "utf8").replace("b".repeat(64), "e".repeat(64)));
    const original = readFileSync(file, "utf8");
    const { moved, kept } = journal.quarantine();
    expect(kept).toBe(1);
    expect(readFileSync(moved as string, "utf8")).toBe(original);
    const read = journal.read();
    expect(read).toMatchObject({ invalid: 0, incompleteTail: false });
    expect(read.acknowledged).toEqual(["a".repeat(64)]);
    expect(Bun.spawnSync(["ls", dir]).stdout.toString()).not.toContain(".tmp");
  });

  test("a restore in progress is never signed as fresh: no checkpoint is written at start", async () => {
    const dir = tmp();
    new LedgerJournal(dir, KEY).markRestorePending("test restore");
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      expect(server.server.ledgerCheck()).toMatchObject({ maintenance: "restore_pending" });
      expect(new LedgerJournal(dir, KEY).read().checkpoint).toBeNull();
    } finally {
      await server.stop();
    }
  });

  test("a restore marker is obeyed even when the ledger key is missing", async () => {
    const dir = tmp();
    new LedgerJournal(dir, KEY).markRestorePending("test restore");
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir, DELETION_LEDGER_KEY: "" });
    try {
      expect((await http(server, "GET", "/api/me")).status).toBe(503);
      expect((await http(server, "GET", "/api/health/ready")).body).toEqual({ status: "restore_pending" });
    } finally {
      await server.stop();
    }
  });

  test("while maintenance lasts the retention scheduler does not start", async () => {
    const dir = tmp();
    new LedgerJournal(dir, KEY).markRestorePending("test restore");
    const closed = await startTestServer({ LEDGER_JOURNAL_DIR: dir, RETENTION_MODE: "dry-run" });
    try {
      expect(closed.server.retention.isScheduled()).toBe(false);
    } finally {
      await closed.stop();
    }
    new LedgerJournal(dir, KEY).clearRestorePending();
    const open = await startTestServer({ LEDGER_JOURNAL_DIR: dir, RETENTION_MODE: "dry-run" });
    try {
      expect(open.server.retention.isScheduled()).toBe(true);
    } finally {
      await open.stop();
    }
  });

  test("an erasure whose journal write fails closes the API (readiness 503) instead of claiming durability", async () => {
    const dir = tmp();
    const server = await startTestServer({ LEDGER_JOURNAL_DIR: dir });
    try {
      const user = await createUser(server, "nojournal");
      const file = join(dir, JOURNAL_FILE);
      chmodSync(file, 0o400); // the journal can no longer be written
      try {
        expect(await server.server.accounts.deleteAccount(user.id)).toBe("deleted");
      } finally {
        chmodSync(file, 0o600);
      }
      const ready = await http(server, "GET", "/api/health/ready");
      expect(ready.status).toBe(503);
      expect(ready.body).toEqual({ status: "journal_write_failed" });
      expect((await http(server, "GET", "/api/me")).status).toBe(503);
    } finally {
      await server.stop();
    }
  });

  describe("restore pre-flight (check-sources)", () => {
    const run = async (args: string[]) => {
      const file = await parsed();
      const r = Bun.spawnSync(["bun", "src/privacy/ledger-cli.ts", "check-sources", "-", ...args], {
        stdin: new TextEncoder().encode(JSON.stringify(file)),
        // The CLI validates the whole environment, so the test supplies what it needs instead of inheriting it.
        env: {
          ...process.env,
          PUBLIC_ORIGIN: "http://localhost:3000",
          DATABASE_URL: "postgresql://unused:unused@127.0.0.1:5432/unused",
          REDIS_URL: "redis://127.0.0.1:6379/0",
          BETTER_AUTH_SECRET: "t".repeat(40),
          DELETION_LEDGER_KEY: KEY,
        },
        cwd: join(import.meta.dir, "..", ".."),
      });
      return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString(), exportedAt: file.exportedAt };
    };

    test("a source that is not newer than the backup's own ledger is refused", async () => {
      const later = new Date(Date.now() + 3_600_000).toISOString();
      const r = await run(["--newer-than", later]);
      expect(r.code).toBe(4);
      expect(r.err).toContain("not after the backup");
    });

    test("a source newer than the backup passes", async () => {
      const earlier = new Date(Date.now() - 3_600_000).toISOString();
      expect((await run(["--newer-than", earlier])).code).toBe(0);
    });

    test("a journal heartbeat supplied separately counts as coverage", async () => {
      const heartbeat = new Date(Date.now() + 2 * 3_600_000).toISOString();
      const covers = new Date(Date.now() + 90 * 60_000).toISOString();
      expect((await run(["--covers-until", covers])).code).toBe(4);
      expect((await run(["--covers-until", covers, "--extra-checkpoint", heartbeat])).code).toBe(0);
    });

    test("an option without its value, or with a bad one, is refused instead of switching the check off", async () => {
      expect((await run(["--covers-until"])).code).toBe(4);
      expect((await run(["--max-age-hours", "soon"])).code).toBe(4);
      expect((await run(["--newer-than", "yesterday-ish"])).code).toBe(4);
    });
  });

  describe("independent hold register", () => {
    test("creates, releases and re-activates holds exactly as the register says, and is idempotent", async () => {
      const { applyHoldRegister, HoldRegisterSchema } = await import("../../src/privacy/ledger.ts");
      const user = await createUser(ctx, "registered");
      const kept = await ctx.prisma.legalHold.create({
        data: { subjectType: "USER", subjectId: user.id, reference: "old", releasedAt: new Date() },
      });
      const lifted = await ctx.prisma.legalHold.create({
        data: { subjectType: "USER", subjectId: user.id, reference: "to-lift" },
      });
      const newId = crypto.randomUUID();
      const register = HoldRegisterSchema.parse({
        holds: [
          {
            id: newId,
            subjectType: "USER",
            subjectId: user.id,
            reference: "new",
            createdAt: new Date().toISOString(),
            releasedAt: null,
          },
          {
            id: kept.id,
            subjectType: "USER",
            subjectId: user.id,
            reference: "old",
            createdAt: kept.createdAt.toISOString(),
            releasedAt: null,
          },
          {
            id: lifted.id,
            subjectType: "USER",
            subjectId: user.id,
            reference: "to-lift",
            createdAt: lifted.createdAt.toISOString(),
            releasedAt: new Date().toISOString(),
          },
        ],
      });
      expect(await applyHoldRegister(ctx.prisma, register)).toEqual({
        listed: 3,
        created: 1,
        released: 1,
        activated: 1,
      });
      expect((await ctx.prisma.legalHold.findUniqueOrThrow({ where: { id: kept.id } })).releasedAt).toBeNull();
      expect((await ctx.prisma.legalHold.findUniqueOrThrow({ where: { id: lifted.id } })).releasedAt).not.toBeNull();
      expect(await ctx.prisma.legalHold.count({ where: { id: newId, releasedAt: null } })).toBe(1);
      expect(await applyHoldRegister(ctx.prisma, register)).toEqual({
        listed: 3,
        created: 0,
        released: 0,
        activated: 0,
      });
    });

    test("a register with unknown fields or bad values is refused by the schema", async () => {
      const { HoldRegisterSchema } = await import("../../src/privacy/ledger.ts");
      expect(HoldRegisterSchema.safeParse({ holds: [], extra: 1 }).success).toBe(false);
      expect(HoldRegisterSchema.safeParse({ holds: [{ id: "x" }] }).success).toBe(false);
      expect(HoldRegisterSchema.safeParse({ holds: [] }).success).toBe(true);
    });
  });
});
