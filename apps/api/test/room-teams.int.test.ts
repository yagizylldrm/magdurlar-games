import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { RoomListItem, RoomSnapshot } from "@magdurlar/shared";
import { startGame } from "./helpers/game-flow.ts";
import {
  type ClientSocket,
  connectSocket,
  createUser,
  emitOk,
  http,
  resetState,
  startTestServer,
  type TestContext,
} from "./helpers/server.ts";

/**
 * Public team and seat metadata of a room snapshot (RoomSnapshot.teams / turnOrder). The snapshot must show the
 * teams the game will really use, never the game options themselves, and nothing hidden.
 */
let ctx: TestContext;
const sockets: ClientSocket[] = [];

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

async function seated(
  gameId: string,
  capacity: number,
  count: number,
  gameConfig: Record<string, unknown> = {},
): Promise<{ owner: ClientSocket; sockets: ClientSocket[]; room: RoomSnapshot }> {
  const users = await Promise.all(Array.from({ length: count }, (_, i) => createUser(ctx, `tm${i}_`)));
  const all = await Promise.all(users.map((u) => connectSocket(ctx, u.cookie)));
  sockets.push(...all);
  const [owner, ...guests] = all as [ClientSocket, ...ClientSocket[]];
  let room = await emitOk<RoomSnapshot>(owner, "room:create", {
    name: "Takım",
    gameId,
    visibility: "PRIVATE",
    capacity,
    gameConfig,
  });
  for (const g of guests) room = await emitOk<RoomSnapshot>(g, "room:join", { code: room.code });
  return { owner, sockets: all, room };
}

describe("room team metadata", () => {
  test("Eşli Batak shows opposite partners from the first seat, before the table is full", async () => {
    const one = await seated("esli-batak", 4, 1);
    expect(one.room.teams).toEqual([0, 1, 0, 1]);
    expect(one.room.turnOrder).toEqual([0]);
    const four = await seated("esli-batak", 4, 4);
    expect(four.room.teams).toEqual([0, 1, 0, 1]);
    expect(four.room.turnOrder).toEqual([0, 1, 2, 3]);
  });

  test("individual games have no teams", async () => {
    for (const [gameId, capacity] of [
      ["ihaleli-batak", 4],
      ["okey", 4],
      ["tavla", 2],
      ["satranc", 2],
      ["dama", 2],
    ] as const) {
      const { room } = await seated(gameId, capacity, 1);
      expect({ gameId, teams: room.teams }).toEqual({ gameId, teams: Array.from({ length: capacity }, () => null) });
    }
  });

  test("Pişti teams depend on the partners option and on four seats", async () => {
    expect((await seated("pisti", 4, 4, { partners: true })).room.teams).toEqual([0, 1, 0, 1]);
    expect((await seated("pisti", 4, 4)).room.teams).toEqual([0, 1, 0, 1]); // partners default to true
    expect((await seated("pisti", 4, 4, { partners: false })).room.teams).toEqual([null, null, null, null]);
    expect((await seated("pisti", 2, 2)).room.teams).toEqual([null, null]);
    // A four-seat table with two players would start as a two-player game: no teams.
    expect((await seated("pisti", 4, 2, { partners: true })).room.teams).toEqual([null, null, null, null]);
    // Three seated is not startable; the plan for the full table is shown.
    expect((await seated("pisti", 4, 3, { partners: true })).room.teams).toEqual([0, 1, 0, 1]);
  });

  test("101 Okey teams follow the pairs option", async () => {
    expect((await seated("okey-101", 4, 4, { pairs: true })).room.teams).toEqual([0, 1, 0, 1]);
    expect((await seated("okey-101", 4, 4, { pairs: false })).room.teams).toEqual([null, null, null, null]);
    expect((await seated("okey-101", 4, 4)).room.teams).toEqual([null, null, null, null]);
  });

  test("a gap in the seats keeps the seat numbers and the order of turns", async () => {
    const t = await seated("esli-batak", 4, 4);
    const leaver = t.sockets[1];
    if (!leaver) throw new Error("missing socket");
    await emitOk(leaver, "room:leave", {});
    const after = await emitOk<RoomSnapshot | null>(t.owner, "room:sync", {});
    expect(after?.members.map((m) => m.seat)).toEqual([0, 2, 3]);
    expect(after?.turnOrder).toEqual([0, 2, 3]);
    expect(after?.teams).toEqual([0, 1, 0, 1]);
  });

  test("changing the capacity updates the plan", async () => {
    const { owner } = await seated("pisti", 4, 1, { partners: true });
    const smaller = await emitOk<RoomSnapshot>(owner, "room:updateSettings", {
      roomId: (await emitOk<RoomSnapshot>(owner, "room:sync", {})).id,
      capacity: 2,
    });
    expect(smaller.teams).toEqual([null, null]);
  });

  test("the snapshot exposes exactly the documented keys: no game options, hands, seeds or state", async () => {
    const { room } = await seated("pisti", 4, 4, { partners: true, targetScore: 151 });
    expect(Object.keys(room).sort()).toEqual(
      [
        "capacity",
        "code",
        "gameId",
        "gameSessionId",
        "id",
        "members",
        "name",
        "ownerId",
        "serverNow",
        "status",
        "teams",
        "turnOrder",
        "version",
        "visibility",
      ].sort(),
    );
    expect(JSON.stringify(room)).not.toMatch(/targetScore|partners|seed|hand|deck/i);
    for (const m of room.members)
      expect(Object.keys(m).sort()).toEqual([
        "displayName",
        "online",
        "ready",
        "reconnectDeadline",
        "seat",
        "userId",
        "username",
      ]);
  });

  test("public room list items carry no team metadata", async () => {
    const users = await Promise.all([createUser(ctx, "pub_"), createUser(ctx, "viewer_")]);
    const owner = await connectSocket(ctx, users[0]?.cookie ?? "");
    sockets.push(owner);
    await emitOk(owner, "room:create", { name: "Açık", gameId: "esli-batak", visibility: "PUBLIC", capacity: 4 });
    const listed = await http<{ rooms: RoomListItem[] }>(ctx, "GET", "/api/rooms", { cookie: users[1]?.cookie });
    expect(listed.body.rooms).toHaveLength(1);
    expect(Object.keys(listed.body.rooms[0] ?? {}).sort()).toEqual(
      ["capacity", "code", "gameId", "id", "memberCount", "name", "ownerName", "status"].sort(),
    );
  });
});

