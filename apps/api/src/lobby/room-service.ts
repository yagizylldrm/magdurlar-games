import { randomInt } from "node:crypto";
import { isUniqueViolation, type Prisma, type PrismaClient } from "@magdurlar/database";
import {
  type CreateRoomSchema,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type RoomClosedReason,
  type RoomListItem,
  type RoomSnapshot,
  type UpdateRoomSettingsSchema,
} from "@magdurlar/shared";
import type { z } from "zod";
import { DomainError } from "../errors.ts";
import type { GameLauncher } from "../games/launcher.ts";
import type { PresencePolicy } from "./presence-policy.ts";

type Tx = Prisma.TransactionClient;
type CreateRoom = z.output<typeof CreateRoomSchema>;
type UpdateSettings = z.output<typeof UpdateRoomSettingsSchema>;

const TX_OPTIONS = { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: 10_000 } as const;

export interface LeaveResult {
  roomId: string;
  closed: boolean;
  snapshot: RoomSnapshot | null;
  abortedGameId: string | null;
}

export interface RoomRow {
  id: string;
  lastActivityAt: Date;
  status: "WAITING" | "IN_GAME" | "CLOSED";
  capacity: number;
  /** Null only for closed rooms. */
  ownerId: string | null;
  gameId: string;
  config: Prisma.JsonValue;
}

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

/**
 * Room lifecycle. Every mutation runs in a transaction that row-locks the room
 * (SELECT … FOR UPDATE), so capacity checks, seat assignment, ownership and
 * status transitions are serialized per room. DB unique constraints
 * (room_member.userId, room_member(roomId, seat)) are the final backstop.
 */
