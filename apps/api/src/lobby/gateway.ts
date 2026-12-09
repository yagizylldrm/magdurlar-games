import {
  CreateRoomSchema,
  EmptyPayloadSchema,
  JoinRoomSchema,
  type RoomClosedReason,
  RoomClosureSchema,
  RoomTargetSchema,
  SetReadySchema,
  UpdateRoomSettingsSchema,
} from "@magdurlar/shared";
import type { FastifyBaseLogger } from "fastify";
import type { SessionResolver } from "../auth/session.ts";
import type { Env } from "../env.ts";
import { DomainError } from "../errors.ts";
import type { KeyedQueue } from "../infra/keyed-queue.ts";
import type { TokenBuckets } from "../infra/token-bucket.ts";
import type { LegalService } from "../legal/service.ts";
import type { EventBinder } from "../realtime/events.ts";
import { type AppSocket, type Realtime, userChannel } from "../realtime/server.ts";
import type { PresencePolicy } from "./presence-policy.ts";
import type { LeaveResult, RoomService } from "./room-service.ts";

export const roomChannel = (roomId: string) => `room:${roomId}`;
export const LOBBY_CHANNEL = "lobby";

export interface LobbyGatewayDeps {
  env: Env;
  legal: LegalService;
  log: FastifyBaseLogger;
  realtime: Realtime;
  sessions: SessionResolver;
  rooms: RoomService;
  presence: PresencePolicy;
  bind: EventBinder;
  presenceQueue: KeyedQueue;
  buckets: TokenBuckets;
  sweepIntervalMs?: number;
}

/** Socket.IO surface of the lobby: handlers, presence tracking, broadcasts and cleanup. */
export class LobbyGateway {
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private lobbyTimer: ReturnType<typeof setTimeout> | null = null;
  private sweeping = false;

  constructor(private readonly deps: LobbyGatewayDeps) {}

  attach(): void {
    this.deps.realtime.onConnection((socket) => this.onConnection(socket));
  }

  /** Boot tasks: record that nobody is connected, then run periodic cleanup. */
  async start(): Promise<void> {
    this.deps.presence.markBoot();
    await this.deps.rooms.markAllDisconnected();
    this.sweepTimer = setInterval(() => {
      this.sweep().catch((error: unknown) => this.deps.log.error({ err: error }, "lobby sweep failed"));
    }, this.deps.sweepIntervalMs ?? 5_000);
    this.sweepTimer.unref();
  }

  stop(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
  }

  async publishRoom(roomId: string): Promise<void> {
    const snapshot = await this.deps.rooms.snapshot(roomId);
    if (snapshot) this.deps.realtime.io.to(roomChannel(roomId)).emit("room:state", snapshot);
  }

  /** Debounced public-room list broadcast to lobby subscribers. */
  scheduleLobbyBroadcast(): void {
    if (this.lobbyTimer) return;
    this.lobbyTimer = setTimeout(() => {
      this.lobbyTimer = null;
      this.deps.rooms
        .listPublic()
        .then((rooms) => this.deps.realtime.io.to(LOBBY_CHANNEL).emit("lobby:rooms", rooms))
        .catch((error: unknown) => this.deps.log.error({ err: error }, "lobby broadcast failed"));
    }, 200);
  }

  /** Run work in order with this user's room and presence changes. */
  serialForUser<T>(userId: string, task: () => Promise<T>): Promise<T> {
    return this.deps.presenceQueue.run(userId, task);
  }

  /** Tell the room and the user's tabs about a departure made outside a socket event. */
  announceDeparture(userId: string, result: LeaveResult): Promise<void> {
    return this.afterLeave(userId, result, "left");
  }

  async onProfileUpdated(userId: string): Promise<void> {
    const member = await this.deps.rooms.membership(userId);
    if (member) await this.publishRoom(member.roomId);
  }

  private joinChannel(userId: string, roomId: string): void {
    this.deps.realtime.io.in(userChannel(userId)).socketsJoin(roomChannel(roomId));
  }

  /**
   * Subscribe one socket to its room channel without racing a concurrent leave: join first,
   * then verify membership. A leave commits before it unsubscribes, so either this read sees
   * the leave (and we unsubscribe) or the leave's unsubscribe runs after our join.
   */
  private async subscribeVerified(socket: AppSocket, userId: string): Promise<string | null> {
    const before = await this.deps.rooms.membership(userId);
    if (!before) return null;
    await socket.join(roomChannel(before.roomId));
    const after = await this.deps.rooms.membership(userId);
    if (after?.roomId !== before.roomId) {
      await socket.leave(roomChannel(before.roomId));
      return null;
    }
    return before.roomId;
  }

