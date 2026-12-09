/**
 * Restore reconciliation. A restored backup can bring deleted accounts back, and it also brings back an older
 * ledger. So the ledger is exported from the live database (before a restore, and after each backup) and
 * replayed against the restored one. The file also carries the legal holds, which a restore would otherwise
 * roll back; they are put back before any account is erased again.
 */
import type { PrismaClient } from "@magdurlar/database";
import { z } from "zod";
import { type AccountLifecycle, assertLedgerKey, ledgerHash, ledgerKeyCheck, lockLedger } from "./account-lifecycle.ts";
import { type JournalEntry, type JournalRead, mac, macMatches } from "./ledger-journal.ts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);

export const LedgerFileSchema = z.strictObject({
  version: z.literal(3),
  /** When the file was written: replay refuses a file older than the operator allows. */
  exportedAt: z.iso.datetime(),
  keyCheck: digest,
  entries: z.array(z.strictObject({ userIdHmac: digest, deletedAt: z.iso.datetime() })),
  holds: z.array(
    z.strictObject({
      id: z.uuid(),
      subjectType: z.enum(["USER", "ROOM", "GAME_SESSION"]),
      subjectId: z.string().min(1),
      reference: z.string(),
      createdAt: z.iso.datetime(),
      releasedAt: z.iso.datetime().nullable(),
    }),
  ),
  /** HMAC over everything above, keyed from DELETION_LEDGER_KEY: an edited or foreign file is detected. */
  mac: digest,
});
export type LedgerFile = z.infer<typeof LedgerFileSchema>;

const HoldSchema = LedgerFileSchema.shape.holds.element;

/**
 * Legal holds as the operator's own, independent case register records them (BACKUP-RUNBOOK, "Legal holds").
 * Written by hand, so it carries no signature: it is validated strictly and applied by an operator command.
 */
export const HoldRegisterSchema = z.strictObject({ holds: z.array(HoldSchema).max(10_000) });
export type HoldRegister = z.infer<typeof HoldRegisterSchema>;

/**
 * Makes the database's holds match the register: a hold the register lists is created, and a listed hold's release
 * state is set exactly as the register says (a lifted hold is released, an active one is re-activated). The register
 * is the authority for the holds it lists; holds it does not list are left alone. Runs before any account is erased
 * again, so an account the register protects is never erased by an older source. Returns counts only.
 */
