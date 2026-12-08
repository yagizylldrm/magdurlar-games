import { isUniqueViolation, type Prisma, type PrismaClient } from "@magdurlar/database";
import {
  type AnyGameDefinition,
  assertProductionRng,
  buildSeats,
  type CommitRequest,
  DuplicateActionError,
  type GameRegistry,
  GameRuntime,
  type Rng,
  StaleStateError,
} from "@magdurlar/game-engine";
import {
  GAME_CATALOG,
  type GameActionEnvelopeSchema,
  type GameActionResult,
  type GameListItem,
  type GameOutcome,
  type GameSessionStatus,
  type GameStateMessage,
} from "@magdurlar/shared";
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import type { SessionResolver } from "../auth/session.ts";
import { DomainError } from "../errors.ts";
import { KeyedQueue } from "../infra/keyed-queue.ts";
import { finishRoomGame, lockRoomById } from "../lobby/room-service.ts";
import type { Realtime } from "../realtime/server.ts";
import type { GameLauncher, GameLimits, GamePlayer } from "./launcher.ts";

type Tx = Prisma.TransactionClient;

/** Stored in game_session.players: game seat (0..n-1) → user, plus the room seat they came from. */
interface StoredPlayer {
  seat: number;
  userId: string;
  roomSeat: number;
}

const TX_OPTIONS = { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: 10_000 } as const;

export interface GameServiceDeps {
  prisma: PrismaClient;
  registry: GameRegistry;
  rng: Rng;
  realtime: Realtime;
  sessions: SessionResolver;
  log: FastifyBaseLogger;
  production: boolean;
}

/**
 * Bridges the pure engine to persistence and transport. One `GameRuntime` per active session,
 * created lazily (also after a restart) from the latest persisted snapshot.
 */
const DELIVERY_ATTEMPTS = 3;

export class GameService implements GameLauncher {
  private readonly runtimes = new Map<string, GameRuntime>();
  private readonly loading = new Map<string, Promise<GameRuntime | null>>();
  private readonly notifications = new KeyedQueue();
  /** Set by the composition root: re-broadcast room state after a game ends. */
  onRoomChanged: (roomId: string) => Promise<void> = async () => {};

  constructor(private readonly deps: GameServiceDeps) {
    assertProductionRng(deps.rng, deps.production);
  }

  // ---------------------------------------------------------------------------
  // GameLauncher (lobby seam)
  // ---------------------------------------------------------------------------

  limits(gameId: string): GameLimits | null {
    const def = this.deps.registry.get(gameId)?.definition;
    if (def) return { minPlayers: def.minPlayers, maxPlayers: def.maxPlayers };
    const entry = GAME_CATALOG.find((g) => g.id === gameId);
    return entry ? { minPlayers: entry.minPlayers, maxPlayers: entry.maxPlayers } : null;
  }

  /** Whether a room of this capacity can be played (range plus the catalog's allowed seat counts). */
  capacityAllowed(gameId: string, capacity: number): boolean {
    const limits = this.limits(gameId);
    if (!limits || capacity < limits.minPlayers || capacity > limits.maxPlayers) return false;
    const entry = GAME_CATALOG.find((g) => g.id === gameId);
    return !entry?.seatCounts || entry.seatCounts.includes(capacity);
  }

  teamPlan(gameId: string, config: unknown, memberSeats: readonly number[], capacity: number): (number | null)[] {
    const none = Array.from({ length: capacity }, () => null as number | null);
    const def = this.deps.registry.get(gameId)?.definition;
    if (!def?.assignTeams) return none;
    const parsed = def.configSchema.safeParse(config ?? {});
    if (!parsed.success) return none;
    const cfg = parsed.data;
    const plan = (count: number): (number | null)[] | null => {
      try {
        if (count < 1 || def.checkSeats?.(cfg, count)) return null;
        return def.assignTeams?.(cfg, count) ?? null;
      } catch {
        return null;
      }
    };
    // Game seats are the room seats compacted in order (see start()), so map by rank when started as-is.
    const seats = [...memberSeats].sort((a, b) => a - b);
    const now = plan(seats.length);
    if (now) {
      const out = [...none];
      seats.forEach((seat, rank) => {
        if (seat < capacity) out[seat] = now[rank] ?? null;
      });
      return out;
    }
    // Not startable yet (e.g. a team game waiting for its fourth player): show the plan for a full table.
    const full = plan(capacity);
    return full ? none.map((_, seat) => full[seat] ?? null) : none;
  }