  /** After a membership change, make stored presence match the live socket set. */
  private async reconcilePresence(userId: string): Promise<void> {
    const changed = await this.deps.rooms.setPresence(userId, this.deps.realtime.isUserOnline(userId));
    if (changed) await this.publishRoom(changed);
  }

  /**
   * Membership-changing work for one user runs strictly in order with their presence updates.
   * The session is re-checked when the queued task starts, so work queued before a sign-out never runs.
   */
  private serial<T>(socket: AppSocket, task: () => Promise<T>): Promise<T> {
    return this.deps.presenceQueue.run(socket.data.userId, async () => {
      if (!(await this.deps.sessions.currentExpiry(socket.data.sessionId))) {
        throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
      }
      return task();
    });
  }

  private leaveChannel(userId: string, roomId: string, reason: RoomClosedReason): void {
    const io = this.deps.realtime.io;
    io.to(userChannel(userId)).emit("room:closed", { roomId, reason });
    io.in(userChannel(userId)).socketsLeave(roomChannel(roomId));
  }

  private async afterLeave(userId: string, result: LeaveResult, reason: RoomClosedReason): Promise<void> {
    this.leaveChannel(userId, result.roomId, reason);
    if (!result.closed) await this.publishRoom(result.roomId);
    this.scheduleLobbyBroadcast();
  }

  private onConnection(socket: AppSocket): void {
    const { bind, rooms, presenceQueue, realtime, legal } = this.deps;
    const userId = socket.data.userId;

    bind(socket, "room:create", CreateRoomSchema, (input) =>
      this.serial(socket, async () => {
        // Only new tables are gated: moves in a running game, leaving, and every privacy control stay available.
        await legal.assertAccepted(userId);
        const created = await rooms.create(userId, input);
        this.joinChannel(userId, created.id);
        await this.reconcilePresence(userId);
        this.scheduleLobbyBroadcast();
        return (await rooms.snapshot(created.id)) ?? created;
      }),
    );

    bind(socket, "room:join", JoinRoomSchema, (input) =>
      this.serial(socket, async () => {
        await legal.assertAccepted(userId);
        const joined = await rooms.join(userId, input.code);
        this.joinChannel(userId, joined.id);
        await this.reconcilePresence(userId);
        const snapshot = (await rooms.snapshot(joined.id)) ?? joined;
        realtime.io.to(roomChannel(snapshot.id)).emit("room:state", snapshot);
        this.scheduleLobbyBroadcast();
        return snapshot;
      }),
    );

    bind(socket, "room:leave", RoomTargetSchema, (input) =>
      this.serial(socket, async () => {
        const result = await rooms.leave(userId, input.roomId);
        await this.afterLeave(userId, result, "left");
        return null;
      }),
    );

    bind(socket, "room:setReady", SetReadySchema, async (input) => {
      const snapshot = await rooms.setReady(userId, input.ready, input.roomId);
      realtime.io.to(roomChannel(snapshot.id)).emit("room:state", snapshot);
      return snapshot;
    });

    bind(socket, "room:updateSettings", UpdateRoomSettingsSchema, async (input) => {
      const snapshot = await rooms.updateSettings(userId, input);
      realtime.io.to(roomChannel(snapshot.id)).emit("room:state", snapshot);
      this.scheduleLobbyBroadcast();
      return snapshot;
    });

    bind(socket, "room:start", RoomTargetSchema, async (input) => {
      const { gameSessionId, snapshot } = await rooms.start(userId, input.roomId);
      realtime.io.to(roomChannel(snapshot.id)).emit("room:state", snapshot);
      this.scheduleLobbyBroadcast();
      return { gameSessionId };
    });

    bind(socket, "room:sync", EmptyPayloadSchema, () =>
      this.serial(socket, async () => {
        const roomId = await this.subscribeVerified(socket, userId);
        return roomId ? rooms.snapshot(roomId) : null;
      }),
    );

    bind(socket, "room:closure", RoomClosureSchema, async ({ roomId }) =>
      (await rooms.wasTimedOut(roomId, userId)) ? "timeout" : null,
    );

    bind(socket, "lobby:subscribe", EmptyPayloadSchema, async () => {
      await socket.join(LOBBY_CHANNEL);
      return rooms.listPublic();
    });

    bind(socket, "lobby:unsubscribe", EmptyPayloadSchema, async () => {
      await socket.leave(LOBBY_CHANNEL);
      return null;
    });

    // Presence: serialized per user and evaluated against the live socket set at execution time,
    // so rapid connect/disconnect sequences converge to the correct state.
    void presenceQueue
      .run(userId, async () => {
        if (!socket.connected) return;
        const roomId = await this.subscribeVerified(socket, userId);
        if (!roomId || !realtime.isUserOnline(userId)) return;
        const changed = await rooms.setPresence(userId, true);
        if (changed) await this.publishRoom(changed);
      })
      .catch((error: unknown) => this.deps.log.error({ err: error }, "presence connect failed"));

    socket.on("disconnect", () => {
      void presenceQueue
        .run(userId, async () => {
          if (realtime.isUserOnline(userId)) return;
          const changed = await rooms.setPresence(userId, false);
          if (changed) await this.publishRoom(changed);
        })
        .catch((error: unknown) => this.deps.log.error({ err: error }, "presence disconnect failed"));
    });
  }

