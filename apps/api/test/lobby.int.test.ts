import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { RoomListItem, RoomSnapshot } from "@magdurlar/shared";
import { productionGames } from "../src/games/production-games.ts";
import {
  type ClientSocket,
  connectSocket,
  createUser,
  emit,
  emitOk,
  errorCode,
  http,
  resetState,
  startTestServer,
  type TestContext,
  type TestUser,
  waitForDisconnect,
  waitForEvent,
} from "./helpers/server.ts";

/** Whether a catalog game is registered in this build (tracks register their games over time). */
const available = (id: string) => productionGames.some((d) => d.id === id);

let ctx: TestContext;
const sockets: ClientSocket[] = [];

async function connect(user: TestUser, target: TestContext = ctx): Promise<ClientSocket> {
  const socket = await connectSocket(target, user.cookie);
  sockets.push(socket);
  return socket;
}

async function player(prefix = "p"): Promise<{ user: TestUser; socket: ClientSocket }> {
  const user = await createUser(ctx, prefix);
  return { user, socket: await connect(user) };
}

const okeyRoom = (overrides: Record<string, unknown> = {}) => ({
  name: "Akşam Okeyi",
  gameId: "okey",
  visibility: "PUBLIC",
  capacity: 4,
  ...overrides,
});

function waitForRoomState(socket: ClientSocket, predicate: (s: RoomSnapshot) => boolean, timeoutMs = 3_000) {
  return new Promise<RoomSnapshot>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("room:state", handler);
      reject(new Error("timed out waiting for matching room:state"));
    }, timeoutMs);
    const handler = (snapshot: RoomSnapshot) => {
      if (predicate(snapshot)) {
        clearTimeout(timer);
        socket.off("room:state", handler);
        resolve(snapshot);
      }
    };
    socket.on("room:state", handler);
  });
}

