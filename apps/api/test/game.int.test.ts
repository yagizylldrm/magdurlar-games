import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import { findKeyPaths } from "@magdurlar/game-engine/testing";
import type { FixturePlayerView } from "@magdurlar/game-fixture";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import {
  type ClientSocket,
  connectSocket,
  createUser,
  emit,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
  type TestUser,
} from "./helpers/server.ts";

type Msg = GameStateMessage<FixturePlayerView>;

interface Seat {
  user: TestUser;
  socket: ClientSocket;
  latest: Msg | null;
  received: { event: string; payload: unknown }[];
}

let ctx: TestContext;
const sockets: ClientSocket[] = [];
/** Session id of the most recent game:state seen by any test client. */
let currentSessionId: string = crypto.randomUUID();

beforeAll(async () => {
  ctx = await startTestServer(
    {},
    { rng: new SeededRng(2026), socketRateLimit: { capacity: 500, refillPerSecond: 500 } },
  );
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

async function seat(user: TestUser, target: TestContext = ctx): Promise<Seat> {
  const socket = await connectSocket(target, user.cookie);
  sockets.push(socket);
  const entry: Seat = { user, socket, latest: null, received: [] };
  socket.onAny((event: string, payload: unknown) => entry.received.push({ event, payload }));
  socket.on("game:state", (m) => {
    entry.latest = m as Msg;
    currentSessionId = m.gameSessionId;
  });
  return entry;
}

async function startFixture(
  count: number,
  gameConfig: Record<string, unknown> = {},
): Promise<{ seats: Seat[]; room: RoomSnapshot }> {
  const users = await Promise.all(Array.from({ length: count }, (_, i) => createUser(ctx, `g${i}_`)));
  const seats = await Promise.all(users.map((u) => seat(u)));
  const [owner, ...guests] = seats as [Seat, ...Seat[]];
  const room = await emitOk<RoomSnapshot>(owner.socket, "room:create", {
    name: "Test Masası",
    gameId: "fixture",
    visibility: "PRIVATE",
    capacity: count,
    gameConfig,
  });
  for (const g of guests) await emitOk(g.socket, "room:join", { code: room.code });
  for (const s of seats) await emitOk(s.socket, "room:setReady", { ready: true });
  await emitOk(owner.socket, "room:start", {});
  await until(() => seats.every((s) => s.latest !== null));
  return { seats, room };
}

async function waitForLockWaiter(timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await ctx.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if ((row?.n ?? 0n) > 0n) return;
    if (Date.now() > deadline) throw new Error("no transaction is waiting on a lock");
    await Bun.sleep(10);
  }
}

async function until(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await Bun.sleep(10);
  }
}

function active(seats: Seat[]): Seat {
  const view = seats[0]?.latest?.view;
  const turn = view?.auction?.activeSeat ?? view?.turn;
  const found = seats.find((s) => s.latest?.seat === turn);
  if (!found) throw new Error("no active seat");
  return found;
}

function chooseAction(view: FixturePlayerView): Record<string, unknown> {
  if (view.phase === "bidding")
    return view.auction?.highestBid === null ? { type: "bid", amount: 1 } : { type: "pass" };
  return { type: "play", card: view.hand[0] };
}

async function playOne(seats: Seat[]): Promise<number> {
  const actor = active(seats);
  const msg = actor.latest as Msg;
  const res = await emitOk<{ version: number }>(actor.socket, "game:action", {
    gameSessionId: msg.gameSessionId,
    actionId: crypto.randomUUID(),
    expectedVersion: msg.version,
    action: chooseAction(msg.view),
  });
  await until(() => seats.every((s) => (s.latest?.version ?? -1) >= res.version));
  return res.version;
}

