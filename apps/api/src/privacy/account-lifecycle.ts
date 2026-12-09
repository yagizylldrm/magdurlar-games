/**
 * Account erasure, reached from `POST /api/me/delete` (after reauthentication) and from ledger replay.
 *
 * Boundaries: one database transaction does the ordinary room leave, detaches the user from retained history,
 * writes the deletion ledger and deletes the account (sessions and credentials cascade). Sockets are closed
 * after commit; until then every private send and game commit re-checks the session row under a lock.
 *
 * Retained history is pseudonymised, not anonymous: other players, timing, room names and backups can still
 * point at a person (docs/phase6/SCHEMA-CHANGES.md).
 */
import { createHmac, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@magdurlar/database";
import type { FastifyBaseLogger } from "fastify";
import type { GameService } from "../games/game-service.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { LobbyGateway } from "../lobby/gateway.ts";
import { type LeaveResult, lockRoomById, type RoomService } from "../lobby/room-service.ts";
import { type Realtime, userChannel } from "../realtime/server.ts";
import { heldAccount, lockHolds } from "../retention/holds.ts";
import type { LedgerJournal } from "./ledger-journal.ts";

type Tx = Prisma.TransactionClient;
const TX_OPTIONS = { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: 30_000 } as const;
const ATTEMPTS = 3;

export type DeletionStatus = "deleted" | "not_found" | "held" | "revoked";
type Refused = Exclude<DeletionStatus, "deleted">;

interface Erased {
  status: "deleted";
  username: string | null;
  sessionIds: string[];
  leave: LeaveResult | null;
  /** Games whose participant list changed; open screens showing them must be refreshed. */
  detached: string[];
}

/** The membership changed between reading it and locking it. */
class MembershipMoved extends Error {}

export function ledgerHash(key: string, userId: string): string {
  return createHmac("sha256", key).update(userId).digest("hex");
}

/** Hash of a fixed label: identifies a key without revealing it. */
export function ledgerKeyCheck(key: string): string {
  return ledgerHash(key, "magdurlar:deletion-ledger");
}

/** Held while checking the key and adding entries, so two writers cannot bind the ledger to two keys. */
export async function lockLedger(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('magdurlar:deletion-ledger'))`;
}

/** One key for the whole ledger: entries made with another could never be replayed together. */
export async function assertLedgerKey(db: Tx, key: string): Promise<void> {
  if (!key) throw new Error("DELETION_LEDGER_KEY is required");
  const other = await db.accountDeletion.findFirst({ where: { keyCheck: { not: ledgerKeyCheck(key) } } });
  if (other) throw new Error("DELETION_LEDGER_KEY differs from the key of existing ledger entries");
}

interface StoredPlayer {
  userId: string;
  [field: string]: unknown;
}

function replacePlayer(players: unknown, userId: string, token: string): StoredPlayer[] {
  return (players as StoredPlayer[]).map((p) => (p.userId === userId ? { ...p, userId: token } : p));
}

/** Give the user a fresh random stand-in in every game, so their games cannot be linked to each other. */
async function detachFromHistory(tx: Tx, userId: string): Promise<string[]> {
  const needle = JSON.stringify([{ userId }]);
  const games = await tx.$queryRaw<{ id: string; status: string; players: unknown }[]>`
    SELECT id::text AS id, status::text AS status, players FROM game_session
    WHERE players @> ${needle}::jsonb ORDER BY id FOR UPDATE`;
  for (const game of games) {
    if (game.status === "ACTIVE") throw new Error("account still has a running game");
    const token = `deleted:${randomUUID()}`;
    await tx.gameSession.update({
      where: { id: game.id },
      data: { players: replacePlayer(game.players, userId, token) as unknown as Prisma.InputJsonValue },
    });
    await tx.gameEvent.updateMany({
      where: { gameSessionId: game.id, actorUserId: userId },
      data: { actorUserId: token },
    });
    // The start event carries its own copy of the player list.
    const started = await tx.gameEvent.findMany({ where: { gameSessionId: game.id, type: "game_started" } });
    for (const event of started) {
      const payload = event.payload as { players?: unknown };
      if (!Array.isArray(payload.players)) continue;
      await tx.gameEvent.update({
        where: { id: event.id },
        data: {
          payload: { ...payload, players: replacePlayer(payload.players, userId, token) } as Prisma.InputJsonValue,
        },
      });
    }
  }
  return games.map((g) => g.id);
}

async function isHeld(tx: Tx, userId: string): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ held: boolean }[]>`SELECT ${heldAccount(Prisma.sql`${userId}::text`)} AS held`;
  return row?.held ?? false;
}

export interface AccountLifecycleDeps {
  prisma: PrismaClient;
  rooms: RoomService;
  games: GameService;
  lobby: LobbyGateway;
  realtime: Realtime;
  loginGuard: { forget(username: string): Promise<void> };
  /** Redis counters keyed by user id; dropped with the account. */
  userCounters: readonly AttemptLimiter[];
  /** Redis counters keyed by session id. */
  sessionCounters: readonly AttemptLimiter[];
  ledgerKey: string;
  /** Deletion journal outside the database; absent where none is configured. */
  journal?: LedgerJournal;
  /** Called when a committed erasure could not be written to the journal (the API must stop claiming durability). */
  onJournalFailure?: (error: unknown) => void;
  log: FastifyBaseLogger;
}

export class AccountLifecycle {
  constructor(private readonly deps: AccountLifecycleDeps) {}

  /**
   * Erase one account. Safe to call twice; the second call reports `not_found`. With `sessionId` (a user's
   * own request) the session must still be valid when the erasure commits, else `revoked`.
   */
  deleteAccount(userId: string, requester: { sessionId?: string } = {}): Promise<DeletionStatus> {
    if (!this.deps.ledgerKey) throw new Error("DELETION_LEDGER_KEY is required to delete accounts");
    return this.deps.lobby.serialForUser(userId, async () => {
      const result = await this.eraseWithRetry(userId, requester.sessionId);
      if (typeof result === "string") return result;
      await this.afterCommit(userId, result);
      return "deleted";
    });
  }

  private async eraseWithRetry(userId: string, sessionId?: string): Promise<Erased | Refused> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.deps.prisma.$transaction((tx) => this.erase(tx, userId, sessionId), TX_OPTIONS);
      } catch (error) {
        if (!(error instanceof MembershipMoved) || attempt >= ATTEMPTS) throw error;
      }
    }
  }

  private async erase(tx: Tx, userId: string, sessionId?: string): Promise<Erased | Refused> {
    await lockHolds(tx);
    // Lock order: room, then account. Holding the account row blocks new rooms or seats for this user.
    const seat = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    const room = seat ? await lockRoomById(tx, seat.roomId) : null;
    const [user] = await tx.$queryRaw<{ username: string | null }[]>`
      SELECT username FROM "user" WHERE id = ${userId} FOR UPDATE`;
    if (!user) return "not_found";
    const now = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    if ((now?.roomId ?? null) !== (seat?.roomId ?? null)) throw new MembershipMoved();
    if (sessionId) {
      // Locked until commit, so a revocation or password change is ordered strictly before or after.
      const [valid] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM session WHERE id = ${sessionId} AND "userId" = ${userId}
          AND "expiresAt" > (now() AT TIME ZONE 'utc') FOR UPDATE`;
      if (!valid) return "revoked";
    }
    if (await isHeld(tx, userId)) return "held";

    const leave = room ? await this.deps.rooms.leaveLocked(tx, room, userId) : null;
    // A table that carries on under a new owner keeps no name the departing owner wrote.
    if (room && leave && !leave.closed && room.ownerId === userId) {
      await tx.room.update({ where: { id: room.id }, data: { name: "Masa" } });
    }
    const sessions = await tx.session.findMany({ where: { userId }, select: { id: true } });
    // Only closed rooms can still name this owner; their name is the user's own free text.
    await tx.room.updateMany({ where: { ownerId: userId, status: "CLOSED" }, data: { ownerId: null, name: "" } });
    const detached = await detachFromHistory(tx, userId);
    await lockLedger(tx);
    await assertLedgerKey(tx, this.deps.ledgerKey);
    const userIdHmac = ledgerHash(this.deps.ledgerKey, userId);
    const keyCheck = ledgerKeyCheck(this.deps.ledgerKey);
    await tx.accountDeletion.upsert({ where: { userIdHmac }, create: { userIdHmac, keyCheck }, update: {} });
    await tx.user.delete({ where: { id: userId } });
    return { status: "deleted", username: user.username, sessionIds: sessions.map((s) => s.id), leave, detached };
  }

  /** The account is already gone: each step is attempted on its own and a failure is only logged. */
  private async afterCommit(userId: string, erased: Erased): Promise<void> {
    const { games, lobby, realtime, loginGuard, userCounters, sessionCounters, log } = this.deps;
    const steps: (() => unknown)[] = [
      // First: a later step failing must not keep the deletion out of the journal.
      async () => {
        const { journal, ledgerKey, prisma } = this.deps;
        if (!journal) return;
        const row = await prisma.accountDeletion.findUnique({ where: { userIdHmac: ledgerHash(ledgerKey, userId) } });
        if (!row) return;
        const entry = { userIdHmac: row.userIdHmac, deletedAt: row.deletedAt.toISOString() };
        try {
          try {
            journal.append(entry);
          } catch {
            journal.append(entry); // one retry (a transient full disk or interrupted write)
          }
        } catch (error) {
          // The erasure is committed but not yet in the journal: the API goes to maintenance until it is.
          this.deps.onJournalFailure?.(error);
          throw error;
        }
      },
      () => {
        for (const sessionId of erased.sessionIds) realtime.endSession(sessionId, "signed_out");
      },
      () => realtime.io.in(userChannel(userId)).disconnectSockets(),
      () => erased.leave?.abortedGameId && games.afterAbort(erased.leave.abortedGameId),
      () => erased.leave && lobby.announceDeparture(userId, erased.leave),
      () => games.refreshDetached(erased.detached),
      () => lobby.scheduleLobbyBroadcast(),
      // The counters also expire on their own (an hour at most, a month for the remembered addresses).
      () => erased.username && loginGuard.forget(erased.username),
      () => Promise.all(userCounters.map((counter) => counter.reset(userId))),
      () => Promise.all(erased.sessionIds.flatMap((id) => sessionCounters.map((counter) => counter.reset(id)))),
    ];
    for (const step of steps) {
      try {
        await step();
      } catch (error) {
        log.error({ err: error }, "cleanup after account erasure failed");
      }
    }
  }
}
