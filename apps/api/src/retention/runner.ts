/**
 * Retention runs. Discovery (counting) happens in a read-only transaction; removal happens only for policies
 * the caller names, in bounded batches. Each batch is one transaction that takes a Postgres advisory lock, so
 * two runs (or two API instances) never remove at the same time and an interrupted run leaves nothing half done.
 * Rules every query keeps: never an ACTIVE game, never an open room, never an unexpired session, never data
 * under an unreleased legal hold.
 */
import { Prisma, type PrismaClient } from "@magdurlar/database";
import { ALL_POLICIES, CUTOFFS, type ExecutablePolicy, type PolicyId } from "./policies.ts";

type Tx = Prisma.TransactionClient;

export interface PolicyReport {
  policy: PolicyId;
  mode: "dry-run" | "execute";
  cutoff: string;
  /** Eligible rows when the run started (sessions, rooms, games or accounts; see the policy). */
  candidates: number;
  /** Rows removed or scrubbed (events for `game_events`, games for `game_history`). */
  affected: number;
  batches: number;
  /** Another run held the lock. */
  skipped: boolean;
}

export interface RetentionOptions {
  execute?: readonly ExecutablePolicy[];
  now?: () => Date;
  batchSize?: number;
  maxBatches?: number;
}

const heldGame = Prisma.sql`EXISTS (
  SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND (
    (h."subjectType" = 'GAME_SESSION' AND h."subjectId" = g.id::text)
    OR (h."subjectType" = 'ROOM' AND h."subjectId" = g."roomId"::text)
    OR (h."subjectType" = 'USER'
      AND g.players @> jsonb_build_array(jsonb_build_object('userId', h."subjectId")))))`;

const heldRoom = Prisma.sql`(EXISTS (
    SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND (
      (h."subjectType" = 'ROOM' AND h."subjectId" = r.id::text)
      OR (h."subjectType" = 'USER' AND h."subjectId" = r."ownerId")))
  OR EXISTS (SELECT 1 FROM game_session g WHERE g."roomId" = r.id AND ${heldGame}))`;

const heldUser = (column: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND h."subjectType" = 'USER' AND h."subjectId" = ${column})`;

/** Timestamps are stored as UTC without a zone; pass the cutoff the same way. */
const ts = (date: Date) => Prisma.sql`${date.toISOString()}::timestamp(3)`;

function eligible(policy: PolicyId, cutoff: Date, now: Date): { from: Prisma.Sql; id: Prisma.Sql; where: Prisma.Sql } {
  switch (policy) {
    case "expired_sessions":
      return {
        from: Prisma.sql`session s`,
        id: Prisma.sql`s.id`,
        where: Prisma.sql`s."expiresAt" < ${ts(cutoff)} AND NOT ${heldUser(Prisma.sql`s."userId"`)}`,
      };
    case "closed_rooms":
      return {
        from: Prisma.sql`room r`,
        id: Prisma.sql`r.id`,
        where: Prisma.sql`r.status = 'CLOSED' AND r."closedAt" < ${ts(cutoff)}
          AND (r.name <> '' OR r."ownerId" IS NOT NULL OR r.config <> '{}'::jsonb
            OR NOT EXISTS (SELECT 1 FROM game_session x WHERE x."roomId" = r.id))
          AND NOT EXISTS (SELECT 1 FROM room_member m WHERE m."roomId" = r.id)
          AND NOT ${heldRoom}`,
      };
    case "game_events":
      return {
        from: Prisma.sql`game_session g`,
        id: Prisma.sql`g.id`,
        where: Prisma.sql`g.status IN ('COMPLETED', 'ABORTED') AND g."endedAt" < ${ts(cutoff)}
          AND EXISTS (SELECT 1 FROM game_event e WHERE e."gameSessionId" = g.id) AND NOT ${heldGame}`,
      };
    case "game_history":
      // Games of a room that is still open stay: a seated player can still be shown the last result.
      return {
        from: Prisma.sql`game_session g JOIN room r ON r.id = g."roomId"`,
        id: Prisma.sql`g.id`,
        where: Prisma.sql`g.status IN ('COMPLETED', 'ABORTED') AND g."endedAt" < ${ts(cutoff)}
          AND r.status = 'CLOSED' AND NOT ${heldGame}`,
      };
    case "inactive_accounts":
      return {
        from: Prisma.sql`"user" u`,
        id: Prisma.sql`u.id`,
        where: Prisma.sql`u."lastActiveAt" < ${ts(cutoff)}
          AND NOT EXISTS (SELECT 1 FROM session s WHERE s."userId" = u.id AND s."expiresAt" > ${ts(now)})
          AND NOT EXISTS (SELECT 1 FROM room_member m WHERE m."userId" = u.id)
          AND NOT ${heldUser(Prisma.sql`u.id`)}`,
      };
  }
}

async function countCandidates(prisma: PrismaClient, policy: PolicyId, cutoff: Date, now: Date): Promise<number> {
  const { from, where } = eligible(policy, cutoff, now);
  return prisma.$transaction(async (tx) => {
    // The database itself refuses writes during discovery.
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [row] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM ${from} WHERE ${where}`;
    return row?.n ?? 0;
  });
}

