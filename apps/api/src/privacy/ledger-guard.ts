import type { PrismaClient } from "@magdurlar/database";
import type { FastifyBaseLogger } from "fastify";
import { ledgerHash } from "./account-lifecycle.ts";
import type { LedgerJournal } from "./ledger-journal.ts";

export type Maintenance = "restore_pending" | "deleted_accounts_present";

export interface LedgerCheck {
  maintenance: Maintenance | null;
  /** Accounts in the database that the journal says were deleted. */
  resurrected: number;
  /** Database ledger entries that the journal lacked and received now. */
  synced: number;
  journalProblems: { invalid: number; incompleteTail: boolean; keyMismatch: boolean };
}

/**
 * Run before the API accepts traffic. The API stays in maintenance (every route but health answers 503, sockets
 * are refused) while a restore is unreconciled, or while the database holds an account the journal says was
 * deleted, which is what a restored older database looks like even when nobody ran the restore procedure.
 */
export async function checkLedger(
  prisma: PrismaClient,
  journal: LedgerJournal,
  ledgerKey: string,
  log: FastifyBaseLogger,
): Promise<LedgerCheck> {
  const rows = await prisma.accountDeletion.findMany({ select: { userIdHmac: true, deletedAt: true } });
  const synced = journal.syncFrom(
    rows.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })),
  );
  const read = journal.read();
  const deleted = new Set(read.entries.map((e) => e.userIdHmac));
  let resurrected = 0;
  for (const { id } of await prisma.user.findMany({ select: { id: true } })) {
    if (deleted.has(ledgerHash(ledgerKey, id))) resurrected++;
  }
  const journalProblems = { invalid: read.invalid, incompleteTail: read.incompleteTail, keyMismatch: read.keyMismatch };
  if (read.invalid > 0 || read.incompleteTail || read.keyMismatch) {
    log.error({ journal: journalProblems }, "deletion journal has lines that could not be verified");
  }
  const pending = journal.restorePending();
  const maintenance: Maintenance | null = pending
    ? "restore_pending"
    : resurrected > 0
      ? "deleted_accounts_present"
      : null;
  if (maintenance)
    log.error({ maintenance, resurrected }, "API is in maintenance: reconcile the ledger (BACKUP-RUNBOOK)");
  return { maintenance, resurrected, synced, journalProblems };
}
