/**
 * Restore reconciliation. A restored backup can bring deleted accounts back, and it also brings back an older
 * ledger. So the ledger is exported from the live database (before a restore, and after each backup) and
 * replayed against the restored one.
 */
import type { PrismaClient } from "@magdurlar/database";
import { z } from "zod";
import { type AccountLifecycle, ledgerHash } from "./account-lifecycle.ts";

export const LedgerFileSchema = z.strictObject({
  version: z.literal(1),
  entries: z.array(z.strictObject({ userIdHmac: z.string().regex(/^[0-9a-f]{64}$/), deletedAt: z.iso.datetime() })),
});
export type LedgerFile = z.infer<typeof LedgerFileSchema>;

export async function exportLedger(prisma: PrismaClient): Promise<LedgerFile> {
  const rows = await prisma.accountDeletion.findMany({ orderBy: { deletedAt: "asc" } });
  return {
    version: 1,
    entries: rows.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })),
  };
}

/** Delete again every restored account the ledger lists. Returns counts only. */
export async function replayLedger(
  prisma: PrismaClient,
  accounts: AccountLifecycle,
  ledgerKey: string,
  file: LedgerFile,
): Promise<{ listed: number; deleted: number; held: number }> {
  await prisma.accountDeletion.createMany({
    data: file.entries.map((e) => ({ userIdHmac: e.userIdHmac, deletedAt: new Date(e.deletedAt) })),
    skipDuplicates: true,
  });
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
