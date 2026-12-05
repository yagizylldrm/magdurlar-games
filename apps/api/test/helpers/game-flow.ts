/**
 * Helpers for API integration tests of production games: seat N players, start a game, act on behalf of
 * a game seat, and check that every projection a socket received was addressed to that socket's own seat
 * and user, in version order. Use with `startTestServer({}, { rng: new SeededRng(n) })`.
 */
import type { Ack, GameActionResult, GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import {
  type ClientSocket,
  connectSocket,
  createUser,
  emit,
  emitOk,
  type TestContext,
  type TestUser,
} from "./server.ts";

export interface PlayerSeat<View> {
  user: TestUser;
  socket: ClientSocket;
  /** Game seat (from the server's projection, not the room seat). */
  seat: number;
  latest: GameStateMessage<View> | null;
  /** Every `game:state` push this socket received, in arrival order. */
  pushes: GameStateMessage<View>[];
}

export interface GameTable<View> {
  room: RoomSnapshot;
  gameSessionId: string;
  /** Indexed by game seat. */
  seats: PlayerSeat<View>[];
  /** Highest version every seat has seen. */
  version(): number;
  /** Sends an action for `seat` (envelope filled from that seat's latest projection unless overridden). */
  act(
    seat: number,
    action: unknown,
    envelope?: { gameSessionId?: string; actionId?: string; expectedVersion?: number },
  ): Promise<Ack<GameActionResult>>;
  /** Sends an action that must be accepted, then waits until every seat has the new version. */
  actOk(seat: number, action: unknown): Promise<number>;
  /** `game:sync` for one seat. */
  sync(seat: number): Promise<GameStateMessage<View> | null>;
  waitForVersion(version: number, timeoutMs?: number): Promise<void>;
  close(): void;
}

export async function until(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await Bun.sleep(10);
  }
}

/**
 * Registers `playerCount` users, creates a private room for `gameId` with `gameConfig`, seats and readies
 * everyone, starts the game and waits for every first projection.
 */
export async function startGame<View>(
  ctx: TestContext,
  gameId: string,
  playerCount: number,
  options: { gameConfig?: Record<string, unknown>; prefix?: string } = {},
): Promise<GameTable<View>> {
  const users = await Promise.all(
    Array.from({ length: playerCount }, (_, i) =>
      createUser(ctx, `${options.prefix ?? gameId.replace(/-/g, "")}${i}_`),
    ),
  );
  const pending = await Promise.all(
    users.map(async (user) => {
      const socket = await connectSocket(ctx, user.cookie);
      const entry: PlayerSeat<View> = { user, socket, seat: -1, latest: null, pushes: [] };
      socket.on("game:state", (message) => {
        const typed = message as GameStateMessage<View>;
        entry.pushes.push(typed);
        if (
          !entry.latest ||
          typed.gameSessionId !== entry.latest.gameSessionId ||
          typed.version >= entry.latest.version
        ) {
          entry.latest = typed;
        }
      });
      return entry;
    }),
  );
  const close = () => {
    for (const p of pending) p.socket.close();
  };
  try {
    const [owner, ...guests] = pending as [PlayerSeat<View>, ...PlayerSeat<View>[]];
    const room = await emitOk<RoomSnapshot>(owner.socket, "room:create", {
      name: "Test Masası",
      gameId,
      visibility: "PRIVATE",
      capacity: playerCount,
      gameConfig: options.gameConfig ?? {},
    });
    for (const g of guests) await emitOk(g.socket, "room:join", { code: room.code });
    for (const p of pending) await emitOk(p.socket, "room:setReady", { ready: true });
    const { gameSessionId } = await emitOk<{ gameSessionId: string }>(owner.socket, "room:start", {});
    await until(() => pending.every((p) => p.latest?.gameSessionId === gameSessionId));
    for (const p of pending) {
      const seat = p.latest?.seat;
      if (seat === null || seat === undefined) throw new Error("player received a spectator projection");
      p.seat = seat;
    }
    const seats = [...pending].sort((a, b) => a.seat - b.seat);
    if (seats.some((p, i) => p.seat !== i)) throw new Error("game seats are not contiguous");

    const table: GameTable<View> = {
      room,
      gameSessionId,
      seats,
      version: () => Math.min(...seats.map((s) => s.latest?.version ?? -1)),
      act(seat, action, envelope = {}) {
        const player = seats[seat];
        if (!player?.latest) throw new Error(`no projection for seat ${seat}`);
        return emit<GameActionResult>(player.socket, "game:action", {
          gameSessionId: envelope.gameSessionId ?? player.latest.gameSessionId,
          actionId: envelope.actionId ?? crypto.randomUUID(),
          expectedVersion: envelope.expectedVersion ?? player.latest.version,
          action,
        });
      },
      async actOk(seat, action) {
        const res = await table.act(seat, action);
        if (!res.ok) throw new Error(`seat ${seat} action rejected: ${res.error.code} ${res.error.message}`);
        await table.waitForVersion(res.data.version);
        return res.data.version;
      },
      async sync(seat) {
        const player = seats[seat];
        if (!player) throw new Error(`no seat ${seat}`);
        return emitOk<GameStateMessage<View> | null>(player.socket, "game:sync", {});
      },
      waitForVersion: (version, timeoutMs = 3_000) =>
        until(() => seats.every((s) => (s.latest?.version ?? -1) >= version), timeoutMs),
      close,
    };
    return table;
  } catch (error) {
    close();
    throw error;
  }
}

/**
 * Checks every projection each socket received: addressed to its own game seat, mapping that seat to its
 * own user id, for the expected session, with strictly increasing versions (no reordering, no repeats).
 * Throws with a description of the first violation.
 */
export function assertPrivateDelivery<View>(table: GameTable<View>): void {
  for (const player of table.seats) {
    let previous = -1;
    for (const message of player.pushes) {
      const where = `seat ${player.seat} (${player.user.username}) v${message.version}`;
      if (message.gameSessionId !== table.gameSessionId) throw new Error(`${where}: projection of another session`);
      if (message.seat !== player.seat) throw new Error(`${where}: projection addressed to seat ${message.seat}`);
      const owner = message.players.find((p) => p.seat === player.seat)?.userId;
      if (owner !== player.user.id) throw new Error(`${where}: seat belongs to ${owner}`);
      if (message.version <= previous) throw new Error(`${where}: version not increasing after v${previous}`);
      if ("state" in (message as object)) throw new Error(`${where}: raw state field present`);
      previous = message.version;
    }
  }
}
