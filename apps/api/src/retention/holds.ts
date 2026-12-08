/**
 * What an unreleased legal hold protects, used by retention and account erasure alike. A held participant,
 * room or game protects the whole record, including the other people named in it.
 */
import { Prisma } from "@magdurlar/database";

/** `g` is a game_session row. */
export const heldGame = Prisma.sql`EXISTS (
  SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND (
    (h."subjectType" = 'GAME_SESSION' AND h."subjectId" = g.id::text)
    OR (h."subjectType" = 'ROOM' AND h."subjectId" = g."roomId"::text)
    OR (h."subjectType" = 'USER'
      AND g.players @> jsonb_build_array(jsonb_build_object('userId', h."subjectId")))))`;

/** `r` is a room row. */
export const heldRoom = Prisma.sql`(EXISTS (
    SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND (
      (h."subjectType" = 'ROOM' AND h."subjectId" = r.id::text)
      OR (h."subjectType" = 'USER' AND h."subjectId" = r."ownerId")))
  OR EXISTS (SELECT 1 FROM game_session g WHERE g."roomId" = r.id AND ${heldGame}))`;

export const heldUser = (userId: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND h."subjectType" = 'USER' AND h."subjectId" = ${userId})`;

/** Anything erasing this account would change: the account, games naming it, rooms it owns or sits in. */
export const heldAccount = (userId: Prisma.Sql) => Prisma.sql`(${heldUser(userId)}
  OR EXISTS (SELECT 1 FROM game_session g
    WHERE g.players @> jsonb_build_array(jsonb_build_object('userId', ${userId})) AND ${heldGame})
  OR EXISTS (SELECT 1 FROM room r
    WHERE (r."ownerId" = ${userId}
        OR EXISTS (SELECT 1 FROM room_member rm WHERE rm."roomId" = r.id AND rm."userId" = ${userId}))
      AND ${heldRoom}))`;

/** Take before checking holds in a transaction that removes or rewrites data. Held until it ends. */
export async function lockHolds(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('magdurlar:legal-hold'))`;
}
