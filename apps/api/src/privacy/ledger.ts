/**
 * Restore reconciliation. A restored backup can bring deleted accounts back, and it also brings back an older
 * ledger. So the ledger is exported from the live database (before a restore, and after each backup) and
 * replayed against the restored one. The file also carries the legal holds, which a restore would otherwise
 * roll back; they are put back before any account is erased again.
 */
import type { PrismaClient } from "@magdurlar/database";
import { z } from "zod";
import { type AccountLifecycle, assertLedgerKey, ledgerHash, ledgerKeyCheck, lockLedger } from "./account-lifecycle.ts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);

export const LedgerFileSchema = z.strictObject({
  version: z.literal(2),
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
});
export type LedgerFile = z.infer<typeof LedgerFileSchema>;

export async function exportLedger(prisma: PrismaClient, ledgerKey: string): Promise<LedgerFile> {
  await assertLedgerKey(prisma, ledgerKey);
  const rows = await prisma.accountDeletion.findMany({ orderBy: { deletedAt: "asc" } });
  const holds = await prisma.legalHold.findMany({ orderBy: { createdAt: "asc" } });
  return {
    version: 2,
    keyCheck: ledgerKeyCheck(ledgerKey),
    entries: rows.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })),
    holds: holds.map((h) => ({
      ...h,
      createdAt: h.createdAt.toISOString(),
      releasedAt: h.releasedAt?.toISOString() ?? null,
    })),
  };
}

/** Delete again every restored account the ledger lists. Returns counts only. */
export async function replayLedger(
  prisma: PrismaClient,
  accounts: AccountLifecycle,
  ledgerKey: string,
  file: LedgerFile,
): Promise<{ listed: number; deleted: number; held: number }> {
  if (!ledgerKey || file.keyCheck !== ledgerKeyCheck(ledgerKey)) {
    throw new Error("DELETION_LEDGER_KEY is not the key this ledger was exported with; nothing was changed");
  }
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
      await tx.accountDeletion.createMany({
        data: file.entries.map((e) => ({
          userIdHmac: e.userIdHmac,
          keyCheck: file.keyCheck,
          deletedAt: new Date(e.deletedAt),
        })),
        skipDuplicates: true,
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 60_000 },
  );
  const listed = new Set(file.entries.map((e) => e.userIdHmac));
  let deleted = 0;
  let held = 0;
  const users = await prisma.user.findMany({ select: { id: true } });
  for (const { id } of users) {
    if (!listed.has(ledgerHash(ledgerKey, id))) continue;
    const status = await accounts.deleteAccount(id);
    if (status === "deleted") deleted++;
    if (status === "held") held++;
  }
  return { listed: listed.size, deleted, held };
}