/** Remove one batch. Returns the rows picked (to decide whether to continue) and rows affected. */
async function removeBatch(
  tx: Tx,
  policy: ExecutablePolicy,
  cutoff: Date,
  now: Date,
  limit: number,
): Promise<{ picked: number; affected: number }> {
  const { from, id, where } = eligible(policy, cutoff, now);
  // Lock order matches the application: room before game. Rows in use are left for a later run.
  const lock = policy === "game_history" ? Prisma.sql`FOR UPDATE OF r SKIP LOCKED` : Prisma.sql`FOR UPDATE SKIP LOCKED`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT ${id}::text AS id FROM ${from} WHERE ${where} ORDER BY ${id} LIMIT ${limit} ${lock}`;
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return { picked: 0, affected: 0 };
  let affected = 0;
  if (policy === "expired_sessions") {
    affected = await tx.$executeRaw`DELETE FROM session s WHERE s.id = ANY(${ids}) AND s."expiresAt" < ${ts(cutoff)}`;
  } else if (policy === "closed_rooms") {
    // Rooms with history stay as an anchor without personal fields; empty rooms are removed.
    const removed = await tx.$executeRaw`
      DELETE FROM room r WHERE r.id = ANY(${ids}::uuid[]) AND r.status = 'CLOSED'
        AND NOT EXISTS (SELECT 1 FROM game_session g WHERE g."roomId" = r.id)`;
    const scrubbed = await tx.$executeRaw`
      UPDATE room r SET name = '', "ownerId" = NULL, config = '{}'::jsonb
      WHERE r.id = ANY(${ids}::uuid[]) AND r.status = 'CLOSED'`;
    affected = removed + scrubbed;
  } else if (policy === "game_events") {
    affected = await tx.$executeRaw`
      DELETE FROM game_event e USING game_session g
      WHERE e."gameSessionId" = g.id AND g.id = ANY(${ids}::uuid[]) AND g.status <> 'ACTIVE'`;
  } else {
    // Events go with their game (ON DELETE CASCADE).
    affected = await tx.$executeRaw`
      DELETE FROM game_session g WHERE g.id = ANY(${ids}::uuid[]) AND g.status <> 'ACTIVE'`;
  }
  return { picked: ids.length, affected };
}

export async function runRetention(prisma: PrismaClient, options: RetentionOptions = {}): Promise<PolicyReport[]> {
  const { execute = [], now = () => new Date(), batchSize = 200, maxBatches = 50 } = options;
  const at = now();
  const reports: PolicyReport[] = [];
  for (const policy of ALL_POLICIES) {
    const cutoff = CUTOFFS[policy](at);
    const executable = execute.find((p) => p === policy);
    const report: PolicyReport = {
      policy,
      mode: executable ? "execute" : "dry-run",
      cutoff: cutoff.toISOString(),
      candidates: await countCandidates(prisma, policy, cutoff, at),
      affected: 0,
      batches: 0,
      skipped: false,
    };
    reports.push(report);
    if (!executable) continue;
    while (report.batches < maxBatches) {
      const batch = await prisma.$transaction(
        async (tx) => {
          const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(hashtext('magdurlar:retention')) AS locked`;
          if (!lock?.locked) return null;
          return removeBatch(tx, executable, cutoff, at, batchSize);
        },
        { maxWait: 5_000, timeout: 30_000 },
      );
      if (!batch) {
        report.skipped = true;
        break;
      }
      if (batch.picked === 0) break;
      report.batches += 1;
      report.affected += batch.affected;
      if (batch.picked < batchSize) break;
    }
  }
  return reports;
}