  isAvailable(gameId: string): boolean {
    return this.deps.registry.has(gameId);
  }

  listGames(): GameListItem[] {
    const catalog = GAME_CATALOG.map((g) => ({ ...g, available: this.deps.registry.has(g.id), testOnly: false }));
    const testGames = this.deps.registry
      .list()
      .filter((g) => g.testOnly && g.definition.meta)
      .map(({ definition: d }) => ({
        id: d.id,
        name: d.meta?.name ?? d.id,
        description: d.meta?.description ?? "",
        category: d.meta?.category ?? "card",
        teams: d.meta?.teams ?? false,
        minPlayers: d.minPlayers,
        maxPlayers: d.maxPlayers,
        available: true,
        testOnly: true,
      }));
    return [...catalog, ...testGames];
  }

  normalizeConfig(gameId: string, raw: Record<string, unknown> | undefined): Prisma.InputJsonValue {
    const def = this.deps.registry.get(gameId)?.definition;
    if (!def) {
      if (raw && Object.keys(raw).length > 0) throw new DomainError("VALIDATION_ERROR", "Bu oyunun ayarı yok.");
      return {};
    }
    const input = raw ?? {};
    if (!def.configSchema.safeParse(input).success)
      throw new DomainError("VALIDATION_ERROR", "Oyun ayarları geçersiz.");
    // Store the validated *input*; it is parsed into the game's config at start (schemas may transform).
    return input as Prisma.InputJsonValue;
  }

  async start(
    tx: Tx,
    input: { roomId: string; gameId: string; config: unknown; players: GamePlayer[] },
  ): Promise<{ gameSessionId: string }> {
    const def = this.deps.registry.get(input.gameId)?.definition;
    if (!def) throw new DomainError("GAME_NOT_AVAILABLE", "Bu oyun henüz oynanabilir değil.");
    const parsed = def.configSchema.safeParse(input.config ?? {});
    if (!parsed.success) throw new DomainError("VALIDATION_ERROR", "Oyun ayarları geçersiz.");
    const config = parsed.data;
    const seatProblem = def.checkSeats?.(config, input.players.length);
    if (seatProblem) throw new DomainError("NOT_ENOUGH_PLAYERS", seatProblem);

    // Game seats are contiguous (0..n-1) in room-seat order.
    const players: StoredPlayer[] = [...input.players]
      .sort((a, b) => a.seat - b.seat)
      .map((p, index) => ({ seat: index, userId: p.userId, roomSeat: p.seat }));
    const seats = buildSeats(
      def,
      config,
      players.map((p) => p.seat),
    );
    const state = def.setup({ seats, config, rng: this.deps.rng });

    const session = await tx.gameSession.create({
      data: {
        roomId: input.roomId,
        gameId: input.gameId,
        state: state as Prisma.InputJsonValue,
        config: config as Prisma.InputJsonValue,
        players: players as unknown as Prisma.InputJsonValue,
      },
    });
    await tx.gameEvent.create({
      data: {
        gameSessionId: session.id,
        version: 0,
        type: "game_started",
        payload: { players } as unknown as Prisma.InputJsonValue,
      },
    });
    return { gameSessionId: session.id };
  }

  async afterStart(gameSessionId: string): Promise<void> {
    // Runs after the start transaction committed: notification failures must not surface as a failed start.
    try {
      await this.load(gameSessionId);
      await this.broadcast(gameSessionId);
    } catch (error) {
      this.deps.log.error({ err: error, gameSessionId }, "game start broadcast failed");
    }
  }

  async abortActive(tx: Tx, roomId: string, reason: string): Promise<string | null> {
    const active = await tx.gameSession.findFirst({ where: { roomId, status: "ACTIVE" } });
    if (!active) return null;
    const outcome: GameOutcome = { winnerSeats: [], scores: {}, reason };
    await tx.gameSession.update({
      where: { id: active.id },
      data: {
        status: "ABORTED",
        endedAt: new Date(),
        outcome: outcome as unknown as Prisma.InputJsonValue,
        version: active.version + 1,
      },
    });
    await tx.gameEvent.create({
      data: { gameSessionId: active.id, version: active.version + 1, type: "game_aborted", payload: { reason } },
    });
    return active.id;
  }

