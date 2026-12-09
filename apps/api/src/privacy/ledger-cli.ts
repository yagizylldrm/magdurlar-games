/**
 * Operator tool for backups and restores (docs/phase6/BACKUP-RUNBOOK.md). Inside the api image:
 *
 *   bun apps/api/src/privacy/ledger-cli.ts export                    signed ledger snapshot on stdout
 *   bun apps/api/src/privacy/ledger-cli.ts verify <file|->           key and integrity check, no database
 *   bun apps/api/src/privacy/ledger-cli.ts verify-journal <file|->  authenticate journal lines, no database
 *   bun apps/api/src/privacy/ledger-cli.ts import-journal <file|->   add authenticated lines the journal lacks
 *   bun apps/api/src/privacy/ledger-cli.ts check-sources <file|-> [--newer-than ISO] [--extra-checkpoint ISO] [options]
 *   bun apps/api/src/privacy/ledger-cli.ts check-holds|apply-holds <file|->   the operator's own hold register
 *   bun apps/api/src/privacy/ledger-cli.ts status                    state for monitoring, no secrets
 *   bun apps/api/src/privacy/ledger-cli.ts mark-restore-pending <reason>
 *   bun apps/api/src/privacy/ledger-cli.ts quarantine-journal   set a damaged journal aside, keep its verified lines
 *   bun apps/api/src/privacy/ledger-cli.ts reconcile <file|-> [options]  (--holds-only: only restore legal holds)
 *
 * reconcile (alias: replay) deletes again every restored account the sources list, restores legal holds, and
 * only then lifts the restore marker. Options:
 *   --max-age-hours N        refuse sources older than N hours (default 72)
 *   --covers-until ISO       refuse unless the sources are known complete up to that time (the failure)
 *   --accept-stale           accept sources older than the limit, knowingly
 *   --accept-journal-damage  go on although some journal lines could not be verified (those are ignored)
 *   --acknowledge-held       lift the marker although restored accounts were held and not erased
 *   --keep-marker            do not lift the marker (an earlier source of several; the last run lifts it)
 *
 * Exit status: 0 done; 2 usage; 3 held accounts came back and were not erased (marker stays); 4 refused,
 * nothing changed (wrong key, damaged or stale file, damaged journal).
 */
import { createPrismaClient } from "@magdurlar/database";
import { createAppServer } from "../app.ts";
import { loadEnv } from "../env.ts";
import { createRedis } from "../infra/redis.ts";
import { ledgerHash } from "./account-lifecycle.ts";
import {
  applyHoldRegister,
  assertFresh,
  exportLedger,
  HoldRegisterSchema,
  type LedgerFile,
  LedgerFileSchema,
  replayLedger,
  verifyLedgerFile,
} from "./ledger.ts";
import { type JournalRead, LedgerJournal, parseJournal } from "./ledger-journal.ts";

const EXIT_HELD = 3;
const EXIT_REFUSED = 4;

function usage(): never {
  console.error(
    "usage: ledger-cli.ts export | verify <file|-> | verify-journal <file|-> | import-journal <file|-> | quarantine-journal | status | mark-restore-pending <reason> | reconcile <file|-> [options]",
  );
  process.exit(2);
}

function flag(args: string[], name: string): boolean {
  return args.includes(name);
}
/** The value after a flag. A flag given without a value is an error, not "not given": it must not switch a check off. */
function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

function dateOption(args: string[], name: string): Date | undefined {
  const raw = option(args, name);
  if (raw === undefined) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new Error(`${name} is not a date: ${raw}`);
  return date;
}

function freshnessFrom(file: LedgerFile, read: JournalRead | null, options: string[]): Date {
  const covers = dateOption(options, "--covers-until");
  const extra = dateOption(options, "--extra-checkpoint");
  const newerThan = dateOption(options, "--newer-than");
  const maxAge = option(options, "--max-age-hours");
  // A typo must refuse, not silently switch the check off (NaN and Invalid Date compare false).
  const maxAgeHours = maxAge === undefined ? undefined : Number(maxAge);
  if (maxAgeHours !== undefined && !(Number.isFinite(maxAgeHours) && maxAgeHours > 0)) {
    throw new Error(`--max-age-hours is not a positive number: ${maxAge}`);
  }
  // The checkpoint of a supplied journal (verified by verify-journal) counts as coverage even though only its
  // deletion lines are imported.
  const effective: JournalRead | null =
    extra && read
      ? {
          ...read,
          checkpoint: !read.checkpoint || extra.toISOString() > read.checkpoint ? extra.toISOString() : read.checkpoint,
        }
      : extra
        ? {
            entries: [],
            acknowledged: [],
            checkpoint: extra.toISOString(),
            invalid: 0,
            incompleteTail: false,
            keyMismatch: false,
          }
        : read;
  const accept = flag(options, "--accept-stale");
  const until = assertFresh(file, effective, {
    acceptStale: accept,
    ...(covers ? { requireCoversUntil: covers } : {}),
    ...(maxAgeHours !== undefined ? { maxAgeHours } : {}),
  });
  if (newerThan && !accept && until <= newerThan) {
    throw new Error(
      `the supplied sources end at ${until.toISOString()}, not after the backup's own ledger (${newerThan.toISOString()}); they add no deletions made since; nothing was changed`,
    );
  }
  return until;
}

