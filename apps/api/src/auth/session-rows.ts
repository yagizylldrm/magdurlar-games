import { Prisma } from "@magdurlar/database";
import { heldUser, lockHolds } from "../retention/holds.ts";

/**
 * Ends sessions of one account. Under a legal hold on that account the rows are kept as records but can no
 * longer authenticate (expired, token replaced); otherwise they are deleted. Returns every matching id, including
 * already expired ones, so that a socket still open for one of them is ended too.
 */
export async function endSessionRows(
  tx: Prisma.TransactionClient,
  userId: string,
  which: { id: string } | { except: string },
): Promise<string[]> {
  await lockHolds(tx);
  // Before any session row, as erasure does (account, then its sessions): otherwise the two can deadlock.
  await tx.$executeRaw`SELECT 1 FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
  const [hold] = await tx.$queryRaw<{ held: boolean }[]>`SELECT ${heldUser(Prisma.sql`${userId}`)} AS held`;
  const match =
    "id" in which
      ? Prisma.sql`"userId" = ${userId} AND id = ${which.id}`
      : Prisma.sql`"userId" = ${userId} AND id <> ${which.except}`;
  if (!hold?.held) {
    const deleted = await tx.$queryRaw<{ id: string }[]>`DELETE FROM session WHERE ${match} RETURNING id`;
    return deleted.map((r) => r.id);
  }
  await tx.$executeRaw`
    UPDATE session SET token = 'revoked:' || gen_random_uuid(),
      "expiresAt" = (now() AT TIME ZONE 'utc') - interval '1 second'
    WHERE ${match} AND "expiresAt" > (now() AT TIME ZONE 'utc')`;
  const kept = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM session WHERE ${match}`;
  return kept.map((r) => r.id);
}
