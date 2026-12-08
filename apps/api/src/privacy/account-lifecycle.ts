/**
 * Internal account erasure. No route calls this yet (Phase 6C adds it, with reauthentication).
 *
 * Boundaries: one database transaction does the ordinary room leave, detaches the user from retained history,
 * writes the deletion ledger and deletes the account (sessions and credentials cascade). Sockets are closed
 * after commit; until then every private send and game commit re-checks the session row under a lock.
 *
 * Retained history is pseudonymised, not anonymous: other players, timing, room names and backups can still
 * point at a person (docs/phase6/SCHEMA-CHANGES.md).
 */
import { createHmac, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@magdurlar/database";
import type { GameLauncher } from "../games/launcher.ts";
import type { AttemptLimiter } from "../infra/limiter.ts";
import type { LobbyGateway } from "../lobby/gateway.ts";
import { type LeaveResult, lockRoomById, type RoomService } from "../lobby/room-service.ts";
import { type Realtime, userChannel } from "../realtime/server.ts";

type Tx = Prisma.TransactionClient;
const TX_OPTIONS = { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: 30_000 } as const;
const ATTEMPTS = 3;

export type DeletionStatus = "deleted" | "not_found" | "held";

interface Erased {
  status: "deleted";
  username: string | null;
  sessionIds: string[];
  leave: LeaveResult | null;
}

/** The membership changed between reading it and locking it. */
class MembershipMoved extends Error {}

export function ledgerHash(key: string, userId: string): string {
  return createHmac("sha256", key).update(userId).digest("hex");
}

interface StoredPlayer {
  userId: string;
  [field: string]: unknown;
}

function replacePlayer(players: unknown, userId: string, token: string): StoredPlayer[] {
  return (players as StoredPlayer[]).map((p) => (p.userId === userId ? { ...p, userId: token } : p));
}

/** Give the user a fresh random stand-in in every game, so their games cannot be linked to each other. */
async function detachFromHistory(tx: Tx, userId: string): Promise<void> {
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
}

async function isHeld(tx: Tx, userId: string): Promise<boolean> {
  const needle = JSON.stringify([{ userId }]);
  const [row] = await tx.$queryRaw<{ held: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM legal_hold h WHERE h."releasedAt" IS NULL AND (
        (h."subjectType" = 'USER' AND h."subjectId" = ${userId})
        OR EXISTS (
          SELECT 1 FROM game_session g WHERE g.players @> ${needle}::jsonb
            AND ((h."subjectType" = 'GAME_SESSION' AND h."subjectId" = g.id::text)
              OR (h."subjectType" = 'ROOM' AND h."subjectId" = g."roomId"::text)))
        OR (h."subjectType" = 'ROOM' AND EXISTS (
          SELECT 1 FROM room r WHERE r.id::text = h."subjectId" AND r."ownerId" = ${userId})))
    ) AS held`;
  return row?.held ?? false;
}

export interface AccountLifecycleDeps {
  prisma: PrismaClient;
  rooms: RoomService;
  games: GameLauncher;
  lobby: LobbyGateway;
  realtime: Realtime;
  loginAttempts: AttemptLimiter;
  ledgerKey: string;
}

export class AccountLifecycle {
  constructor(private readonly deps: AccountLifecycleDeps) {}

  /** Erase one account. Safe to call twice; the second call reports `not_found`. */
  deleteAccount(userId: string): Promise<DeletionStatus> {
    if (!this.deps.ledgerKey) throw new Error("DELETION_LEDGER_KEY is required to delete accounts");
    return this.deps.lobby.serialForUser(userId, async () => {
      const result = await this.eraseWithRetry(userId);
      if (result === "not_found" || result === "held") return result;
      await this.afterCommit(userId, result);
      return "deleted";
    });
  }

  private async eraseWithRetry(userId: string): Promise<Erased | "not_found" | "held"> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.deps.prisma.$transaction((tx) => this.erase(tx, userId), TX_OPTIONS);
      } catch (error) {
        if (!(error instanceof MembershipMoved) || attempt >= ATTEMPTS) throw error;
      }
    }
  }

  private async erase(tx: Tx, userId: string): Promise<Erased | "not_found" | "held"> {
    // Lock order: room, then account. Holding the account row blocks new rooms or seats for this user.
    const seat = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    const room = seat ? await lockRoomById(tx, seat.roomId) : null;
    const [user] = await tx.$queryRaw<{ username: string | null }[]>`
      SELECT username FROM "user" WHERE id = ${userId} FOR UPDATE`;
    if (!user) return "not_found";
    const now = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    if ((now?.roomId ?? null) !== (seat?.roomId ?? null)) throw new MembershipMoved();
    if (await isHeld(tx, userId)) return "held";

    const leave = room ? await this.deps.rooms.leaveLocked(tx, room, userId) : null;
    const sessions = await tx.session.findMany({ where: { userId }, select: { id: true } });
    // Only closed rooms can still name this owner; their name is the user's own free text.
    await tx.room.updateMany({ where: { ownerId: userId, status: "CLOSED" }, data: { ownerId: null, name: "" } });
    await detachFromHistory(tx, userId);
    const userIdHmac = ledgerHash(this.deps.ledgerKey, userId);
    await tx.accountDeletion.upsert({ where: { userIdHmac }, create: { userIdHmac }, update: {} });
    await tx.user.delete({ where: { id: userId } });
    return { status: "deleted", username: user.username, sessionIds: sessions.map((s) => s.id), leave };
  }

  private async afterCommit(userId: string, erased: Erased): Promise<void> {
    const { games, lobby, realtime, loginAttempts } = this.deps;
    for (const sessionId of erased.sessionIds) realtime.endSession(sessionId, "signed_out");
    realtime.io.in(userChannel(userId)).disconnectSockets();
    if (erased.leave?.abortedGameId) await games.afterAbort(erased.leave.abortedGameId);
    if (erased.leave) await lobby.announceDeparture(userId, erased.leave);
    lobby.scheduleLobbyBroadcast();
    // Best effort: the counter expires on its own.
    if (erased.username) await loginAttempts.reset(erased.username).catch(() => undefined);
  }
}