describe("starting games", () => {
  test("each player receives only their own projection on their private channel", async () => {
    const outsiderUser = await createUser(ctx, "outsider");
    const outsider = await seat(outsiderUser);
    const { seats } = await startFixture(3);
    const session = await ctx.prisma.gameSession.findFirstOrThrow();
    const state = session.state as unknown as { hands: number[][] };
    for (const s of seats) {
      const msg = s.latest as Msg;
      expect(msg.status).toBe("ACTIVE");
      expect(msg.view.hand).toEqual(state.hands[msg.seat as number] ?? []);
      expect(findKeyPaths(msg, "hands")).toEqual([]);
      expect(findKeyPaths(msg, "deck")).toEqual([]);
      expect(findKeyPaths(msg, "state")).toEqual([]);
    }
    expect(new Set(seats.map((s) => s.latest?.seat))).toEqual(new Set([0, 1, 2]));
    expect(outsider.received.filter((r) => r.event === "game:state")).toHaveLength(0);
    expect((await emitOk(outsider.socket, "game:sync", {})) as unknown).toBeNull();
  });

  test("start authorization and seat rules", async () => {
    const users = await Promise.all([createUser(ctx, "t0"), createUser(ctx, "t1")]);
    const [a, b] = await Promise.all(users.map((u) => seat(u)));
    if (!a || !b) throw new Error("setup");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", {
      name: "Takım",
      gameId: "fixture",
      visibility: "PUBLIC",
      capacity: 2,
      gameConfig: { teams: true },
    });
    await emitOk(b.socket, "room:join", { code: room.code });
    await emitOk(a.socket, "room:setReady", { ready: true });
    expect(errorCode(await emit(a.socket, "room:start", {}))).toBe("NOT_ALL_READY");
    await emitOk(b.socket, "room:setReady", { ready: true });
    expect(errorCode(await emit(b.socket, "room:start", {}))).toBe("NOT_OWNER");
    expect(errorCode(await emit(a.socket, "room:start", {}))).toBe("NOT_ENOUGH_PLAYERS");
    expect(errorCode(await emit(a.socket, "room:leave", {}))).toBeNull();
    expect(errorCode(await emit(b.socket, "room:updateSettings", { capacity: 3 }))).toBeNull();
    expect(
      errorCode(
        await emit(a.socket, "room:create", {
          name: "Kötü",
          gameId: "fixture",
          visibility: "PUBLIC",
          capacity: 2,
          gameConfig: { handSize: 99 },
        }),
      ),
    ).toBe("VALIDATION_ERROR");
  });
});

describe("playing", () => {
  test("a full game runs to completion and the room returns to waiting", async () => {
    const { seats, room } = await startFixture(2, { handSize: 3, rounds: 2 });
    for (let i = 0; i < 100 && seats[0]?.latest?.status === "ACTIVE"; i++) await playOne(seats);
    const final = seats[0]?.latest as Msg;
    expect(final.status).toBe("COMPLETED");
    expect(final.outcome?.winnerSeats.length).toBeGreaterThan(0);
    const session = await ctx.prisma.gameSession.findFirstOrThrow();
    expect(session.status).toBe("COMPLETED");
    const events = await ctx.prisma.gameEvent.findMany({
      where: { gameSessionId: session.id },
      orderBy: { version: "asc" },
    });
    expect(events.map((e) => e.version)).toEqual(Array.from({ length: session.version + 1 }, (_, i) => i));
    const roomRow = await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id }, include: { members: true } });
    expect(roomRow.status).toBe("WAITING");
    expect(roomRow.members.every((m) => !m.ready)).toBe(true);
    for (const s of seats) {
      for (const r of s.received) {
        expect(findKeyPaths(r.payload, "hands")).toEqual([]);
        expect(findKeyPaths(r.payload, "deck")).toEqual([]);
      }
    }
  });

  test("rejects out-of-turn, stale, duplicate, illegal and malformed actions without changing state", async () => {
    const { seats } = await startFixture(2, { bidding: false });
    const turnSeat = active(seats);
    const waiting = seats.find((s) => s !== turnSeat) as Seat;
    const version = (turnSeat.latest as Msg).version;
    const otherCard = (waiting.latest as Msg).view.hand[0];
    const myCard = (turnSeat.latest as Msg).view.hand[0];
    const act = (s: Seat, body: Record<string, unknown>) =>
      emit(s.socket, "game:action", { gameSessionId: currentSessionId, ...body });

    expect(
      errorCode(
        await act(waiting, {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: version,
          action: { type: "play", card: otherCard },
        }),
      ),
    ).toBe("NOT_YOUR_TURN");
    expect(
      errorCode(
        await act(turnSeat, {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: version + 3,
          action: { type: "play", card: myCard },
        }),
      ),
    ).toBe("STALE_VERSION");
    expect(
      errorCode(
        await act(turnSeat, {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: version,
          action: { type: "play", card: otherCard },
        }),
      ),
    ).toBe("ILLEGAL_ACTION");
    expect(
      errorCode(
        await act(turnSeat, {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: version,
          action: { type: "teleport" },
        }),
      ),
    ).toBe("VALIDATION_ERROR");
    expect(
      errorCode(
        await act(turnSeat, {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: version,
          action: { type: "play", card: myCard },
          seat: 1,
        }),
      ),
    ).toBe("VALIDATION_ERROR");
    expect(
      errorCode(
        await act(turnSeat, {
          gameSessionId: currentSessionId,
          actionId: "not-a-uuid",
          expectedVersion: version,
          action: { type: "play", card: myCard },
        }),
      ),
    ).toBe("VALIDATION_ERROR");
    expect((await ctx.prisma.gameSession.findFirstOrThrow()).version).toBe(version);

    const actionId = crypto.randomUUID();
    expect(
      (await act(turnSeat, { actionId, expectedVersion: version, action: { type: "play", card: myCard } })).ok,
    ).toBe(true);
    expect(
      errorCode(
        await act(turnSeat, { actionId, expectedVersion: version + 1, action: { type: "play", card: myCard } }),
      ),
    ).toBe("DUPLICATE_ACTION");

    const outsider = await seat(await createUser(ctx, "nosy"));
    expect(
      errorCode(
        await emit(outsider.socket, "game:action", {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: 0,
          action: { type: "pass" },
        }),
      ),
    ).toBe("NOT_IN_ROOM");
  });

  test("concurrent submissions for the same version: exactly one is accepted", async () => {
    const { seats } = await startFixture(2, { bidding: false, handSize: 8 });
    const actor = active(seats);
    const msg = actor.latest as Msg;
    const results = await Promise.all(
      msg.view.hand.map((card) =>
        emit(actor.socket, "game:action", {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: msg.version,
          action: { type: "play", card },
        }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => errorCode(r) === "STALE_VERSION")).toBe(true);
    const session = await ctx.prisma.gameSession.findFirstOrThrow();
    expect(session.version).toBe(msg.version + 1);
    expect(await ctx.prisma.gameEvent.count({ where: { gameSessionId: session.id } })).toBe(session.version + 1);
  });

  test("leaving mid-game aborts the game for everyone", async () => {
    const { seats, room } = await startFixture(2);
    const [a, b] = seats as [Seat, Seat];
    await emitOk(a.socket, "room:leave", {});
    await until(() => b.latest?.status === "ABORTED");
    const roomRow = await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } });
    expect(roomRow.status).toBe("WAITING");
    expect(
      errorCode(
        await emit(b.socket, "game:action", {
          gameSessionId: currentSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: 0,
          action: { type: "pass" },
        }),
      ),
    ).toBe("INVALID_STATE");
  });
});

