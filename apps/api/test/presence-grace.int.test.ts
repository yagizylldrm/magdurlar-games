import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { RoomClosedReason, RoomListItem, RoomSnapshot } from "@magdurlar/shared";
import { until } from "./helpers/game-flow.ts";
import {
  type ClientSocket,
  connectSocket,
  createUser,
  emitOk,
  http,
  resetState,
  startTestServer,
  type TestContext,
  type TestUser,
} from "./helpers/server.ts";

/** The 300 s disconnect grace, driven by an injected clock: nothing here waits for real time. */
let ctx: TestContext;
let now = Date.now() - 60_000;
const clock = () => now;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  // Booted "a minute ago", so the post-restart window is over unless a test restarts the server.
  ctx = await startTestServer({}, { clock });
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  now = Date.now();
  await resetState(ctx);
});
afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  await Bun.sleep(50);
});

interface Player {
  user: TestUser;
  socket: ClientSocket;
  closedWith: RoomClosedReason[];
}

async function connect(user: TestUser, target = ctx): Promise<ClientSocket> {
  const socket = await connectSocket(target, user.cookie);
  sockets.push(socket);
  return socket;
}

async function player(prefix: string): Promise<Player> {
  const user = await createUser(ctx, prefix);
  const socket = await connect(user);
  const closedWith: RoomClosedReason[] = [];
  socket.on("room:closed", ({ reason }) => closedWith.push(reason));
  return { user, socket, closedWith };
}

/** A room of `count` players for `gameId`, the first one owning it. */
async function table(count: number, gameId = "okey", capacity = 4): Promise<{ room: RoomSnapshot; players: Player[] }> {
  const players: Player[] = [];
  for (let i = 0; i < count; i++) players.push(await player(`g${i}_`));
  const [owner, ...guests] = players as [Player, ...Player[]];
  const room = await emitOk<RoomSnapshot>(owner.socket, "room:create", {
    name: "Bekleme",
    gameId,
    visibility: "PUBLIC",
    capacity,
  });
  for (const guest of guests) await emitOk(guest.socket, "room:join", { code: room.code });
  return { room, players };
}

async function startedGame(): Promise<{ room: RoomSnapshot; players: Player[] }> {
  const t = await table(2, "tavla", 2);
  for (const p of t.players) await emitOk(p.socket, "room:setReady", { ready: true });
  await emitOk(t.players[0]?.socket as ClientSocket, "room:start", {});
  return t;
}

const memberOf = (user: TestUser, target = ctx) => target.prisma.roomMember.findUnique({ where: { userId: user.id } });
const roomRow = (id: string, target = ctx) => target.prisma.room.findUniqueOrThrow({ where: { id } });

/** Closes every socket given and waits until the server has recorded the disconnect. */
async function drop(player: Player, ...extra: ClientSocket[]): Promise<void> {
  for (const s of [player.socket, ...extra]) s.close();
  const deadline = Date.now() + 3_000;
  while ((await memberOf(player.user))?.disconnectedAt === null) {
    if (Date.now() > deadline) throw new Error("disconnect not recorded");
    await Bun.sleep(10);
  }
}

/** Moves the clock to `seconds` after `from` and runs the cleanup worker once. */
async function sweepAt(from: number, seconds: number, target = ctx): Promise<void> {
  now = from + seconds * 1000;
  await target.server.lobby.sweep();
}