  /** Remove members whose reconnect grace expired and close abandoned rooms. Safe to run concurrently. */
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const { rooms, realtime, presenceQueue, presence, env } = this.deps;
      const now = presence.now();

      // A seat recorded as online with no socket (a lost disconnect) starts its grace now.
      for (const userId of await rooms.findMembersMarkedOnline()) {
        if (realtime.isUserOnline(userId)) continue;
        await presenceQueue.run(userId, () => this.reconcilePresence(userId));
      }

      const graceCutoff = presence.expiredCutoff();
      if (graceCutoff) {
        await this.expireWaitingMembers(graceCutoff);
        await this.closeTimedOutGames(graceCutoff);
      }

      const idleCutoff = new Date(now.getTime() - env.ROOM_IDLE_TIMEOUT_MIN * 60_000);
      // The backstop never cuts a grace period short: it waits while any member is connected or still has time.
      const idle = graceCutoff ? await rooms.findIdleRooms(idleCutoff) : [];
      for (const roomId of idle) {
        const closed = await rooms.closeRoom(roomId, "idle", async (room, tx) => {
          // Re-check under the room lock: still idle, and nobody connected or within their grace.
          if (room.lastActivityAt >= idleCutoff) return false;
          const holding = { OR: [{ disconnectedAt: null }, { disconnectedAt: { gt: graceCutoff as Date } }] };
          return (await tx.roomMember.count({ where: { roomId, ...holding } })) === 0;
        });
        if (closed) {
          for (const userId of closed.userIds) this.leaveChannel(userId, roomId, "closed");
          this.scheduleLobbyBroadcast();
        }
      }
      this.deps.buckets.prune(10 * 60_000);
    } finally {
      this.sweeping = false;
    }
  }

  private async expireWaitingMembers(cutoff: Date): Promise<void> {
    const { rooms, realtime, presenceQueue } = this.deps;
    for (const userId of await rooms.findExpiredMembers(cutoff)) {
      await presenceQueue.run(userId, async () => {
        if (realtime.isUserOnline(userId)) return this.reconcilePresence(userId);
        const result = await rooms.expireMember(userId, cutoff);
        if (result) await this.afterLeave(userId, result, "expired");
      });
    }
  }

  /** A running game cannot continue without a player: abort it without a result and close the room. */
  private async closeTimedOutGames(cutoff: Date): Promise<void> {
    const { rooms, realtime, presenceQueue } = this.deps;
    for (const roomId of await rooms.findTimedOutGames(cutoff)) {
      const returned: string[] = [];
      const closed = await rooms.closeRoom(roomId, "disconnect_timeout", async (room, tx) => {
        if (room.status !== "IN_GAME") return false;
        // Re-checked under the room lock, against the sockets that are live right now.
        const expired = await tx.roomMember.findMany({
          where: { roomId, disconnectedAt: { lte: cutoff } },
          select: { userId: true },
        });
        returned.push(...expired.map((m) => m.userId).filter((userId) => realtime.isUserOnline(userId)));
        return returned.length < expired.length;
      });
      if (closed) {
        for (const userId of closed.userIds) this.leaveChannel(userId, roomId, "timeout");
        this.scheduleLobbyBroadcast();
      } else {
        for (const userId of returned) await presenceQueue.run(userId, () => this.reconcilePresence(userId));
      }
    }
  }
}
