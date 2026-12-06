import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import { type SatrancPlayerView, seatOfColor } from "@magdurlar/shared/games/satranc";
import { assertPrivateDelivery, type GameTable, startGame, until } from "../helpers/game-flow.ts";
import {
  connectSocket,
  emit,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

type View = SatrancPlayerView;
let ctx: TestContext;
const tables: GameTable<View>[] = [];

beforeAll(async () => {
  ctx = await startTestServer({}, { rng: new SeededRng(31), socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});
afterEach(() => {
  for (const t of tables.splice(0)) t.close();
});

async function start(): Promise<GameTable<View>> {
  const table = await startGame<View>(ctx, "satranc", 2);
  tables.push(table);
  return table;
}

function view(table: GameTable<View>): View {
  const v = table.seats[0]?.latest?.view;
  if (!v) throw new Error("no projection");
  return v;
}

const toMove = (table: GameTable<View>) => seatOfColor(view(table).white, view(table).turn);

function moveBody(uci: string): Record<string, string> {
  return { type: "move", from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) };
}

async function play(table: GameTable<View>, ...uci: string[]): Promise<void> {
  for (const m of uci) await table.actOk(toMove(table), moveBody(m));
}

/** Both seats' pushes of the same version carry the same view apart from the seat (perfect information). */
function assertSameBoardPerVersion(table: GameTable<View>): void {
  const [a, b] = table.seats;
  for (const pa of a?.pushes ?? []) {
    const pb = b?.pushes.find((p) => p.version === pa.version);
    if (!pb) continue;
    const { seat: sa, ...va } = pa.view;
    const { seat: sb, ...vb } = pb.view;
    expect(sa).toBe(pa.seat as number);
    expect(sb).toBe(pb.seat as number);
    expect(va).toEqual(vb);
  }
}

describe("satranc over the API", () => {
  test("private delivery, rejections, a scripted game and checkmate", async () => {
    const table = await start();
    for (const s of table.seats) expect(s.latest?.view.seat).toBe(s.seat);
    const white = view(table).white;
    const black = 1 - white;
    expect(view(table).turn).toBe("w");
    expect(view(table).legalMoves).toHaveLength(20);

    const before = table.version();
    expect(errorCode(await table.act(black, moveBody("e7e5")))).toBe("NOT_YOUR_TURN");
    const illegal = await table.act(white, moveBody("e2e5"));
    expect(errorCode(illegal)).toBe("ILLEGAL_ACTION");
    if (!illegal.ok) expect(illegal.error.message).toBe("Bu hamle kurallara uygun değil.");
    expect(errorCode(await table.act(white, moveBody("e2e4q")))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, { type: "move", from: "z9", to: "e4" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(white, { ...moveBody("e2e4"), seat: black }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(white, { type: "respondDraw", accept: true }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, moveBody("e2e4"), { gameSessionId: crypto.randomUUID() }))).toBe(
      "STALE_VERSION",
    );
    expect(errorCode(await table.act(white, moveBody("e2e4"), { expectedVersion: before + 3 }))).toBe("STALE_VERSION");
    expect(table.version()).toBe(before);

    // Fool's mate: 1.f3 e5 2.g4 Qh4#.
    await play(table, "f2f3", "e7e5", "g2g4");
    expect(table.version()).toBe(before + 3);
    expect(view(table).history.map((h) => h.san)).toEqual(["f3", "e5", "g4"]);
    await play(table, "d8h4");
    await until(() => table.seats.every((s) => s.latest?.status === "COMPLETED"));

    for (const s of table.seats) {
      const msg = s.latest as GameStateMessage<View>;
      expect(msg.view.result).toEqual({ winner: black, reason: "checkmate" });
      expect(msg.view.legalMoves).toEqual([]);
      expect(msg.outcome?.winnerSeats).toEqual([black]);
      expect(msg.outcome?.scores).toEqual({ [black]: 1, [white]: 0 });
    }
    expect(errorCode(await table.act(white, { type: "resign" }))).not.toBeNull();
    assertPrivateDelivery(table);
    assertSameBoardPerVersion(table);

    const synced = await table.sync(black);
    expect(synced?.seat).toBe(black);
    expect(synced?.version).toBe(table.version());
    const room = await emitOk<RoomSnapshot | null>(table.seats[0]?.socket as never, "room:sync", {});
    expect(room?.status).toBe("WAITING");
  });

  test("off-turn draw offer, decline, re-offer and agreement", async () => {
    const table = await start();
    const white = view(table).white;
    const black = 1 - white;
    await table.actOk(black, { type: "offerDraw" });
    expect(view(table).drawOffer).toBe(black);
    expect(errorCode(await table.act(black, { type: "respondDraw", accept: true }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, { type: "offerDraw" }))).toBe("ILLEGAL_ACTION");
    // White answers by moving: the offer is cleared.
    await play(table, "e2e4");
    expect(view(table).drawOffer).toBeNull();
    await table.actOk(white, { type: "offerDraw" });
    await table.actOk(black, { type: "respondDraw", accept: false });
    expect(view(table).drawOffer).toBeNull();
    await table.actOk(white, { type: "offerDraw" });
    await table.actOk(black, { type: "respondDraw", accept: true });
    await until(() => table.seats.every((s) => s.latest?.status === "COMPLETED"));
    const outcome = table.seats[0]?.latest?.outcome;
    expect(outcome?.winnerSeats).toEqual([]);
    expect(outcome?.scores).toEqual({ 0: 0.5, 1: 0.5 });
    expect(view(table).result).toEqual({ winner: null, reason: "agreement" });
    assertPrivateDelivery(table);
  });

  test("resignation off-turn ends the game for the opponent", async () => {
    const table = await start();
    const white = view(table).white;
    const black = 1 - white;
    await table.actOk(black, { type: "resign" });
    await until(() => table.seats.every((s) => s.latest?.status === "COMPLETED"));
    expect(table.seats[0]?.latest?.outcome?.winnerSeats).toEqual([white]);
    expect(view(table).result).toEqual({ winner: white, reason: "resign" });
    assertPrivateDelivery(table);
  });

  test("after a server restart, game:sync returns the same projection and play continues", async () => {
    const table = await start();
    await play(table, "e2e4", "e7e5", "g1f3");
    const before = table.seats.map((s) => s.latest as GameStateMessage<View>);

    const restarted = await startTestServer();
    const sockets: Awaited<ReturnType<typeof connectSocket>>[] = [];
    try {
      for (const s of table.seats) sockets[s.seat] = await connectSocket(restarted, s.user.cookie);
      for (const s of table.seats) {
        const snapshot = await emitOk<GameStateMessage<View>>(sockets[s.seat] as never, "game:sync", {});
        expect(snapshot.seat).toBe(s.seat);
        expect(snapshot.version).toBe(before[s.seat]?.version as number);
        expect(snapshot.view).toEqual(before[s.seat]?.view as View);
      }
      const last = before[0] as GameStateMessage<View>;
      const mover = seatOfColor(last.view.white, last.view.turn);
      const res = await emitOk<{ version: number }>(sockets[mover] as never, "game:action", {
        gameSessionId: last.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: last.version,
        action: moveBody("b8c6"),
      });
      expect(res.version).toBe(last.version + 1);
      const after = await emitOk<GameStateMessage<View>>(sockets[1 - mover] as never, "game:sync", {});
      expect(after.version).toBe(last.version + 1);
      expect(after.view.history.map((h) => h.san)).toEqual(["e4", "e5", "Nf3", "Nc6"]);
      expect(
        errorCode(
          await emit(sockets[mover] as never, "game:action", {
            gameSessionId: last.gameSessionId,
            actionId: crypto.randomUUID(),
            expectedVersion: after.version,
            action: moveBody("a7a6"),
          }),
        ),
      ).toBe("NOT_YOUR_TURN");
    } finally {
      for (const s of sockets) s?.close();
      await restarted.stop();
    }
  });
});