describe("waiting rooms", () => {
  test("a disconnected guest keeps the seat at 299 s and loses it at 300 s", async () => {
    const { room, players } = await table(2);
    const [owner, guest] = players as [Player, Player];
    let latest: RoomSnapshot | null = null;
    owner.socket.on("room:state", (s) => {
      latest = s;
    });
    const listed: RoomListItem[][] = [];
    await emitOk(owner.socket, "lobby:subscribe", {});
    owner.socket.on("lobby:rooms", (rooms) => listed.push(rooms));
    const from = now;
    await drop(guest);
    await until(() => latest?.members.some((m) => !m.online) === true);
    const offline = (latest as unknown as RoomSnapshot).members.find((m) => !m.online);
    expect(offline?.reconnectDeadline).toBe(from + 300_000);
    expect((latest as unknown as RoomSnapshot).serverNow).toBe(from);

    await sweepAt(from, 299);
    expect(await memberOf(guest.user)).not.toBeNull();
    await sweepAt(from, 300);
    expect(await memberOf(guest.user)).toBeNull();
    await until(() => latest?.members.length === 1 && listed.at(-1)?.[0]?.memberCount === 1);
    expect((await roomRow(room.id)).status).toBe("WAITING");
    expect(await memberOf(owner.user)).not.toBeNull();
  });

  test("an expired host hands the room to a connected member", async () => {
    const { room, players } = await table(2);
    const [owner, guest] = players as [Player, Player];
    const from = now;
    await drop(owner);
    await sweepAt(from, 300);
    expect(await memberOf(owner.user)).toBeNull();
    expect((await roomRow(room.id)).ownerId).toBe(guest.user.id);
  });

  test("an abandoned single-player room closes and leaves the lobby", async () => {
    const { room, players } = await table(1);
    const from = now;
    await drop(players[0] as Player);
    await sweepAt(from, 299);
    expect((await roomRow(room.id)).status).toBe("WAITING");
    await sweepAt(from, 300);
    expect(await roomRow(room.id)).toMatchObject({ status: "CLOSED", code: null });
    const watcher = await player("watch");
    const res = await http<{ rooms: RoomListItem[] }>(ctx, "GET", "/api/rooms", { cookie: watcher.user.cookie });
    expect(res.body.rooms).toEqual([]);
  });

  test("with everyone gone the room closes five minutes after the last disconnect", async () => {
    const { room, players } = await table(2);
    const [owner, guest] = players as [Player, Player];
    const from = now;
    await drop(owner);
    now = from + 100_000;
    await drop(guest);
    await sweepAt(from, 300);
    expect((await roomRow(room.id)).status).toBe("WAITING");
    await sweepAt(from, 400);
    expect((await roomRow(room.id)).status).toBe("CLOSED");
  });

  test("reconnecting before the deadline cancels the expiry", async () => {
    const { players } = await table(2);
    const guest = players[1] as Player;
    const from = now;
    await drop(guest);
    now = from + 299_000;
    const back = await connect(guest.user);
    const synced = await emitOk<RoomSnapshot>(back, "room:sync", {});
    await Bun.sleep(100);
    expect((await memberOf(guest.user))?.disconnectedAt).toBeNull();
    expect(synced.members.find((m) => m.userId === guest.user.id)).toBeDefined();
    await sweepAt(from, 600);
    expect(await memberOf(guest.user)).not.toBeNull();
  });

  test("one of two tabs closing is not a disconnect", async () => {
    const { players } = await table(2);
    const guest = players[1] as Player;
    const second = await connect(guest.user);
    await emitOk(second, "room:sync", {});
    const from = now;
    guest.socket.close();
    await Bun.sleep(150);
    await sweepAt(from, 600);
    expect((await memberOf(guest.user))?.disconnectedAt).toBeNull();
    await drop(guest, second);
    await sweepAt(now, 300);
    expect(await memberOf(guest.user)).toBeNull();
  });

  test("a seat recorded as online without any socket is noticed and then expires", async () => {
    const { players } = await table(2);
    const guest = players[1] as Player;
    await drop(guest);
    await ctx.prisma.roomMember.update({ where: { userId: guest.user.id }, data: { disconnectedAt: null } });
    const from = now;
    await sweepAt(from, 0);
    expect((await memberOf(guest.user))?.disconnectedAt?.getTime()).toBe(from);
    await sweepAt(from, 300);
    expect(await memberOf(guest.user)).toBeNull();
  });

  test("connected but idle members are never removed", async () => {
    const { room, players } = await table(2);
    await ctx.prisma.room.update({ where: { id: room.id }, data: { lastActivityAt: new Date(0) } });
    await sweepAt(now, 3_600);
    expect((await roomRow(room.id)).status).toBe("WAITING");
    for (const p of players) expect(await memberOf(p.user)).not.toBeNull();
  });
});