describe("review checkpoint 3 regressions", () => {
  test("an action addressed to a previous game is rejected in the rematch", async () => {
    const { seats } = await startFixture(2, { bidding: false, handSize: 1 });
    const first = seats[0] as Seat;
    const oldSession = (first.latest as Msg).gameSessionId;
    // Play the 1-card game to completion, then start a rematch.
    for (let i = 0; i < 10 && seats[0]?.latest?.status === "ACTIVE"; i++) await playOne(seats);
    for (const s of seats) await emitOk(s.socket, "room:setReady", { ready: true });
    // startFixture makes the first seat's user the owner.
    await emitOk(first.socket, "room:start", {});
    await until(() => seats.every((s) => s.latest?.gameSessionId !== oldSession && s.latest?.status === "ACTIVE"));
    const actor = active(seats);
    const res = await emit(actor.socket, "game:action", {
      gameSessionId: oldSession,
      actionId: crypto.randomUUID(),
      expectedVersion: (actor.latest as Msg).version,
      action: chooseAction((actor.latest as Msg).view),
    });
    expect(errorCode(res)).toBe("STALE_VERSION");
  });

  test("a former member cannot sync the room's game", async () => {
    const { seats } = await startFixture(2);
    const [a] = seats as [Seat, Seat];
    await emitOk(a.socket, "room:leave", {});
    expect(await emitOk(a.socket, "game:sync", {})).toBeNull();
  });

  test("sockets whose session was revoked in the database never receive private projections", async () => {
    const { seats } = await startFixture(2, { bidding: false });
    const actor = active(seats);
    const victim = seats.find((s) => s !== actor) as Seat;
    // Revoke directly in Postgres (no socket revalidation has run yet; the socket's cached expiry is still valid).
    await ctx.prisma.session.deleteMany({ where: { userId: victim.user.id } });
    const before = victim.received.filter((r) => r.event === "game:state").length;
    const msg = actor.latest as Msg;
    await emitOk(actor.socket, "game:action", {
      gameSessionId: msg.gameSessionId,
      actionId: crypto.randomUUID(),
      expectedVersion: msg.version,
      action: chooseAction(msg.view),
    });
    await until(() => victim.socket.disconnected);
    expect(victim.received.filter((r) => r.event === "game:state").length).toBe(before);
  });

  test("a move waiting for the room lock is refused if the session is revoked meanwhile", async () => {
    const { seats, room } = await startFixture(2, { bidding: false });
    const actor = active(seats);
    const msg = actor.latest as Msg;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = () => {};
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // Another transaction holds the room lock (as a concurrent lobby operation would).
    const holder = ctx.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM room WHERE id = ${room.id} FOR UPDATE`;
        locked();
        await held;
      },
      { timeout: 10_000 },
    );
    await lockTaken;
    const pending = emit(actor.socket, "game:action", {
      gameSessionId: msg.gameSessionId,
      actionId: crypto.randomUUID(),
      expectedVersion: msg.version,
      action: chooseAction(msg.view),
    });
    // Wait until the move has passed the queue guard and is observably blocked on the room lock.
    await waitForLockWaiter();
    // Sign-out while the move waits (completes before the lock is released).
    await ctx.prisma.session.deleteMany({ where: { userId: actor.user.id } });
    release();
    await holder;
    expect(errorCode(await pending)).toBe("UNAUTHENTICATED");
    expect((await ctx.prisma.gameSession.findFirstOrThrow()).version).toBe(msg.version);
  });
});

describe("release gate regressions", () => {
  test("a game:sync reply is withheld if the session is revoked while the reply is pending", async () => {
    const { seats } = await startFixture(2, { bidding: false });
    const victim = seats[0] as Seat;
    const session = await ctx.prisma.session.findFirstOrThrow({ where: { userId: victim.user.id } });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = () => {};
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A sign-out in progress: it holds the session row and deletes it before committing.
    const signOut = ctx.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "session" WHERE id = ${session.id} FOR UPDATE`;
        locked();
        await held;
        await tx.session.delete({ where: { id: session.id } });
      },
      { timeout: 10_000 },
    );
    await lockTaken;
    const pending = emit(victim.socket, "game:sync", {});
    // The projection is built and the reply waits for the session row.
    await waitForLockWaiter();
    release();
    await signOut;
    const res = await pending;
    expect(errorCode(res)).toBe("UNAUTHENTICATED");
    expect(JSON.stringify(res)).not.toContain('"hand"');
  });

  test("game:sync returns the active rematch even if an older game has a later creation time", async () => {
    const { seats } = await startFixture(2, { bidding: false, handSize: 1 });
    const first = seats[0] as Seat;
    const oldSession = (first.latest as Msg).gameSessionId;
    for (let i = 0; i < 10 && seats[0]?.latest?.status === "ACTIVE"; i++) await playOne(seats);
    for (const s of seats) await emitOk(s.socket, "room:setReady", { ready: true });
    await emitOk(first.socket, "room:start", {});
    await until(() => seats.every((s) => s.latest?.gameSessionId !== oldSession && s.latest?.status === "ACTIVE"));
    const rematch = (first.latest as Msg).gameSessionId;
    // Clock rollback: the finished game appears newer than the running rematch.
    await ctx.prisma.gameSession.update({
      where: { id: oldSession },
      data: { createdAt: new Date(Date.now() + 3_600_000) },
    });
    const synced = await emitOk<Msg>(first.socket, "game:sync", {});
    expect(synced.gameSessionId).toBe(rematch);
    expect(synced.status).toBe("ACTIVE");
  });
});