beforeAll(async () => {
  ctx = await startTestServer({ ROOM_RECONNECT_GRACE_SEC: "1" });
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

describe("room creation and listing", () => {
  test("creates a room with the owner seated and lists only public rooms", async () => {
    const a = await player("own");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(room.ownerId).toBe(a.user.id);
    expect(room.members).toEqual([expect.objectContaining({ userId: a.user.id, seat: 0, ready: false, online: true })]);

    const b = await player("priv");
    const hidden = await emitOk<RoomSnapshot>(
      b.socket,
      "room:create",
      okeyRoom({ visibility: "PRIVATE", name: "Gizli" }),
    );
    // A private room stays reachable by its code, which registration changes do not touch.
    const guest = await player("code");
    const joined = await emitOk<RoomSnapshot>(guest.socket, "room:join", { code: hidden.code });
    expect(joined.id).toBe(hidden.id);

    const listed = await http<{ rooms: RoomListItem[] }>(ctx, "GET", "/api/rooms", { cookie: a.user.cookie });
    expect(listed.body.rooms.map((r) => r.id)).toEqual([room.id]);
    expect(await emitOk<RoomListItem[]>(b.socket, "lobby:subscribe", {})).toHaveLength(1);
    expect((await http(ctx, "GET", "/api/rooms")).status).toBe(401);
  });

  test.each([
    [{ ...okeyRoom(), capacity: 2 }, "VALIDATION_ERROR"],
    [{ ...okeyRoom(), gameId: "pisti", capacity: 3 }, "VALIDATION_ERROR"],
    [{ ...okeyRoom(), gameId: "tavla", capacity: 4 }, "VALIDATION_ERROR"],
    [{ ...okeyRoom(), gameId: "unknown-game" }, "NOT_FOUND"],
    [{ ...okeyRoom(), ownerId: "someone-else" }, "VALIDATION_ERROR"],
    [{ ...okeyRoom(), name: "" }, "VALIDATION_ERROR"],
    [null, "VALIDATION_ERROR"],
  ])("rejects invalid create payload %#", async (payload, code) => {
    const a = await player("bad");
    expect(errorCode(await emit(a.socket, "room:create", payload))).toBe(code);
    expect(await ctx.prisma.room.count()).toBe(0);
  });

  test("lists the catalog with accurate availability", async () => {
    const res = await http<{ games: { id: string; available: boolean; testOnly: boolean }[] }>(
      ctx,
      "GET",
      "/api/games",
    );
    const catalog = res.body.games.filter((g) => !g.testOnly);
    expect(catalog).toHaveLength(8);
    // Availability is exactly "registered in the production registry", whatever the registry holds today.
    for (const g of catalog)
      expect({ id: g.id, available: g.available }).toEqual({ id: g.id, available: available(g.id) });
    expect(res.body.games.find((g) => g.id === "fixture")).toMatchObject({ available: true, testOnly: true });
  });
});

describe("joining", () => {
  test("joins by code (case-insensitive) and broadcasts to existing members", async () => {
    const a = await player("host");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    const b = await player("guest");
    const broadcast = waitForRoomState(a.socket, (s) => s.members.length === 2);
    const joined = await emitOk<RoomSnapshot>(b.socket, "room:join", { code: room.code.toLowerCase() });
    expect(joined.members.map((m) => m.seat)).toEqual([0, 1]);
    expect((await broadcast).members[1]?.userId).toBe(b.user.id);
  });

  test("rejects unknown and malformed codes", async () => {
    const a = await player("j");
    expect(errorCode(await emit(a.socket, "room:join", { code: "ZZZZZZ" }))).toBe("NOT_FOUND");
    expect(errorCode(await emit(a.socket, "room:join", { code: "ABC" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await emit(a.socket, "room:join", { code: "ABCDEF", seat: 3 }))).toBe("VALIDATION_ERROR");
  });

  test("one seat per user: joining another room fails, re-joining your own is idempotent", async () => {
    const a = await player("one");
    const b = await player("two");
    const roomA = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    const roomB = await emitOk<RoomSnapshot>(b.socket, "room:create", okeyRoom());
    expect(errorCode(await emit(a.socket, "room:join", { code: roomB.code }))).toBe("ALREADY_IN_ROOM");
    expect(errorCode(await emit(a.socket, "room:create", okeyRoom()))).toBe("ALREADY_IN_ROOM");
    const again = await emitOk<RoomSnapshot>(a.socket, "room:join", { code: roomA.code });
    expect(again.members).toHaveLength(1);
  });

  test("concurrent joins never exceed capacity or duplicate seats", async () => {
    const host = await player("cap");
    const room = await emitOk<RoomSnapshot>(host.socket, "room:create", okeyRoom({ capacity: 4 }));
    const guests = await Promise.all(Array.from({ length: 12 }, () => player("rush")));
    const results = await Promise.all(guests.map((g) => emit(g.socket, "room:join", { code: room.code })));
    const ok = results.filter((r) => r.ok);
    const codes = results.filter((r) => !r.ok).map(errorCode);
    expect(ok).toHaveLength(3);
    expect(codes.every((c) => c === "ROOM_FULL")).toBe(true);
    const members = await ctx.prisma.roomMember.findMany({ where: { roomId: room.id } });
    expect(members).toHaveLength(4);
    expect(new Set(members.map((m) => m.seat))).toEqual(new Set([0, 1, 2, 3]));
  });

  test("the same user racing into two rooms gets exactly one seat", async () => {
    const h1 = await player("r1");
    const h2 = await player("r2");
    const room1 = await emitOk<RoomSnapshot>(h1.socket, "room:create", okeyRoom());
    const room2 = await emitOk<RoomSnapshot>(h2.socket, "room:create", okeyRoom());
    const racer = await createUser(ctx, "racer");
    const s1 = await connect(racer);
    const s2 = await connect(racer);
    const results = await Promise.all([
      emit(s1, "room:join", { code: room1.code }),
      emit(s2, "room:join", { code: room2.code }),
      emit(s1, "room:join", { code: room1.code }),
      emit(s2, "room:create", okeyRoom()),
    ]);
    expect(results.some((r) => r.ok)).toBe(true);
    expect(await ctx.prisma.roomMember.count({ where: { userId: racer.id } })).toBe(1);
    for (const r of results.filter((x) => !x.ok)) expect(errorCode(r)).toBe("ALREADY_IN_ROOM");
  });
});

describe("leaving, ownership and lifecycle", () => {
  test("ownership passes to the earliest joiner and the last leave closes the room", async () => {
    const a = await player("o1");
    const b = await player("o2");
    const c = await player("o3");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    await emitOk(b.socket, "room:join", { code: room.code });
    await emitOk(c.socket, "room:join", { code: room.code });

    const closedForA = waitForEvent(a.socket, "room:closed");
    const transfer = waitForRoomState(b.socket, (s) => s.ownerId === b.user.id);
    expect(await emitOk(a.socket, "room:leave", {})).toBeNull();
    expect((await closedForA).reason).toBe("left");
    expect((await transfer).members.map((m) => m.userId)).toEqual([b.user.id, c.user.id]);

    await emitOk(b.socket, "room:leave", {});
    await emitOk(c.socket, "room:leave", {});
    const closed = await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } });
    expect(closed.status).toBe("CLOSED");
    expect(closed.code).toBeNull();
    expect(errorCode(await emit(a.socket, "room:join", { code: room.code }))).toBe("NOT_FOUND");
    expect(errorCode(await emit(a.socket, "room:leave", {}))).toBe("NOT_IN_ROOM");
  });
});

describe("authorization", () => {
  test("readiness, settings and start enforce membership and ownership", async () => {
    const owner = await player("auth_o");
    const guest = await player("auth_g");
    const outsider = await player("auth_x");
    const room = await emitOk<RoomSnapshot>(owner.socket, "room:create", okeyRoom());
    await emitOk(guest.socket, "room:join", { code: room.code });

    expect(errorCode(await emit(outsider.socket, "room:setReady", { ready: true }))).toBe("NOT_IN_ROOM");
    expect(errorCode(await emit(outsider.socket, "room:start", {}))).toBe("NOT_IN_ROOM");
    expect(errorCode(await emit(guest.socket, "room:updateSettings", { visibility: "PRIVATE" }))).toBe("NOT_OWNER");
    expect(errorCode(await emit(guest.socket, "room:start", {}))).toBe("NOT_OWNER");
    expect(errorCode(await emit(guest.socket, "room:setReady", { ready: true, userId: owner.user.id }))).toBe(
      "VALIDATION_ERROR",
    );

    const readyBroadcast = waitForRoomState(owner.socket, (s) => s.members.some((m) => m.ready));
    await emitOk(guest.socket, "room:setReady", { ready: true });
    expect((await readyBroadcast).members.find((m) => m.userId === guest.user.id)?.ready).toBe(true);

    // Two of four seats: an available Okey refuses for lack of players, an unregistered one as unavailable.
    expect(errorCode(await emit(owner.socket, "room:start", {}))).toBe(
      available("okey") ? "NOT_ENOUGH_PLAYERS" : "GAME_NOT_AVAILABLE",
    );
    const settings = await emitOk<RoomSnapshot>(owner.socket, "room:updateSettings", {
      visibility: "PRIVATE",
      name: "Yeni Ad",
    });
    expect(settings.visibility).toBe("PRIVATE");
    expect(
      (await http<{ rooms: unknown[] }>(ctx, "GET", "/api/rooms", { cookie: owner.user.cookie })).body.rooms,
    ).toEqual([]);
  });

  test("capacity cannot drop below an occupied seat", async () => {
    const owner = await player("capo");
    const room = await emitOk<RoomSnapshot>(owner.socket, "room:create", {
      ...okeyRoom(),
      gameId: "pisti",
      capacity: 4,
    });
    const others = await Promise.all([player("c1"), player("c2")]);
    for (const o of others) await emitOk(o.socket, "room:join", { code: room.code });
    expect(errorCode(await emit(owner.socket, "room:updateSettings", { capacity: 2 }))).toBe("INVALID_STATE");
    // Pişti cannot be played with three seats, so 3 is not an allowed capacity either.
    expect(errorCode(await emit(owner.socket, "room:updateSettings", { capacity: 3 }))).toBe("VALIDATION_ERROR");
  });
});

describe("presence and reconnection", () => {
  test("disconnect and reconnect keep the seat and broadcast presence", async () => {
    const a = await player("pa");
    const bUser = await createUser(ctx, "pb");
    const b1 = await connect(bUser);
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    await emitOk(b1, "room:join", { code: room.code });

    const offline = waitForRoomState(a.socket, (s) => s.members.find((m) => m.userId === bUser.id)?.online === false);
    b1.close();
    await offline;

    const online = waitForRoomState(a.socket, (s) => s.members.find((m) => m.userId === bUser.id)?.online === true);
    const b2 = await connect(bUser);
    await online;
    const synced = await emitOk<RoomSnapshot>(b2, "room:sync", {});
    expect(synced.members.find((m) => m.userId === bUser.id)?.seat).toBe(1);
    // Broadcasts reach the reconnected socket.
    const seen = waitForRoomState(b2, (s) => s.members.find((m) => m.userId === a.user.id)?.ready === true);
    await emitOk(a.socket, "room:setReady", { ready: true });
    await seen;
  });

  test("a held seat cannot be taken over by another user", async () => {
    const a = await player("ta");
    const bUser = await createUser(ctx, "tb");
    const b = await connect(bUser);
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", { ...okeyRoom(), gameId: "tavla", capacity: 2 });
    await emitOk(b, "room:join", { code: room.code });
    b.close();
    await waitForRoomState(a.socket, (s) => s.members.some((m) => !m.online));
    const thief = await player("thief");
    expect(errorCode(await emit(thief.socket, "room:join", { code: room.code }))).toBe("ROOM_FULL");
    expect(errorCode(await emit(thief.socket, "room:setReady", { ready: true }))).toBe("NOT_IN_ROOM");
    const member = await ctx.prisma.roomMember.findUniqueOrThrow({ where: { userId: bUser.id } });
    expect(member.seat).toBe(1);
  });

  test("members whose reconnect grace expires are removed", async () => {
    const a = await player("ga");
    const bUser = await createUser(ctx, "gb");
    const b = await connect(bUser);
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    await emitOk(b, "room:join", { code: room.code });
    b.close();
    await waitForRoomState(a.socket, (s) => s.members.some((m) => !m.online));
    const removed = waitForRoomState(a.socket, (s) => s.members.length === 1);
    // This server's grace is one second; age the disconnect instead of waiting for it.
    await ctx.prisma.roomMember.update({ where: { userId: bUser.id }, data: { disconnectedAt: new Date(0) } });
    await Bun.sleep(1_100);
    await ctx.server.lobby.sweep();
    expect((await removed).members[0]?.userId).toBe(a.user.id);
    expect(await ctx.prisma.roomMember.findUnique({ where: { userId: bUser.id } })).toBeNull();
  });

  test("idle rooms close only when nobody is connected", async () => {
    const a = await player("ia");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    await ctx.prisma.room.update({ where: { id: room.id }, data: { lastActivityAt: new Date(0) } });
    await ctx.server.lobby.sweep();
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("WAITING");

    a.socket.close();
    await Bun.sleep(150);
    await ctx.prisma.room.update({ where: { id: room.id }, data: { lastActivityAt: new Date(0) } });
    await ctx.prisma.roomMember.updateMany({ data: { disconnectedAt: new Date() } });
    await ctx.server.lobby.sweep();
    // Idle, but the absent member still has grace left.
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("WAITING");

    await ctx.prisma.roomMember.updateMany({ data: { disconnectedAt: new Date(0) } });
    await ctx.server.lobby.sweep();
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("CLOSED");
  });

  test("a former member's other tab stops receiving room updates after leaving", async () => {
    const host = await player("tabs_h");
    const room = await emitOk<RoomSnapshot>(host.socket, "room:create", okeyRoom());
    const user = await createUser(ctx, "tabs");
    const tabA = await connect(user);
    const tabB = await connect(user);
    for (let i = 0; i < 4; i++) {
      await emitOk(tabB, "room:join", { code: room.code });
      await Promise.all([emit(tabA, "room:sync", {}), emit(tabB, "room:leave", {}), emit(tabA, "room:sync", {})]);
    }
    let leaked = 0;
    tabA.on("room:state", () => leaked++);
    tabB.on("room:state", () => leaked++);
    await emitOk(host.socket, "room:setReady", { ready: true });
    await Bun.sleep(150);
    expect(leaked).toBe(0);
  });

  test("a socket that disconnects mid-join leaves an offline (expirable) seat", async () => {
    const host = await player("mid_h");
    const room = await emitOk<RoomSnapshot>(host.socket, "room:create", okeyRoom());
    const user = await createUser(ctx, "mid");
    const socket = await connect(user);
    // Hold the room row lock so the join blocks inside its transaction, then disconnect.
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = ctx.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM room WHERE id = ${room.id}::uuid FOR UPDATE`;
        locked();
        await released;
      },
      { timeout: 10_000 },
    );
    await isLocked;
    const joinAck = emit(socket, "room:join", { code: room.code }).catch(() => null);
    await Bun.sleep(150);
    socket.close();
    await Bun.sleep(100);
    release();
    await holder;
    await joinAck;
    await Bun.sleep(300);
    const member = await ctx.prisma.roomMember.findUniqueOrThrow({ where: { userId: user.id } });
    expect(member.disconnectedAt).not.toBeNull();
  });

  test("idle cleanup right after a restart respects the fresh grace period", async () => {
    const a = await player("ig");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    a.socket.close();
    await Bun.sleep(100);
    await ctx.prisma.room.update({ where: { id: room.id }, data: { lastActivityAt: new Date(0) } });
    const restarted = await startTestServer();
    try {
      await restarted.server.lobby.sweep();
      expect((await restarted.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("WAITING");
    } finally {
      await restarted.stop();
    }
  });

  test("a server restart keeps absent members' timestamps and members reconnect to their seats", async () => {
    const a = await player("ra");
    const room = await emitOk<RoomSnapshot>(a.socket, "room:create", okeyRoom());
    const b = await player("rb");
    await emitOk(b.socket, "room:join", { code: room.code });
    // b was already offline long before the restart: the restart must not extend that absence.
    b.socket.close();
    await Bun.sleep(100);
    await ctx.prisma.roomMember.update({ where: { userId: b.user.id }, data: { disconnectedAt: new Date(0) } });
    const restarted = await startTestServer();
    try {
      const member = await restarted.prisma.roomMember.findUniqueOrThrow({ where: { userId: a.user.id } });
      expect(member.disconnectedAt).not.toBeNull();
      const stale = await restarted.prisma.roomMember.findUniqueOrThrow({ where: { userId: b.user.id } });
      expect(stale.disconnectedAt?.getTime()).toBe(0);
      const socket = await connect(a.user, restarted);
      const synced = await emitOk<RoomSnapshot>(socket, "room:sync", {});
      expect(synced.id).toBe(room.id);
      await Bun.sleep(100);
      const after = await restarted.prisma.roomMember.findUniqueOrThrow({ where: { userId: a.user.id } });
      expect(after.disconnectedAt).toBeNull();
    } finally {
      await restarted.stop();
    }
  });

  test("display name changes are broadcast to the room", async () => {
    const a = await player("dn");
    await emitOk(a.socket, "room:create", okeyRoom());
    const renamed = waitForRoomState(a.socket, (s) => s.members[0]?.displayName === "Yeni İsim");
    await http(ctx, "PATCH", "/api/me", { cookie: a.user.cookie, body: { displayName: "Yeni İsim" } });
    await renamed;
  });
});

describe("protocol robustness", () => {
  test("events without an ack are ignored and do not break the connection", async () => {
    const a = await player("noack");
    (a.socket as unknown as { emit(event: string, payload: unknown): void }).emit("room:create", okeyRoom());
    await Bun.sleep(100);
    expect(await ctx.prisma.room.count()).toBe(0);
    expect((await emit(a.socket, "room:sync", {})).ok).toBe(true);
  });

  test("socket events are rate limited per user", async () => {
    const limited = await startTestServer({}, { socketRateLimit: { capacity: 3, refillPerSecond: 0.01 } });
    try {
      const user = await createUser(limited, "rl");
      const socket = await connect(user, limited);
      const results = [];
      for (let i = 0; i < 4; i++) results.push(await emit(socket, "room:sync", {}));
      expect(results.slice(0, 3).every((r) => r.ok)).toBe(true);
      expect(errorCode(results[3] as never)).toBe("RATE_LIMITED");
    } finally {
      await limited.stop();
    }
  });

  test("signing out removes the user's sockets from the room channel", async () => {
    const a = await player("so");
    await emitOk(a.socket, "room:create", okeyRoom());
    const gone = waitForDisconnect(a.socket);
    await http(ctx, "POST", "/api/logout", { cookie: a.user.cookie });
    await gone;
    // The presence write runs asynchronously after the disconnect; poll with a deadline instead of a fixed sleep.
    const deadline = Date.now() + 5_000;
    let member = await ctx.prisma.roomMember.findUniqueOrThrow({ where: { userId: a.user.id } });
    while (member.disconnectedAt === null && Date.now() < deadline) {
      await Bun.sleep(25);
      member = await ctx.prisma.roomMember.findUniqueOrThrow({ where: { userId: a.user.id } });
    }
    expect(member.disconnectedAt).not.toBeNull();
  });
});

describe("review checkpoint 4 regressions", () => {
  test("room commands addressed to a previous room are refused under the lock", async () => {
    const [a, b] = await Promise.all([createUser(ctx, "exp_a"), createUser(ctx, "exp_b")]);
    const sa = await connectSocket(ctx, a.cookie);
    const sb = await connectSocket(ctx, b.cookie);
    try {
      const first = await emitOk<RoomSnapshot>(sa, "room:create", {
        name: "Birinci",
        gameId: "tavla",
        visibility: "PUBLIC",
        capacity: 2,
      });
      await emitOk(sa, "room:leave", { roomId: first.id });
      const second = await emitOk<RoomSnapshot>(sa, "room:create", {
        name: "İkinci",
        gameId: "tavla",
        visibility: "PRIVATE",
        capacity: 2,
      });
      await emitOk(sb, "room:join", { code: second.code });
      // A delayed command for the first room must not touch the second one.
      expect(errorCode(await emit(sa, "room:leave", { roomId: first.id }))).toBe("NOT_IN_ROOM");
      expect(errorCode(await emit(sa, "room:setReady", { ready: true, roomId: first.id }))).toBe("NOT_IN_ROOM");
      expect(errorCode(await emit(sa, "room:updateSettings", { visibility: "PUBLIC", roomId: first.id }))).toBe(
        "NOT_IN_ROOM",
      );
      expect(errorCode(await emit(sa, "room:start", { roomId: first.id }))).toBe("NOT_IN_ROOM");
      const row = await ctx.prisma.room.findUniqueOrThrow({ where: { id: second.id }, include: { members: true } });
      expect(row.visibility).toBe("PRIVATE");
      expect(row.members.map((m) => m.userId).sort()).toEqual([a.id, b.id].sort());
      expect(row.members.every((m) => !m.ready)).toBe(true);
      // The matching room id works.
      expect(errorCode(await emit(sa, "room:setReady", { ready: true, roomId: second.id }))).toBeNull();
      expect(errorCode(await emit(sa, "room:leave", { roomId: "not-a-uuid" }))).toBe("VALIDATION_ERROR");
    } finally {
      sa.close();
      sb.close();
    }
  });
});

describe("unavailable catalog games", () => {
  test("a catalog game missing from the registry is listed as unavailable and cannot start", async () => {
    const bare = await startTestServer({}, { games: [] });
    try {
      const res = await http<{ games: { id: string; available: boolean; testOnly: boolean }[] }>(
        bare,
        "GET",
        "/api/games",
      );
      expect(res.body.games.filter((g) => !g.testOnly).every((g) => !g.available)).toBe(true);
      const users = await Promise.all([createUser(bare, "na_o"), createUser(bare, "na_g")]);
      const [owner, guest] = await Promise.all(users.map((u) => connect(u, bare)));
      if (!owner || !guest) throw new Error("sockets missing");
      const room = await emitOk<RoomSnapshot>(owner, "room:create", { ...okeyRoom(), gameId: "tavla", capacity: 2 });
      await emitOk(guest, "room:join", { code: room.code });
      for (const s of [owner, guest]) await emitOk(s, "room:setReady", { ready: true });
      expect(errorCode(await emit(owner, "room:start", {}))).toBe("GAME_NOT_AVAILABLE");
      // A game without a registered definition accepts no options.
      expect(errorCode(await emit(owner, "room:leave", {}))).toBeNull();
      expect(errorCode(await emit(owner, "room:create", { ...okeyRoom(), gameConfig: { anything: true } }))).toBe(
        "VALIDATION_ERROR",
      );
    } finally {
      await bare.stop();
    }
  });
});