describe("active games", () => {
  test("a player gone for 300 s aborts the game without a result and closes the room", async () => {
    const { room, players } = await startedGame();
    const [stayer, leaver] = players as [Player, Player];
    const from = now;
    await drop(leaver);
    await sweepAt(from, 299);
    const session = () => ctx.prisma.gameSession.findFirstOrThrow({ where: { roomId: room.id } });
    expect((await session()).status).toBe("ACTIVE");
    await sweepAt(from, 300);
    expect(await session()).toMatchObject({
      status: "ABORTED",
      outcome: { winnerSeats: [], scores: {}, reason: "disconnect_timeout" },
    });
    expect(await roomRow(room.id)).toMatchObject({ status: "CLOSED", code: null });
    await until(() => stayer.closedWith.includes("timeout"));
    expect(await ctx.prisma.gameSession.count({ where: { status: "COMPLETED" } })).toBe(0);
    expect(await ctx.prisma.gameEvent.count({ where: { type: "game_aborted" } })).toBe(1);
    expect(await ctx.prisma.roomMember.count()).toBe(0);
    // No stale membership keeps either account from starting again.
    for (const user of [stayer.user, leaver.user]) {
      const socket = await connect(user);
      await emitOk(socket, "room:create", { name: "Yeni", gameId: "tavla", visibility: "PUBLIC", capacity: 2 });
    }
  });

  test("when every player is gone the game is aborted at the first deadline", async () => {
    const { room, players } = await startedGame();
    const from = now;
    await drop(players[0] as Player);
    now = from + 100_000;
    await drop(players[1] as Player);
    await sweepAt(from, 300);
    expect((await roomRow(room.id)).status).toBe("CLOSED");
  });

  test("a player who is back when the cleanup runs is not timed out", async () => {
    const { room, players } = await startedGame();
    const leaver = players[1] as Player;
    const from = now;
    await drop(leaver);
    const back = await connect(leaver.user);
    await until(() => back.connected);
    await Bun.sleep(100);
    // The stored timestamp is stale (as if the presence write had not happened yet).
    await ctx.prisma.roomMember.update({ where: { userId: leaver.user.id }, data: { disconnectedAt: new Date(from) } });
    await sweepAt(from, 300);
    expect((await roomRow(room.id)).status).toBe("IN_GAME");
    expect((await memberOf(leaver.user))?.disconnectedAt).toBeNull();
  });

  test("a reconnect racing the cleanup ends in one consistent state", async () => {
    const { room, players } = await startedGame();
    const leaver = players[1] as Player;
    const from = now;
    await drop(leaver);
    now = from + 300_000;
    const [, back] = await Promise.all([ctx.server.lobby.sweep(), connect(leaver.user)]);
    await Bun.sleep(200);
    const closed = (await roomRow(room.id)).status === "CLOSED";
    expect(await ctx.prisma.roomMember.count()).toBe(closed ? 0 : 2);
    expect((await ctx.prisma.gameSession.findFirstOrThrow()).status).toBe(closed ? "ABORTED" : "ACTIVE");
    const synced = await emitOk<RoomSnapshot | null>(back, "room:sync", {});
    expect(synced === null).toBe(closed);
  });
});

describe("closure confirmation", () => {
  test("only a player of the timed-out game is told it was a timeout", async () => {
    const { room, players } = await startedGame();
    const [stayer, leaver] = players as [Player, Player];
    const outsider = await player("outsider");
    expect(await emitOk(stayer.socket, "room:closure", { roomId: room.id })).toBeNull();
    const from = now;
    await drop(leaver);
    await sweepAt(from, 300);
    const back = await connect(leaver.user);
    expect(await emitOk<string | null>(back, "room:closure", { roomId: room.id })).toBe("timeout");
    expect(await emitOk(outsider.socket, "room:closure", { roomId: room.id })).toBeNull();
  });

  test("a seat lost while the room stays open is not reported as a closure", async () => {
    const { room, players } = await table(2);
    const guest = players[1] as Player;
    const from = now;
    await drop(guest);
    await sweepAt(from, 300);
    const back = await connect(guest.user);
    expect(await emitOk(back, "room:closure", { roomId: room.id })).toBeNull();
  });
});

describe("idle backstop", () => {
  test("never closes a room whose absent players still have grace left", async () => {
    const eager = await startTestServer({ ROOM_IDLE_TIMEOUT_MIN: "1" }, { clock });
    try {
      const { room, players } = await startedGame();
      const from = now + 60_000;
      now = from;
      for (const p of players) await drop(p);
      await ctx.prisma.room.update({ where: { id: room.id }, data: { lastActivityAt: new Date(0) } });
      await sweepAt(from, 120, eager);
      expect((await roomRow(room.id)).status).toBe("IN_GAME");
    } finally {
      await eager.stop();
    }
  });
});

describe("restarts", () => {
  test("repeated restarts never extend an absent member's deadline", async () => {
    const { room, players } = await table(2);
    const [owner, guest] = players as [Player, Player];
    const from = now;
    await drop(guest);
    for (const seconds of [200, 295]) {
      now = from + seconds * 1000;
      const restarted = await startTestServer({}, { clock });
      try {
        expect((await memberOf(guest.user, restarted))?.disconnectedAt?.getTime()).toBe(from);
        // The owner was connected when the server went down: their grace starts now.
        expect((await memberOf(owner.user, restarted))?.disconnectedAt).not.toBeNull();
        // Inside the 30 s window after boot nobody is removed, even past the old deadline.
        await sweepAt(now, 29, restarted);
        expect(await memberOf(guest.user, restarted)).not.toBeNull();
        if (seconds === 295) {
          await sweepAt(now, 1, restarted);
          expect(await memberOf(guest.user, restarted)).toBeNull();
          expect(await memberOf(owner.user, restarted)).not.toBeNull();
          expect((await roomRow(room.id, restarted)).status).toBe("WAITING");
        }
      } finally {
        await restarted.stop();
      }
    }
  });
});
