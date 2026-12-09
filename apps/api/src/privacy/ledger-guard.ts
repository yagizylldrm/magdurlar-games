import type { PrismaClient } from "@magdurlar/database";
import type { FastifyBaseLogger } from "fastify";
import { ledgerHash } from "./account-lifecycle.ts";
import type { LedgerJournal } from "./ledger-journal.ts";

export type Maintenance = "restore_pending" | "deleted_accounts_present" | "journal_damaged";

export interface LedgerCheck {
  maintenance: Maintenance | null;
  /** Accounts in the database that the journal says were deleted. */
  resurrected: number;
  /** Of those, accounts under an active legal hold: they cannot be erased, and the operator has decided on them. */
  held: number;
  /** Database ledger entries that the journal lacked and received now. */
  synced: number;
  journalProblems: { invalid: number; incompleteTail: boolean; keyMismatch: boolean };
}

/** Writes into the journal any deletion the database ledger has and the journal lacks. Throws if the database cannot be read. */
export async function syncJournalFromDatabase(prisma: PrismaClient, journal: LedgerJournal): Promise<number> {
  const rows = await prisma.accountDeletion.findMany({ select: { userIdHmac: true, deletedAt: true } });
  return journal.syncFrom(rows.map((r) => ({ userIdHmac: r.userIdHmac, deletedAt: r.deletedAt.toISOString() })));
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
  const synced = await syncJournalFromDatabase(prisma, journal);
  const read = journal.read();
  const deleted = new Set(read.entries.map((e) => e.userIdHmac));
  const holds = await prisma.legalHold.findMany({
    where: { releasedAt: null, subjectType: "USER" },
    select: { subjectId: true },
  });
  const heldIds = new Set(holds.map((h) => h.subjectId));
  let resurrected = 0;
  let held = 0;
  for (const { id } of await prisma.user.findMany({ select: { id: true } })) {
    if (!deleted.has(ledgerHash(ledgerKey, id))) continue;
    // An account under hold is kept on purpose; the restore script made the operator acknowledge it.
    if (heldIds.has(id)) held++;
    else resurrected++;
  }
  const journalProblems = { invalid: read.invalid, incompleteTail: read.incompleteTail, keyMismatch: read.keyMismatch };
  // A damaged line may be a deletion that no longer shows: the check above cannot be trusted, so stay closed.
  const damaged = read.invalid > 0 || read.keyMismatch;
  if (damaged || read.incompleteTail) {
    log.error({ journal: journalProblems }, "deletion journal has lines that could not be verified");
  }
  const pending = journal.restorePending();
  const maintenance: Maintenance | null = pending
    ? "restore_pending"
    : resurrected > 0
      ? "deleted_accounts_present"
      : damaged
        ? "journal_damaged"
        : null;
  if (maintenance)
    log.error({ maintenance, resurrected }, "API is in maintenance: reconcile the ledger (BACKUP-RUNBOOK)");
  return { maintenance, resurrected, held, synced, journalProblems };
}