describe("restart and reconnection", () => {
  test("a restarted server rehydrates the game; snapshots and duplicate protection survive", async () => {
    const { seats } = await startFixture(2, { handSize: 4 });
    await playOne(seats);
    const lastEvent = await ctx.prisma.gameEvent.findFirstOrThrow({
      where: { gameSessionId: currentSessionId, actionId: { not: null } },
      orderBy: { version: "desc" },
    });
    const before = seats.map((s) => s.latest as Msg);

    const restarted = await startTestServer();
    try {
      const reconnected = await Promise.all(seats.map((s) => seat(s.user, restarted)));
      for (const [i, s] of reconnected.entries()) {
        const snapshot = await emitOk<Msg>(s.socket, "game:sync", {});
        expect(snapshot.version).toBe(before[i]?.version as number);
        expect(snapshot.view).toEqual(before[i]?.view as FixturePlayerView);
        s.latest = snapshot;
      }
      const original = reconnected.find((s) => s.user.id === lastEvent.actorUserId) as Seat;
      const actor = active(reconnected);
      expect(
        errorCode(
          await emit(original.socket, "game:action", {
            gameSessionId: (actor.latest as Msg).gameSessionId,
            actionId: lastEvent.actionId,
            expectedVersion: (actor.latest as Msg).version,
            action: chooseAction((actor.latest as Msg).view),
          }),
        ),
      ).toBe("DUPLICATE_ACTION");
      const res = await emitOk<{ version: number }>(actor.socket, "game:action", {
        gameSessionId: (actor.latest as Msg).gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: (actor.latest as Msg).version,
        action: chooseAction((actor.latest as Msg).view),
      });
      expect(res.version).toBe((before[0]?.version as number) + 1);
    } finally {
      await restarted.stop();
    }
  });

  test("production refuses seeded randomness", async () => {
    await expect(
      startTestServer({ NODE_ENV: "production", ENABLE_TEST_GAMES: "false" }, { rng: new SeededRng(1) }),
    ).rejects.toThrow(/secure randomness/);
  });
});