export class RoomService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly games: GameLauncher,
    private readonly presence: PresencePolicy,
  ) {}

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  async snapshot(roomId: string, db: Tx | PrismaClient = this.prisma): Promise<RoomSnapshot | null> {
    const room = await db.room.findUnique({
      where: { id: roomId },
      include: {
        members: { include: { user: { select: { username: true, name: true } } }, orderBy: { seat: "asc" } },
        games: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
      },
    });
    if (!room || room.status === "CLOSED" || !room.code || !room.ownerId) return null;
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      gameId: room.gameId,
      visibility: room.visibility,
      capacity: room.capacity,
      ownerId: room.ownerId,
      status: room.status,
      version: room.version,
      gameSessionId: room.games[0]?.id ?? null,
      teams: this.games.teamPlan(
        room.gameId,
        room.config,
        room.members.map((m) => m.seat),
        room.capacity,
      ),
      turnOrder: room.members.map((m) => m.seat),
      serverNow: this.presence.now().getTime(),
      members: room.members.map((m) => ({
        userId: m.userId,
        username: m.user.username ?? "",
        displayName: m.user.name,
        seat: m.seat,
        ready: m.ready,
        online: m.disconnectedAt === null,
        reconnectDeadline: m.disconnectedAt ? this.presence.deadline(m.disconnectedAt) : null,
      })),
    };
  }

  async membership(userId: string): Promise<{ roomId: string; seat: number } | null> {
    const member = await this.prisma.roomMember.findUnique({ where: { userId }, select: { roomId: true, seat: true } });
    return member;
  }

  async snapshotForUser(userId: string): Promise<RoomSnapshot | null> {
    const member = await this.membership(userId);
    return member ? this.snapshot(member.roomId) : null;
  }

  async listPublic(): Promise<RoomListItem[]> {
    const rooms = await this.prisma.room.findMany({
      where: { visibility: "PUBLIC", status: "WAITING" },
      include: { owner: { select: { name: true } }, _count: { select: { members: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rooms
      .filter((r) => r.code !== null)
      .map((r) => ({
        id: r.id,
        code: r.code as string,
        name: r.name,
        gameId: r.gameId,
        capacity: r.capacity,
        memberCount: r._count.members,
        ownerName: r.owner?.name ?? "",
        status: r.status,
      }));
  }

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  async create(userId: string, input: CreateRoom): Promise<RoomSnapshot> {
    const limits = this.games.limits(input.gameId);
    if (!limits) throw new DomainError("NOT_FOUND", "Oyun bulunamadı.");
    if (!this.games.capacityAllowed(input.gameId, input.capacity)) {
      throw new DomainError("VALIDATION_ERROR", "Oda kapasitesi bu oyun için geçersiz.", {
        minPlayers: limits.minPlayers,
        maxPlayers: limits.maxPlayers,
      });
    }
    const config = this.games.normalizeConfig(input.gameId, input.gameConfig);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await this.assertNotSeated(tx, userId);
          const room = await tx.room.create({
            data: {
              code: generateRoomCode(),
              name: input.name,
              gameId: input.gameId,
              visibility: input.visibility,
              capacity: input.capacity,
              config,
              ownerId: userId,
              members: { create: { userId, seat: 0 } },
            },
          });
          return this.requireSnapshot(room.id, tx);
        }, TX_OPTIONS);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Either the user got seated concurrently, or a code collision: re-check which.
        if (await this.membership(userId)) throw alreadyInRoom();
      }
    }
    throw new DomainError("INTERNAL", "Oda kodu üretilemedi.");
  }

  async join(userId: string, code: string): Promise<RoomSnapshot> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const room = await lockRoomByCode(tx, code);
        if (!room || room.status === "CLOSED") throw new DomainError("NOT_FOUND", "Oda bulunamadı.");
        const existing = await tx.roomMember.findUnique({ where: { userId } });
        if (existing) {
          // Re-joining your own room is idempotent (e.g. after reconnect); another room is not allowed.
          if (existing.roomId === room.id) return this.requireSnapshot(room.id, tx);
          throw alreadyInRoom();
        }
        if (room.status !== "WAITING") throw new DomainError("INVALID_STATE", "Oyun başlamış, odaya katılınamaz.");
        const seats = await tx.roomMember.findMany({ where: { roomId: room.id }, select: { seat: true } });
        if (seats.length >= room.capacity) throw new DomainError("ROOM_FULL", "Oda dolu.");
        const taken = new Set(seats.map((s) => s.seat));
        let seat = 0;
        while (taken.has(seat)) seat++;
        await tx.roomMember.create({ data: { roomId: room.id, userId, seat } });
        await touch(tx, room.id);
        return this.requireSnapshot(room.id, tx);
      }, TX_OPTIONS);
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyInRoom();
      throw error;
    }
  }

  async leave(userId: string, expectedRoomId?: string): Promise<LeaveResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      const { room } = await this.lockMembership(tx, userId, expectedRoomId);
      return this.removeMemberLocked(tx, room, userId, "player_left");
    }, TX_OPTIONS);
    if (result.abortedGameId) await this.games.afterAbort(result.abortedGameId);
    return result;
  }

  /**
   * Account deletion: the ordinary leave rules (abort a running game, pass ownership, close an empty room),
   * run inside the caller's transaction with the room already locked.
   */
  leaveLocked(tx: Tx, room: RoomRow, userId: string): Promise<LeaveResult> {
    return this.removeMemberLocked(tx, room, userId, "player_left");
  }

  async setReady(userId: string, ready: boolean, expectedRoomId?: string): Promise<RoomSnapshot> {
    return this.prisma.$transaction(async (tx) => {
      const { room } = await this.lockMembership(tx, userId, expectedRoomId);
      if (room.status !== "WAITING") throw new DomainError("INVALID_STATE", "Oyun sırasında hazır durumu değişmez.");
      await tx.roomMember.update({ where: { userId }, data: { ready } });
      await touch(tx, room.id);
      return this.requireSnapshot(room.id, tx);
    }, TX_OPTIONS);
  }

  async updateSettings(userId: string, input: UpdateSettings): Promise<RoomSnapshot> {
    return this.prisma.$transaction(async (tx) => {
      const { room } = await this.lockMembership(tx, userId, input.roomId);
      if (room.ownerId !== userId) throw new DomainError("NOT_OWNER", "Bu işlemi yalnızca oda sahibi yapabilir.");
      if (room.status !== "WAITING") throw new DomainError("INVALID_STATE", "Oyun sırasında ayarlar değişmez.");
      if (input.capacity !== undefined) {
        const limits = this.games.limits(room.gameId);
        if (!limits || !this.games.capacityAllowed(room.gameId, input.capacity)) {
          throw new DomainError("VALIDATION_ERROR", "Oda kapasitesi bu oyun için geçersiz.");
        }
        const members = await tx.roomMember.findMany({ where: { roomId: room.id }, select: { seat: true } });
        if (members.some((m) => m.seat >= (input.capacity as number))) {
          throw new DomainError("INVALID_STATE", "Kapasite, dolu koltukların altına düşürülemez.");
        }
      }
      await tx.room.update({
        where: { id: room.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
          ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        },
      });
      await touch(tx, room.id);
      return this.requireSnapshot(room.id, tx);
    }, TX_OPTIONS);
  }

  async start(userId: string, expectedRoomId?: string): Promise<{ gameSessionId: string; snapshot: RoomSnapshot }> {
    const result = await this.prisma.$transaction(async (tx) => {
      const { room } = await this.lockMembership(tx, userId, expectedRoomId);
      if (room.ownerId !== userId) throw new DomainError("NOT_OWNER", "Oyunu yalnızca oda sahibi başlatabilir.");
      if (room.status !== "WAITING") throw new DomainError("INVALID_STATE", "Oyun zaten başladı.");
      if (!this.games.isAvailable(room.gameId)) {
        throw new DomainError("GAME_NOT_AVAILABLE", "Bu oyun henüz oynanabilir değil.");
      }
      const members = await tx.roomMember.findMany({ where: { roomId: room.id }, orderBy: { seat: "asc" } });
      const limits = this.games.limits(room.gameId);
      if (!limits || members.length < limits.minPlayers) {
        throw new DomainError("NOT_ENOUGH_PLAYERS", "Yeterli oyuncu yok.", { minPlayers: limits?.minPlayers });
      }
      if (members.length > limits.maxPlayers) throw new DomainError("INVALID_STATE", "Oyuncu sayısı fazla.");
      if (members.some((m) => !m.ready)) throw new DomainError("NOT_ALL_READY", "Tüm oyuncular hazır değil.");
      if (members.some((m) => m.disconnectedAt !== null)) {
        throw new DomainError("NOT_ALL_READY", "Bağlantısı kopuk oyuncular var.");
      }
      const { gameSessionId } = await this.games.start(tx, {
        roomId: room.id,
        gameId: room.gameId,
        config: room.config,
        players: members.map((m) => ({ seat: m.seat, userId: m.userId })),
      });
      await tx.room.update({ where: { id: room.id }, data: { status: "IN_GAME" } });
      await touch(tx, room.id);
      return { gameSessionId, snapshot: await this.requireSnapshot(room.id, tx) };
    }, TX_OPTIONS);
    await this.games.afterStart(result.gameSessionId);
    return result;
  }

  // ---------------------------------------------------------------------------
  // Presence and cleanup
  // ---------------------------------------------------------------------------

  /** Mark presence; returns the room id when the visible state changed. */
  async setPresence(userId: string, online: boolean): Promise<string | null> {
    return this.prisma.$transaction(async (tx) => {
      const member = await tx.roomMember.findUnique({ where: { userId } });
      if (!member) return null;
      const isOnline = member.disconnectedAt === null;
      if (isOnline === online) return null;
      await lockRoomById(tx, member.roomId);
      const updated = await tx.roomMember.updateMany({
        where: { userId, roomId: member.roomId },
        data: { disconnectedAt: online ? null : this.presence.now() },
      });
      if (updated.count === 0) return null;
      await touch(tx, member.roomId);
      return member.roomId;
    }, TX_OPTIONS);
  }

  /**
   * On boot nobody is connected. Members recorded as online start their grace now; members already absent keep
   * their timestamp, so repeated restarts cannot keep an abandoned seat alive.
   */
  async markAllDisconnected(): Promise<number> {
    const now = this.presence.now();
    // Also refresh room activity so idle cleanup cannot cut the restart grace period short.
    await this.prisma.room.updateMany({ where: { status: { not: "CLOSED" } }, data: { lastActivityAt: now } });
    const result = await this.prisma.roomMember.updateMany({
      where: { disconnectedAt: null },
      data: { disconnectedAt: now },
    });
    return result.count;
  }

  /** Remove a member whose reconnect grace expired (WAITING rooms only). */
  async expireMember(userId: string, disconnectedBefore: Date): Promise<LeaveResult | null> {
    return this.prisma.$transaction(async (tx) => {
      const member = await tx.roomMember.findUnique({ where: { userId } });
      if (!member) return null;
      const room = await lockRoomById(tx, member.roomId);
      if (room?.status !== "WAITING") return null;
      const fresh = await tx.roomMember.findUnique({ where: { userId } });
      if (!fresh || fresh.roomId !== room.id || !fresh.disconnectedAt || fresh.disconnectedAt > disconnectedBefore) {
        return null;
      }
      return this.removeMemberLocked(tx, room, userId, "expired");
    }, TX_OPTIONS);
  }

  /** Close a room: delete memberships, abort any active game. Returns removed user ids. */
  async closeRoom(
    roomId: string,
    reason: string,
    guard: (room: RoomRow, tx: Tx) => Promise<boolean>,
  ): Promise<{ userIds: string[]; abortedGameId: string | null } | null> {
    const result = await this.prisma.$transaction(async (tx) => {
      const room = await lockRoomById(tx, roomId);
      if (!room || room.status === "CLOSED" || !(await guard(room, tx))) return null;
      const members = await tx.roomMember.findMany({ where: { roomId }, select: { userId: true } });
      const abortedGameId = room.status === "IN_GAME" ? await this.games.abortActive(tx, roomId, reason) : null;
      await tx.roomMember.deleteMany({ where: { roomId } });
      await tx.room.update({ where: { id: roomId }, data: { status: "CLOSED", code: null, closedAt: new Date() } });
      return { userIds: members.map((m) => m.userId), abortedGameId };
    }, TX_OPTIONS);
    if (result?.abortedGameId) await this.games.afterAbort(result.abortedGameId);
    return result;
  }

  async findExpiredMembers(disconnectedBefore: Date): Promise<string[]> {
    const rows = await this.prisma.roomMember.findMany({
      where: { disconnectedAt: { lte: disconnectedBefore }, room: { status: "WAITING" } },
      select: { userId: true },
      take: 500,
    });
    return rows.map((r) => r.userId);
  }

  /** True when this room was closed because a disconnect timed out a game `userId` was playing. */
  async wasTimedOut(roomId: string, userId: string): Promise<boolean> {
    const session = await this.prisma.gameSession.findFirst({
      where: {
        roomId,
        status: "ABORTED",
        outcome: { path: ["reason"], equals: "disconnect_timeout" },
        players: { array_contains: [{ userId }] },
        room: { status: "CLOSED" },
      },
      select: { id: true },
    });
    return session !== null;
  }

  /** Members recorded as connected (the caller checks them against the live sockets). */
  async findMembersMarkedOnline(): Promise<string[]> {
    const rows = await this.prisma.roomMember.findMany({
      where: { disconnectedAt: null },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** Running games with a player whose grace has expired. */
  async findTimedOutGames(disconnectedBefore: Date): Promise<string[]> {
    const rows = await this.prisma.room.findMany({
      where: { status: "IN_GAME", members: { some: { disconnectedAt: { lte: disconnectedBefore } } } },
      select: { id: true },
      take: 200,
    });
    return rows.map((r) => r.id);
  }

  async findIdleRooms(inactiveBefore: Date): Promise<string[]> {
    const rows = await this.prisma.room.findMany({
      where: {
        status: { in: ["WAITING", "IN_GAME"] },
        lastActivityAt: { lt: inactiveBefore },
      },
      select: { id: true },
      take: 200,
    });
    return rows.map((r) => r.id);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private async assertNotSeated(tx: Tx, userId: string): Promise<void> {
    if (await tx.roomMember.findUnique({ where: { userId }, select: { id: true } })) throw alreadyInRoom();
  }

  /**
   * Find the caller's room, lock it, and re-verify membership under the lock. With
   * `expectedRoomId`, the caller must still be in that specific room.
   */
  private async lockMembership(tx: Tx, userId: string, expectedRoomId?: string): Promise<{ room: RoomRow }> {
    const member = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    if (!member) throw new DomainError("NOT_IN_ROOM", "Bir odada değilsiniz.");
    const room = await lockRoomById(tx, member.roomId);
    const still = await tx.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    if (!room || !still || still.roomId !== room.id) throw new DomainError("NOT_IN_ROOM", "Bir odada değilsiniz.");
    if (expectedRoomId !== undefined && room.id !== expectedRoomId) {
      throw new DomainError("NOT_IN_ROOM", "Artık bu masada değilsiniz.");
    }
    return { room };
  }

  private async removeMemberLocked(tx: Tx, room: RoomRow, userId: string, reason: string): Promise<LeaveResult> {
    let abortedGameId: string | null = null;
    if (room.status === "IN_GAME") {
      // Phase 1 rule: a player leaving mid-game aborts the game; the room returns to waiting.
      abortedGameId = await this.games.abortActive(tx, room.id, reason);
      await tx.roomMember.updateMany({ where: { roomId: room.id }, data: { ready: false } });
      await tx.room.update({ where: { id: room.id }, data: { status: "WAITING" } });
    }
    await tx.roomMember.delete({ where: { userId } });
    const remaining = await tx.roomMember.findMany({ where: { roomId: room.id }, orderBy: { joinedAt: "asc" } });
    if (remaining.length === 0) {
      await tx.room.update({ where: { id: room.id }, data: { status: "CLOSED", code: null, closedAt: new Date() } });
      return { roomId: room.id, closed: true, snapshot: null, abortedGameId };
    }
    if (room.ownerId === userId) {
      const nextOwner = remaining[0];
      if (nextOwner) await tx.room.update({ where: { id: room.id }, data: { ownerId: nextOwner.userId } });
    }
    await touch(tx, room.id);
    return { roomId: room.id, closed: false, snapshot: await this.requireSnapshot(room.id, tx), abortedGameId };
  }

  private async requireSnapshot(roomId: string, tx: Tx): Promise<RoomSnapshot> {
    const snapshot = await this.snapshot(roomId, tx);
    if (!snapshot) throw new DomainError("NOT_FOUND", "Oda bulunamadı.");
    return snapshot;
  }
}

/** Called by the game layer (room already locked) when a session completes: back to waiting, readiness reset. */
export async function finishRoomGame(tx: Tx, roomId: string): Promise<void> {
  await tx.roomMember.updateMany({ where: { roomId }, data: { ready: false } });
  await tx.room.update({ where: { id: roomId }, data: { status: "WAITING" } });
  await touch(tx, roomId);
}

function alreadyInRoom(): DomainError {
  return new DomainError("ALREADY_IN_ROOM", "Zaten bir odadasınız. Önce odadan çıkın.");
}

async function touch(tx: Tx, roomId: string): Promise<void> {
  await tx.room.update({ where: { id: roomId }, data: { version: { increment: 1 }, lastActivityAt: new Date() } });
}

export async function lockRoomById(tx: Tx, roomId: string): Promise<RoomRow | null> {
  const rows = await tx.$queryRaw<RoomRow[]>`
    SELECT id, status::text AS status, capacity, "ownerId", "gameId", config, "lastActivityAt"
    FROM room WHERE id = ${roomId}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

async function lockRoomByCode(tx: Tx, code: string): Promise<RoomRow | null> {
  const rows = await tx.$queryRaw<RoomRow[]>`
    SELECT id, status::text AS status, capacity, "ownerId", "gameId", config, "lastActivityAt"
    FROM room WHERE code = ${code} FOR UPDATE`;
  return rows[0] ?? null;
}

export type { RoomClosedReason };