export async function applyHoldRegister(
  prisma: PrismaClient,
  register: HoldRegister,
): Promise<{ listed: number; created: number; released: number; activated: number }> {
  let created = 0;
  let released = 0;
  let activated = 0;
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('magdurlar:legal-hold'))`;
      for (const hold of register.holds) {
        const releasedAt = hold.releasedAt ? new Date(hold.releasedAt) : null;
        const existing = await tx.legalHold.findUnique({ where: { id: hold.id } });
        if (!existing) {
          await tx.legalHold.create({ data: { ...hold, createdAt: new Date(hold.createdAt), releasedAt } });
          created++;
          continue;
        }
        if (existing.releasedAt && !releasedAt) activated++;
        if (!existing.releasedAt && releasedAt) released++;
        await tx.legalHold.update({ where: { id: hold.id }, data: { reference: hold.reference, releasedAt } });
      }
    },
    { isolationLevel: "ReadCommitted", timeout: 60_000 },
  );
  return { listed: register.holds.length, created, released, activated };
}

type LedgerBody = Omit<LedgerFile, "mac">;

/** Fixed key order, so the same content always signs the same. */
function canonical(file: LedgerBody): string {
  return JSON.stringify({
    version: file.version,
    exportedAt: file.exportedAt,
    keyCheck: file.keyCheck,
    entries: file.entries.map((e) => ({ userIdHmac: e.userIdHmac, deletedAt: e.deletedAt })),
    holds: file.holds.map((h) => ({
      id: h.id,
      subjectType: h.subjectType,
      subjectId: h.subjectId,
      reference: h.reference,
      createdAt: h.createdAt,
      releasedAt: h.releasedAt,
    })),
  });
}

/** Signs an edited body again (operator tooling and tests that build files by hand). */
export function signLedgerBody(ledgerKey: string, body: LedgerBody): LedgerFile {
  return { ...body, mac: mac(ledgerKey, canonical(body)) };
}

/** Key and integrity check of a ledger file, before anything is read from it or changed because of it. */
export function verifyLedgerFile(file: LedgerFile, ledgerKey: string): void {
  if (!ledgerKey || file.keyCheck !== ledgerKeyCheck(ledgerKey)) {
    throw new Error("DELETION_LEDGER_KEY is not the key this ledger was exported with; nothing was changed");
  }
  if (!macMatches(ledgerKey, canonical(file), file.mac)) {
    throw new Error("the ledger file failed its integrity check (edited, truncated or damaged); nothing was changed");
  }
}

export interface FreshnessOptions {
  now?: Date;
  /** Refuse a ledger file exported longer ago than this. Default 72 hours. */
  maxAgeHours?: number;
  /** Refuse unless the sources are known to cover deletions up to this time (the failure, if known). */
  requireCoversUntil?: Date;
  /** Operator accepts an older file knowingly. */
  acceptStale?: boolean;
}

/**
 * The newest moment the sources are known to be complete to: the ledger file's export time, or the journal's
 * last heartbeat. Throws when that is older than the operator accepts.
 */
export function assertFresh(file: LedgerFile, journal: JournalRead | null, options: FreshnessOptions = {}): Date {
  const now = options.now ?? new Date();
  const coversUntil = new Date(
    Math.max(Date.parse(file.exportedAt), journal?.checkpoint ? Date.parse(journal.checkpoint) : 0),
  );
  const maxAgeMs = (options.maxAgeHours ?? 72) * 3_600_000;
  if (!options.acceptStale && now.getTime() - coversUntil.getTime() > maxAgeMs) {
    throw new Error(
      `the ledger sources are older than ${options.maxAgeHours ?? 72} hours (newest: ${coversUntil.toISOString()}); nothing was changed`,
    );
  }
  if (options.requireCoversUntil && coversUntil < options.requireCoversUntil) {
    throw new Error(
      `the ledger sources end at ${coversUntil.toISOString()}, before the required ${options.requireCoversUntil.toISOString()}; nothing was changed`,
    );
  }
  return coversUntil;
}

export async function exportLedger(
  prisma: PrismaClient,
  ledgerKey: string,
  now: Date = new Date(),
): Promise<LedgerFile> {
  await assertLedgerKey(prisma, ledgerKey);
  const rows = await prisma.accountDeletion.findMany({ orderBy: { deletedAt: "asc" } });
  const holds = await prisma.legalHold.findMany({ orderBy: { createdAt: "asc" } });
  const body: LedgerBody = {
    version: 3,
    exportedAt: now.toISOString(),
    keyCheck: ledgerKeyCheck(ledgerKey),
    entries: rows.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })),
    holds: holds.map((h) => ({
      id: h.id,
      subjectType: h.subjectType,
      subjectId: h.subjectId,
      reference: h.reference,
      createdAt: h.createdAt.toISOString(),
      releasedAt: h.releasedAt?.toISOString() ?? null,
    })),
  };
  return { ...body, mac: mac(ledgerKey, canonical(body)) };
}

/** Delete again every restored account the ledger lists. Returns counts only. */
export async function replayLedger(
  prisma: PrismaClient,
  accounts: AccountLifecycle,
  ledgerKey: string,
  file: LedgerFile,
  /** Authenticated journal entries that add to the file (deletions made after it was exported). */
  journal: readonly JournalEntry[] = [],
  /** Only put the file's legal holds back; delete nothing. Run for every source before any deleting run. */
  holdsOnly = false,
): Promise<{ listed: number; deleted: number; held: number; heldHashes: string[] }> {
  verifyLedgerFile(file, ledgerKey);
  const entries = [...new Map([...file.entries, ...journal].map((e) => [e.userIdHmac, e])).values()];
  await prisma.$transaction(
    async (tx) => {
      // Same order as an erasure (holds, then ledger), so two replays cannot deadlock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('magdurlar:legal-hold'))`;
      await lockLedger(tx);
      await assertLedgerKey(tx, ledgerKey);
      for (const hold of file.holds) {
        const releasedAt = hold.releasedAt ? new Date(hold.releasedAt) : null;
        await tx.legalHold.upsert({
          where: { id: hold.id },
          create: { ...hold, createdAt: new Date(hold.createdAt), releasedAt },
          // A release made since this file was written stays: replay never re-imposes a lifted hold.
          update: releasedAt ? { releasedAt } : {},
        });
      }
      if (holdsOnly) return;
      await tx.accountDeletion.createMany({
        data: entries.map((e) => ({
          userIdHmac: e.userIdHmac,
          keyCheck: file.keyCheck,
          deletedAt: new Date(e.deletedAt),
        })),
        skipDuplicates: true,
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 60_000 },
  );
  if (holdsOnly) return { listed: 0, deleted: 0, held: 0, heldHashes: [] };
  const listed = new Set(entries.map((e) => e.userIdHmac));
  let deleted = 0;
  let held = 0;
  const heldHashes: string[] = [];
  const users = await prisma.user.findMany({ select: { id: true } });
  for (const { id } of users) {
    if (!listed.has(ledgerHash(ledgerKey, id))) continue;
    const status = await accounts.deleteAccount(id);
    if (status === "deleted") deleted++;
    if (status === "held") {
      held++;
      heldHashes.push(ledgerHash(ledgerKey, id));
    }
  }
  return { listed: listed.size, deleted, held, heldHashes };
}