describe("room view matches the game that starts", () => {
  type TeamsView = { teams: (number | null)[] };
  type PistiView = { sideOfSeat: number[]; partners: boolean };

  async function roomOf(owner: ClientSocket): Promise<RoomSnapshot> {
    const room = await emitOk<RoomSnapshot | null>(owner, "room:sync", {});
    if (!room) throw new Error("no room");
    return room;
  }

  test("Eşli Batak: room teams equal the game's teams for every player", async () => {
    const table = await startGame<TeamsView>(ctx, "esli-batak", 4);
    const owner = table.seats[0]?.socket;
    if (!owner) throw new Error("no owner");
    const room = await roomOf(owner);
    for (const p of table.seats) {
      const member = room.members.find((m) => m.userId === p.user.id);
      expect(member).toBeDefined();
      expect(room.teams[member?.seat ?? -1]).toBe(p.latest?.view.teams[p.seat] ?? -1);
    }
    // Turn order: the game numbers its seats in this order.
    expect(
      room.turnOrder.map(
        (seat) => table.seats.find((p) => p.user.id === room.members.find((m) => m.seat === seat)?.userId)?.seat,
      ),
    ).toEqual([0, 1, 2, 3]);
    table.close();
  });

  test("101 Okey with pairs and Pişti with partners agree with the game", async () => {
    const okey = await startGame<TeamsView>(ctx, "okey-101", 4, { gameConfig: { pairs: true } });
    const okeyOwner = okey.seats[0]?.socket;
    if (!okeyOwner) throw new Error("no owner");
    const okeyRoom = await roomOf(okeyOwner);
    for (const p of okey.seats) {
      const member = okeyRoom.members.find((m) => m.userId === p.user.id);
      expect(okeyRoom.teams[member?.seat ?? -1]).toBe(p.latest?.view.teams[p.seat] ?? -1);
    }
    okey.close();
    await resetState(ctx);

    const pisti = await startGame<PistiView>(ctx, "pisti", 4, { gameConfig: { partners: true } });
    const pistiOwner = pisti.seats[0]?.socket;
    if (!pistiOwner) throw new Error("no owner");
    const pistiRoom = await roomOf(pistiOwner);
    for (const p of pisti.seats) {
      const member = pistiRoom.members.find((m) => m.userId === p.user.id);
      expect(pistiRoom.teams[member?.seat ?? -1]).toBe(p.latest?.view.sideOfSeat[p.seat] ?? -1);
    }
    pisti.close();
  });
});
