import { Prisma } from "@magdurlar/database";
import { heldUser, lockHolds } from "../retention/holds.ts";

/**
 * Ends sessions of one account. Under a legal hold on that account the rows are kept as records but can no
 * longer authenticate (expired, token replaced); otherwise they are deleted. Returns the ids that were ended.
 */
export async function endSessionRows(
  tx: Prisma.TransactionClient,
  userId: string,
  which: { id: string } | { except: string },
): Promise<string[]> {
  await lockHolds(tx);
  const [hold] = await tx.$queryRaw<{ held: boolean }[]>`SELECT ${heldUser(Prisma.sql`${userId}`)} AS held`;
  const match =
    "id" in which
      ? Prisma.sql`"userId" = ${userId} AND id = ${which.id}`
      : Prisma.sql`"userId" = ${userId} AND id <> ${which.except}`;
  const rows = hold?.held
    ? await tx.$queryRaw<{ id: string }[]>`
        UPDATE session SET token = 'revoked:' || gen_random_uuid(),
          "expiresAt" = (now() AT TIME ZONE 'utc') - interval '1 second'
        WHERE ${match} AND "expiresAt" > (now() AT TIME ZONE 'utc') RETURNING id`
    : await tx.$queryRaw<{ id: string }[]>`DELETE FROM session WHERE ${match} RETURNING id`;
  return rows.map((r) => r.id);
}

export async function isAccountHeld(db: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const [hold] = await db.$queryRaw<{ held: boolean }[]>`SELECT ${heldUser(Prisma.sql`${userId}`)} AS held`;
  return hold?.held === true;
}
