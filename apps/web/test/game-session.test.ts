import { describe, expect, test } from "bun:test";
import type { GameStateMessage } from "@magdurlar/shared";
import { canAct, isEarlyPush, newerGame, tableMode } from "../src/lib/game-session.ts";

function msg(overrides: Partial<GameStateMessage> = {}): GameStateMessage {
  return {
    gameSessionId: "s1",
    gameId: "satranc",
    startedAt: "2026-12-06T10:00:00.000Z",
    version: 3,
    status: "ACTIVE",
    seat: 0,
    players: [
      { seat: 0, userId: "u0" },
      { seat: 1, userId: "u1" },
    ],
    view: {},
    outcome: null,
    ...overrides,
  };
}

const completed = msg({ status: "COMPLETED", version: 9, outcome: { winnerSeats: [0], scores: { 0: 1, 1: 0 } } });

describe("tableMode", () => {
  test("no projection yet: hidden", () => {
    expect(tableMode({ status: "WAITING", gameSessionId: null }, null)).toBe("hidden");
  });

  test("a running game is live", () => {
    expect(tableMode({ status: "IN_GAME", gameSessionId: "s1" }, msg())).toBe("live");
  });

  test("a completed game stays visible read-only for its players after the room returns to waiting", () => {
    expect(tableMode({ status: "WAITING", gameSessionId: null }, completed)).toBe("finished");
    expect(tableMode({ status: "WAITING", gameSessionId: null }, msg({ status: "ABORTED" }))).toBe("finished");
  });

  test("an ended game is not shown to members who did not play in it", () => {
    expect(tableMode({ status: "WAITING", gameSessionId: null }, { ...completed, seat: null })).toBe("hidden");
  });

  test("once a rematch starts, the previous game's table is no longer shown", () => {
    expect(tableMode({ status: "IN_GAME", gameSessionId: "s2" }, completed)).toBe("hidden");
    expect(tableMode({ status: "IN_GAME", gameSessionId: "s2" }, msg({ gameSessionId: "s2" }))).toBe("live");
  });
});

describe("newerGame", () => {
  test("within a session the higher version wins; a delayed older push is ignored", () => {
    const v5 = msg({ version: 5 });
    expect(newerGame(v5, msg({ version: 4 }), "s1")).toBe(v5);
    expect(newerGame(msg({ version: 4 }), v5, "s1")).toBe(v5);
  });

  test("a stale push from a finished game never replaces the rematch", () => {
    const rematch = msg({ gameSessionId: "s2", version: 0, startedAt: "2026-12-06T11:00:00.000Z" });
    expect(newerGame(rematch, completed, "s2")).toBe(rematch);
    // Even with a later clock on the old game, the room's active session decides.
    expect(newerGame(rematch, { ...completed, startedAt: "2026-12-06T12:00:00.000Z" }, "s2")).toBe(rematch);
  });

  test("the completed projection replaces the last live one of the same session", () => {
    expect(newerGame(msg({ version: 8 }), completed, null)).toBe(completed);
  });

  test("without an active session the later-started game wins", () => {
    const later = msg({ gameSessionId: "s2", status: "COMPLETED", startedAt: "2026-12-06T11:00:00.000Z" });
    expect(newerGame(completed, later, null)).toBe(later);
    expect(newerGame(later, completed, null)).toBe(later);
  });
});

describe("canAct", () => {
  test("only a running game accepts actions", () => {
    expect(canAct(msg())).toBe(true);
    expect(canAct(completed)).toBe(false);
    expect(canAct(msg({ status: "ABORTED" }))).toBe(false);
    expect(canAct(null)).toBe(false);
  });
});

describe("isEarlyPush", () => {
  test("a push is early while no table is shown and the room names no session", () => {
    expect(isEarlyPush(null, null)).toBe(true);
  });
  test("a push is live once the room names a session or a table is already shown", () => {
    expect(isEarlyPush(null, "s1")).toBe(false);
    expect(isEarlyPush(msg({ gameSessionId: "s1" }), null)).toBe(false);
  });
});

describe("a participant erased at the same version", () => {
  const before = msg({ status: "ABORTED" });
  const after = msg({
    status: "ABORTED",
    players: [
      { seat: 0, userId: "u0" },
      { seat: 1, userId: "deleted:3f1c" },
    ],
  });

  test("the refreshed list replaces the old one, and a late older reply does not bring the id back", () => {
    expect(newerGame(before, after, null)).toBe(after);
    expect(newerGame(after, before, null)).toBe(after);
  });
});