  async afterAbort(gameSessionId: string): Promise<void> {
    this.runtimes.delete(gameSessionId);
    // A load that read the game while it was still active would cache it again when it finishes.
    const pending = this.loading.get(gameSessionId);
    if (pending) {
      void pending.then(
        () => this.runtimes.delete(gameSessionId),
        () => undefined,
      );
    }
    // Runs after the abort committed: never throw, so callers always finish their cleanup.
    try {
      await this.broadcast(gameSessionId);
    } catch (error) {
      this.deps.log.error({ err: error, gameSessionId }, "game abort broadcast failed");
    }
  }

  // ---------------------------------------------------------------------------
  // Player-facing operations (socket handlers)
  // ---------------------------------------------------------------------------

  async handleAction(
    userId: string,
    sessionId: string,
    envelope: z.output<typeof GameActionEnvelopeSchema>,
  ): Promise<GameActionResult> {
    const { session, player } = await this.activeSessionFor(userId);
    if (envelope.gameSessionId !== session.id) {
      throw new DomainError("STALE_VERSION", "Bu hamle başka bir oyuna ait.", { gameSessionId: session.id });
    }
    let runtime = await this.load(session.id);
    // Another writer advanced the stored state (e.g. a second process): drop the cached runtime.
    if (runtime && runtime.version < session.version) {
      this.runtimes.delete(session.id);
      runtime = await this.load(session.id);
    }
    if (!runtime) throw new DomainError("INVALID_STATE", "Aktif oyun yok.");
    const result = await runtime.submit(player.seat, {
      actionId: envelope.actionId,
      expectedVersion: envelope.expectedVersion,
      action: envelope.action,
      // Early check inside the runtime queue; the commit transaction re-checks it under lock.
      guard: async () => (await this.deps.sessions.currentExpiry(sessionId)) !== null,
      context: { sessionId },
    });
    if (runtime.isStale) this.runtimes.delete(session.id);
    if (!result.ok) throw new DomainError(result.code, result.message, { version: result.version });

    // The move is committed. Notifications run after the ack is sent (next macrotask), serialized per
    // game so clients see versions in order; their failures are logged and never affect the ack.
    if (result.outcome) this.runtimes.delete(session.id);
    const outcome = result.outcome;
    void this.notifications.run(session.id, async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      await this.notify("game broadcast failed", session.id, () => this.broadcast(session.id));
      if (outcome) {
        await this.notify("room update after game end failed", session.id, () => this.onRoomChanged(session.roomId));
      }
    });
    return { version: result.version };
  }

  /** Current game state for the caller's room (reconnect snapshot), or null if the room never had a game. */
  async sync(userId: string): Promise<GameStateMessage | null> {
    // Membership is part of the same query, so a caller who just left cannot read the room's next game.
    // The active session is authoritative (as in the room snapshot); creation time only orders finished
    // games, so a clock rollback cannot surface an old game in place of a running rematch.
    const member = { room: { members: { some: { userId } } } };
    const session =
      (await this.deps.prisma.gameSession.findFirst({ where: { ...member, status: "ACTIVE" } })) ??
      (await this.deps.prisma.gameSession.findFirst({ where: member, orderBy: { createdAt: "desc" } }));
    if (!session) return null;
    const player = (session.players as unknown as StoredPlayer[]).find((p) => p.userId === userId);
    return this.messageFor(session.id, player ? player.seat : null);
  }

  /** Projection message for one seat (or a spectator when seat is null). Never includes raw state. */
  async messageFor(gameSessionId: string, seat: number | null): Promise<GameStateMessage | null> {
    const session = await this.deps.prisma.gameSession.findUnique({ where: { id: gameSessionId } });
    if (!session) return null;
    const def = this.deps.registry.get(session.gameId)?.definition;
    if (!def) return null;
    const players = (session.players as unknown as StoredPlayer[]).map((p) => ({ seat: p.seat, userId: p.userId }));
    const runtime = session.status === "ACTIVE" ? await this.load(session.id) : null;
    if (runtime && runtime.version >= session.version) {
      // Everything from the runtime's single in-memory snapshot (it is at least as new as the row).
      const outcome = runtime.outcome();
      return {
        gameSessionId: session.id,
        gameId: session.gameId,
        startedAt: session.createdAt.toISOString(),
        version: runtime.version,
        status: outcome ? "COMPLETED" : "ACTIVE",
        seat,
        players,
        view: runtime.projectFor(seat),
        outcome,
      };
    }
    // Everything from the single persisted row.
    return {
      gameSessionId: session.id,
      gameId: session.gameId,
      startedAt: session.createdAt.toISOString(),
      version: session.version,
      status: session.status as GameSessionStatus,
      seat,
      players,
      view: project(def, session.state, seat),
      outcome: (session.outcome as unknown as GameOutcome | null) ?? null,
    };
  }

  /**
   * After participants were detached from stored games: send every table still showing one of them its current
   * projection (same version, new participant list), so open screens drop the old id.
   */
  async refreshDetached(gameSessionIds: string[]): Promise<void> {
    if (gameSessionIds.length === 0) return;
    const rooms = await this.deps.prisma.gameSession.findMany({
      where: { id: { in: gameSessionIds }, room: { status: { not: "CLOSED" } } },
      distinct: ["roomId"],
      select: { roomId: true },
    });
    for (const { roomId } of rooms) {
      // The one game a member of this room can be looking at, chosen as `sync` chooses it.
      const shown =
        (await this.deps.prisma.gameSession.findFirst({ where: { roomId, status: "ACTIVE" } })) ??
        (await this.deps.prisma.gameSession.findFirst({ where: { roomId }, orderBy: { createdAt: "desc" } }));
      if (!shown || !gameSessionIds.includes(shown.id)) continue;
      const players = shown.players as unknown as StoredPlayer[];
      const members = await this.deps.prisma.roomMember.findMany({ where: { roomId }, select: { userId: true } });
      for (const { userId } of members) {
        await this.notify("participant refresh failed", shown.id, async () => {
          const message = await this.messageFor(shown.id, players.find((p) => p.userId === userId)?.seat ?? null);
          if (message) await this.deps.realtime.emitPrivate(userId, "game:state", message);
        });
      }
    }
  }

  /** Send each seated player their own projection, on their private user channel only. */
  async broadcast(gameSessionId: string): Promise<void> {
    const session = await this.deps.prisma.gameSession.findUnique({
      where: { id: gameSessionId },
      select: { players: true },
    });
    if (!session) return;
    for (const player of session.players as unknown as StoredPlayer[]) {
      // One recipient's failure must not stop delivery to the others.
      // A transient failure must not leave a player on a stale turn with a live socket: retry with backoff.
      for (let attempt = 0; attempt < DELIVERY_ATTEMPTS; attempt++) {
        let delivered = false;
        await this.notify("game state delivery failed", gameSessionId, async () => {
          const message = await this.messageFor(gameSessionId, player.seat);
          if (message) await this.deps.realtime.emitPrivate(player.userId, "game:state", message);
          delivered = true;
        });
        if (delivered) break;
        if (attempt < DELIVERY_ATTEMPTS - 1) await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private async notify(message: string, gameSessionId: string, task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.deps.log.error({ err: error, gameSessionId }, message);
    }
  }

  private async activeSessionFor(userId: string) {
    const member = await this.deps.prisma.roomMember.findUnique({ where: { userId }, select: { roomId: true } });
    if (!member) throw new DomainError("NOT_IN_ROOM", "Bir odada değilsiniz.");
    const session = await this.deps.prisma.gameSession.findFirst({
      where: { roomId: member.roomId, status: "ACTIVE" },
    });
    if (!session) throw new DomainError("INVALID_STATE", "Aktif oyun yok.");
    const player = (session.players as unknown as StoredPlayer[]).find((p) => p.userId === userId);
    // Seat is derived from the stored player list, never from the client.
    if (!player) throw new DomainError("FORBIDDEN", "Bu oyunda koltuğunuz yok.");
    return { session, player };
  }

  private load(gameSessionId: string): Promise<GameRuntime | null> {
    const cached = this.runtimes.get(gameSessionId);
    if (cached) return Promise.resolve(cached);
    const pending = this.loading.get(gameSessionId);
    if (pending) return pending;
    const promise = this.loadFromDatabase(gameSessionId).finally(() => this.loading.delete(gameSessionId));
    this.loading.set(gameSessionId, promise);
    return promise;
  }

  private async loadFromDatabase(gameSessionId: string): Promise<GameRuntime | null> {
    const session = await this.deps.prisma.gameSession.findUnique({ where: { id: gameSessionId } });
    if (session?.status !== "ACTIVE") return null;
    const def = this.deps.registry.get(session.gameId)?.definition;
    if (!def) {
      this.deps.log.error({ gameSessionId, gameId: session.gameId }, "active session for unregistered game");
      return null;
    }
    const players = session.players as unknown as StoredPlayer[];
    const recent = await this.deps.prisma.gameEvent.findMany({
      where: { gameSessionId, actionId: { not: null } },
      orderBy: { version: "desc" },
      take: 512,
      select: { actionId: true, actorUserId: true },
    });
    const seatOf = new Map(players.map((p) => [p.userId, p.seat]));
    const runtime = new GameRuntime(def, {
      state: session.state,
      version: session.version,
      seats: buildSeats(
        def,
        session.config,
        players.map((p) => p.seat),
      ),
      rng: this.deps.rng,
      persistence: { commit: (request) => this.commit(session.id, session.roomId, players, request) },
      recentActions: recent.flatMap((r) => {
        const seat = r.actorUserId ? seatOf.get(r.actorUserId) : undefined;
        return r.actionId && seat !== undefined ? [{ seat, actionId: r.actionId }] : [];
      }),
    });
    this.runtimes.set(gameSessionId, runtime);
    return runtime;
  }

  /**
   * Atomic transition: lock the room (same lock order as the lobby: room → session), check the
   * stored version, write state + history, and finish the room when the game completes.
   */
  private async commit(
    gameSessionId: string,
    roomId: string,
    players: StoredPlayer[],
    request: CommitRequest,
  ): Promise<void> {
    const actor = players.find((p) => p.seat === request.seat);
    try {
      await this.deps.prisma.$transaction(async (tx) => {
        const room = await lockRoomById(tx, roomId);
        if (room?.status !== "IN_GAME") throw new StaleStateError("game no longer active");
        // Re-check the actor's auth session under lock: FOR SHARE orders this write against a
        // concurrent sign-out/revocation (which deletes the row).
        const sessionId = request.context?.sessionId;
        if (sessionId) {
          const rows = await tx.$queryRaw<{ expiresAt: Date }[]>`
            SELECT "expiresAt" FROM "session" WHERE "id" = ${sessionId} FOR SHARE`;
          const expiresAt = rows[0]?.expiresAt;
          if (!expiresAt || expiresAt.getTime() <= Date.now()) {
            throw new DomainError("UNAUTHENTICATED", "Oturum sona erdi.");
          }
        }
        const updated = await tx.gameSession.updateMany({
          where: { id: gameSessionId, version: request.previousVersion, status: "ACTIVE" },
          data: {
            version: request.version,
            state: request.state as Prisma.InputJsonValue,
            ...(request.outcome
              ? {
                  status: "COMPLETED" as const,
                  outcome: request.outcome as unknown as Prisma.InputJsonValue,
                  endedAt: new Date(),
                }
              : {}),
          },
        });
        if (updated.count !== 1) throw new StaleStateError();
        await tx.gameEvent.create({
          data: {
            gameSessionId,
            version: request.version,
            actorUserId: actor?.userId ?? null,
            actionId: request.actionId,
            type: "action",
            payload: {
              seat: request.seat,
              action: request.action,
              events: request.events,
            } as unknown as Prisma.InputJsonValue,
          },
        });
        if (request.outcome) await finishRoomGame(tx, roomId);
        else await tx.room.update({ where: { id: roomId }, data: { lastActivityAt: new Date() } });
      }, TX_OPTIONS);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateActionError();
      throw error;
    }
  }
}

function project(def: AnyGameDefinition, state: unknown, seat: number | null): unknown {
  return seat === null ? def.projectForSpectator(state) : def.projectForPlayer(state, seat);
}