async function readFileArg(path: string): Promise<unknown> {
  return (path === "-" ? Bun.stdin : Bun.file(path)).json();
}

const [command, ...rest] = process.argv.slice(2);
if (!command) usage();
const env = loadEnv();
const journal =
  env.LEDGER_JOURNAL_DIR && env.DELETION_LEDGER_KEY
    ? new LedgerJournal(env.LEDGER_JOURNAL_DIR, env.DELETION_LEDGER_KEY)
    : null;

function refuse(error: unknown): never {
  console.error(error instanceof Error ? error.message : "refused");
  process.exit(EXIT_REFUSED);
}

if (command === "verify") {
  const [path] = rest;
  if (!path) usage();
  try {
    const file = LedgerFileSchema.parse(await readFileArg(path));
    verifyLedgerFile(file, env.DELETION_LEDGER_KEY);
    console.log(
      JSON.stringify({ ok: true, exportedAt: file.exportedAt, entries: file.entries.length, holds: file.holds.length }),
    );
  } catch (error) {
    refuse(error);
  }
} else if (command === "check-holds" || command === "apply-holds") {
  // The operator's independent case register of legal holds ({"holds": [...]}), applied before any erasure.
  const [path] = rest;
  if (!path) usage();
  let register: ReturnType<typeof HoldRegisterSchema.parse>;
  try {
    register = HoldRegisterSchema.parse(await readFileArg(path));
  } catch (error) {
    refuse(
      error instanceof Error && error.name === "ZodError"
        ? new Error("the hold register is not valid; nothing was changed")
        : error,
    );
  }
  if (command === "check-holds") {
    console.log(JSON.stringify({ ok: true, holds: register.holds.length }));
  } else {
    const prisma = createPrismaClient(env.DATABASE_URL);
    try {
      console.log(JSON.stringify(await applyHoldRegister(prisma, register)));
    } finally {
      await prisma.$disconnect();
    }
  }
} else if (command === "check-sources") {
  // Pre-flight of a restore, before the database is replaced: are the supplied sources newer and fresh enough?
  const [path, ...options] = rest;
  if (!path) usage();
  try {
    const file = LedgerFileSchema.parse(await readFileArg(path));
    verifyLedgerFile(file, env.DELETION_LEDGER_KEY);
    console.log(JSON.stringify({ ok: true, coversUntil: freshnessFrom(file, null, options).toISOString() }));
  } catch (error) {
    refuse(error);
  }
} else if (command === "verify-journal" || command === "import-journal") {
  const [path] = rest;
  if (!path || !env.DELETION_LEDGER_KEY) usage();
  const text = await (path === "-" ? Bun.stdin : Bun.file(path)).text();
  const read = parseJournal(text, env.DELETION_LEDGER_KEY);
  const summary = {
    entries: read.entries.length,
    checkpoint: read.checkpoint,
    invalid: read.invalid,
    incompleteTail: read.incompleteTail,
    keyMismatch: read.keyMismatch,
  };
  const damaged = read.invalid > 0 || read.incompleteTail || read.keyMismatch;
  if (command === "verify-journal") {
    console.log(JSON.stringify({ ok: !damaged, ...summary }));
    if (damaged) process.exit(EXIT_REFUSED);
  } else {
    if (!journal) {
      console.error("needs LEDGER_JOURNAL_DIR");
      process.exit(2);
    }
    // Only authenticated lines are taken over; damaged ones are reported and left behind.
    const added = journal.syncFrom(read.entries);
    console.log(JSON.stringify({ added, ...summary }));
    if (damaged) process.exitCode = EXIT_REFUSED;
  }
} else if (command === "export") {
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    console.log(JSON.stringify(await exportLedger(prisma, env.DELETION_LEDGER_KEY)));
  } finally {
    await prisma.$disconnect();
  }
} else if (command === "status") {
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const rows = await prisma.accountDeletion.findMany({ select: { userIdHmac: true } });
    const read = journal?.read() ?? null;
    const gone = new Set([...rows.map((r) => r.userIdHmac), ...(read?.entries.map((e) => e.userIdHmac) ?? [])]);
    const acknowledged = new Set(read?.acknowledged ?? []);
    let resurrected = 0;
    if (env.DELETION_LEDGER_KEY) {
      for (const { id } of await prisma.user.findMany({ select: { id: true } })) {
        const hash = ledgerHash(env.DELETION_LEDGER_KEY, id);
        if (gone.has(hash) && !acknowledged.has(hash)) resurrected++;
      }
    }
    console.log(
      JSON.stringify({
        keyConfigured: Boolean(env.DELETION_LEDGER_KEY),
        journalConfigured: Boolean(journal),
        journal: read && {
          entries: read.entries.length,
          checkpoint: read.checkpoint,
          invalid: read.invalid,
          incompleteTail: read.incompleteTail,
          keyMismatch: read.keyMismatch,
        },
        database: { ledgerEntries: rows.length, resurrected },
        restorePending: journal?.restorePending() ?? null,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
} else if (command === "mark-restore-pending") {
  const [reason] = rest;
  if (!reason || !journal) {
    console.error("needs a reason, LEDGER_JOURNAL_DIR and DELETION_LEDGER_KEY");
    process.exit(2);
  }
  journal.markRestorePending(reason.slice(0, 200));
  console.log(JSON.stringify({ restorePending: true }));
} else if (command === "quarantine-journal") {
  if (!journal) {
    console.error("needs LEDGER_JOURNAL_DIR and DELETION_LEDGER_KEY");
    process.exit(2);
  }
  // Keeps the damaged file next to the new one for evidence; the lines that verified carry over.
  console.log(JSON.stringify(journal.quarantine()));
} else if ((command === "reconcile" || command === "replay") && flag(rest.slice(1), "--holds-only")) {
  // First pass of a restore: put every source's legal holds back before any source deletes anything.
  const [path] = rest;
  if (!path) usage();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  try {
    let file: ReturnType<typeof LedgerFileSchema.parse>;
    try {
      file = LedgerFileSchema.parse(await readFileArg(path));
      verifyLedgerFile(file, env.DELETION_LEDGER_KEY);
    } catch (error) {
      refuse(error);
    }
    await redis.connect();
    const server = await createAppServer({ env, prisma, redis, logger: false });
    await replayLedger(prisma, server.accounts, env.DELETION_LEDGER_KEY, file, [], true);
    console.log(JSON.stringify({ holdsRestored: file.holds.length }));
    await server.close();
  } finally {
    await prisma.$disconnect();
    await redis.quit().catch(() => undefined);
  }
} else if (command === "reconcile" || command === "replay") {
  const [path, ...options] = rest;
  if (!path) usage();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  let exitCode = 0;
  try {
    let file: ReturnType<typeof LedgerFileSchema.parse>;
    try {
      file = LedgerFileSchema.parse(await readFileArg(path));
      verifyLedgerFile(file, env.DELETION_LEDGER_KEY);
    } catch (error) {
      refuse(
        error instanceof Error && error.name === "ZodError"
          ? new Error("the file is not a ledger file of this version; nothing was changed")
          : error,
      );
    }
    const read = journal?.read() ?? null;
    if (
      read &&
      (read.invalid > 0 || read.incompleteTail || read.keyMismatch) &&
      !flag(options, "--accept-journal-damage")
    ) {
      refuse(
        new Error(
          `the deletion journal has ${read.invalid + (read.incompleteTail ? 1 : 0)} line(s) that cannot be verified${read.keyMismatch ? " (written with another key)" : ""}; nothing was changed`,
        ),
      );
    }
    let coversUntil: Date;
    try {
      coversUntil = freshnessFrom(file, read, options);
    } catch (error) {
      refuse(error);
    }
    await redis.connect();
    // Built but never listening: reuses the same erasure path as the running API.
    const server = await createAppServer({ env, prisma, redis, logger: false });
    const result = await replayLedger(prisma, server.accounts, env.DELETION_LEDGER_KEY, file, read?.entries ?? []);
    // Whatever the file listed now lives in the journal too, so a database restored later is caught as well.
    const merged = await prisma.accountDeletion.findMany({ select: { userIdHmac: true, deletedAt: true } });
    journal?.syncFrom(merged.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })));
    // The operator's decision to leave held accounts in place is recorded in the journal; only that keeps the API open.
    if (flag(options, "--acknowledge-held")) journal?.acknowledge(result.heldHashes);
    const lift = !flag(options, "--keep-marker") && (result.held === 0 || flag(options, "--acknowledge-held"));
    if (lift) journal?.clearRestorePending();
    else if (result.held > 0 && !flag(options, "--acknowledge-held")) exitCode = EXIT_HELD;
    console.log(
      JSON.stringify({ ...result, coversUntil: coversUntil.toISOString(), markerCleared: lift && Boolean(journal) }),
    );
    await server.close();
  } finally {
    await prisma.$disconnect();
    await redis.quit().catch(() => undefined);
  }
  process.exitCode = exitCode;
} else {
  usage();
}
