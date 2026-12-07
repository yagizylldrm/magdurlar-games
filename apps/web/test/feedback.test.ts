import { describe, expect, test } from "bun:test";
import type { GameStateMessage } from "@magdurlar/shared";
import { type AudioContextLike, AudioService } from "../src/lib/audio.ts";
import { deriveGameEvents, isCleanTransition, soundFor } from "../src/lib/game-events.ts";
import { isSynced, markSynced } from "../src/lib/game-session.ts";
import { createPrefsStore, DEFAULT_PREFS, motionAllowed, PREFS_KEY, parsePrefs } from "../src/lib/prefs.ts";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
};

describe("prefs", () => {
  test("defaults, persistence and defensive parsing", () => {
    const storage = memory();
    const store = createPrefsStore(storage);
    expect(store.get()).toEqual(DEFAULT_PREFS);
    store.set({ soundEnabled: false, volume: 0.25, motion: "off" });
    expect(JSON.parse(storage.raw.get(PREFS_KEY) ?? "{}")).toMatchObject({
      soundEnabled: false,
      volume: 0.25,
      motion: "off",
    });
    // A new store (a reload) reads the same values back.
    expect(createPrefsStore(storage).get()).toMatchObject({ soundEnabled: false, volume: 0.25, motion: "off" });
    expect(parsePrefs("{not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ volume: 9, motion: "wild", soundEnabled: "yes" }))).toEqual({
      ...DEFAULT_PREFS,
      volume: 1,
    });
  });
  test("subscribers hear changes; a failing storage does not break the preference", () => {
    const store = createPrefsStore({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    let calls = 0;
    store.subscribe(() => calls++);
    store.set({ turnSound: false });
    expect(calls).toBe(1);
    expect(store.get().turnSound).toBe(false);
  });
  test("reduced motion: system setting, always-on and off", () => {
    expect(motionAllowed({ motion: "system" }, true)).toBe(false);
    expect(motionAllowed({ motion: "system" }, false)).toBe(true);
    expect(motionAllowed({ motion: "on" }, true)).toBe(true);
    expect(motionAllowed({ motion: "off" }, false)).toBe(false);
  });
});

function fakeContext(state = "running") {
  const log = { oscillators: 0, sources: 0, closed: false, resumed: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const ctx: AudioContextLike = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: () =>
      new Promise<void>((done) => {
        queueMicrotask(() => {
          log.resumed++;
          ctx.state = "running";
          done();
        });
      }),
    close: async () => {
      log.closed = true;
    },
    createGain: () => ({ gain: param(), connect() {} }),
    createOscillator: () => {
      log.oscillators++;
      return { type: "", frequency: param(), connect() {}, start() {}, stop() {} };
    },
    createBufferSource: () => {
      log.sources++;
      return { buffer: null, connect() {}, start() {}, stop() {} };
    },
    createBiquadFilter: () => ({ type: "", frequency: { value: 0 }, Q: { value: 0 }, connect() {} }),
    createBuffer: (_c, length) => ({ getChannelData: () => new Float32Array(length) }),
  };
  return { ctx, log };
}

describe("audio service", () => {
  const make = (prefs = DEFAULT_PREFS, state = "running") => {
    const { ctx, log } = fakeContext(state);
    let t = 1000;
    const svc = new AudioService({ createContext: () => ctx, getPrefs: () => prefs, now: () => t });
    return {
      svc,
      log,
      ctx,
      advance: (ms: number) => {
        t += ms;
      },
    };
  };
  test("silent until unlocked by a gesture", () => {
    const { svc } = make();
    expect(svc.play("play")).toBe(false);
    svc.unlock();
    expect(svc.play("play")).toBe(true);
  });
  test("suspended context is resumed on unlock, and nothing plays until it runs", async () => {
    const { svc, log } = make(DEFAULT_PREFS, "suspended");
    svc.unlock();
    expect(svc.play("play")).toBe(false);
    await Promise.resolve();
    expect(log.resumed).toBe(1);
    expect(svc.play("play")).toBe(true);
  });
  test("deduplicates rapid repeats and bursts", () => {
    const { svc, advance } = make();
    svc.unlock();
    expect(svc.play("turn")).toBe(true);
    advance(100);
    expect(svc.play("turn")).toBe(false); // same sound inside its gap
    expect(svc.play("play")).toBe(true);
    expect(svc.play("move")).toBe(false); // global floor: no stacking within 30 ms
    advance(2000);
    expect(svc.play("turn")).toBe(true);
  });
  test("respects the sound, volume and turn-sound preferences", () => {
    for (const prefs of [
      { ...DEFAULT_PREFS, soundEnabled: false },
      { ...DEFAULT_PREFS, volume: 0 },
    ]) {
      const { svc } = make(prefs);
      svc.unlock();
      expect(svc.play("play")).toBe(false);
    }
    const { svc } = make({ ...DEFAULT_PREFS, turnSound: false });
    svc.unlock();
    expect(svc.play("turn")).toBe(false);
    expect(svc.play("play")).toBe(true);
  });
  test("dispose closes the context and a later unlock makes a fresh one", () => {
    const { svc, log } = make();
    svc.unlock();
    svc.dispose();
    expect(log.closed).toBe(true);
    expect(svc.play("play")).toBe(false);
    svc.unlock();
    expect(svc.play("play")).toBe(true);
  });
});

const msg = (
  gameId: string,
  version: number,
  view: Record<string, unknown>,
  extra: Partial<GameStateMessage> = {},
): GameStateMessage => ({
  gameSessionId: "s1",
  gameId,
  startedAt: "2026-01-01T00:00:00Z",
  version,
  status: "ACTIVE",
  seat: 0,
  players: [],
  view,
  outcome: null,
  ...extra,
});
const pisti = (over: Record<string, unknown>) => ({
  handNumber: 1,
  handCounts: [4, 4],
  stockCount: 40,
  tableCount: 1,
  pistis: [
    { normal: 0, vale: 0 },
    { normal: 0, vale: 0 },
  ],
  lastCapture: null,
  turn: 0,
  hand: [1, 2, 3],
  ...over,
});

describe("confirmed-state transitions", () => {
  test("first snapshot, duplicates, stale messages and version gaps produce no events", () => {
    const a = msg("pisti", 5, pisti({}));
    const b = msg("pisti", 6, pisti({ tableCount: 2, handCounts: [3, 4], turn: 1 }));
    expect(deriveGameEvents(null, a, 0)).toEqual([]);
    expect(deriveGameEvents(a, a, 0)).toEqual([]);
    expect(deriveGameEvents(b, a, 0)).toEqual([]);
    expect(deriveGameEvents(a, msg("pisti", 8, pisti({ tableCount: 3 })), 0)).toEqual([]);
    expect(deriveGameEvents(a, { ...b, gameSessionId: "s2" }, 0)).toEqual([]);
    expect(isCleanTransition(a, b)).toBe(true);
    expect(deriveGameEvents(a, b, 1).map((e) => e.type)).toEqual(["play", "turn"]);
  });
  test("rapid consecutive actions each yield their own events in order", () => {
    const v1 = msg("pisti", 1, pisti({}));
    const v2 = msg("pisti", 2, pisti({ tableCount: 2, handCounts: [3, 4], turn: 1 }));
    const v3 = msg(
      "pisti",
      3,
      pisti({
        tableCount: 0,
        handCounts: [3, 3],
        turn: 0,
        pistis: [
          { normal: 0, vale: 0 },
          { normal: 1, vale: 0 },
        ],
        lastCapture: { seat: 1, pisti: 10 },
      }),
    );
    expect(deriveGameEvents(v1, v2, 0).some((e) => e.type === "play")).toBe(true);
    const second = deriveGameEvents(v2, v3, 0);
    expect(second.find((e) => e.type === "pisti")).toEqual({ type: "pisti", seat: 1 });
    expect(soundFor(second).main).toBe("pisti");
  });
  test("game end maps to win / round sounds by the viewer's result", () => {
    const a = msg("satranc", 1, { white: 0, turn: "w", history: [], board: [], check: false });
    const end = (winner: number) =>
      msg(
        "satranc",
        2,
        { white: 0, turn: "b", history: [{ san: "Qxf7#", from: "a", to: "b" }], board: [], check: true },
        { status: "COMPLETED", outcome: { winnerSeats: [winner], scores: { 0: 1, 1: 0 } } as never },
      );
    expect(soundFor(deriveGameEvents(a, end(0), 0)).main).toBe("win");
    expect(soundFor(deriveGameEvents(a, end(1), 0)).main).toBe("round");
  });
  test("events never carry cards, tiles or hands (hidden-information boundary)", () => {
    const a = msg("okey", 1, {
      handNumber: 1,
      stockCount: 30,
      discards: [[], []],
      table: [],
      turn: 0,
      rack: [11, 12, 13],
    });
    const b = msg("okey", 2, {
      handNumber: 1,
      stockCount: 29,
      discards: [[], []],
      table: [],
      turn: 0,
      rack: [11, 12, 13, 14],
    });
    const c = msg("okey", 3, {
      handNumber: 1,
      stockCount: 29,
      discards: [[14], []],
      table: [],
      turn: 1,
      rack: [11, 12, 13],
    });
    const events = [...deriveGameEvents(a, b, 0), ...deriveGameEvents(b, c, 0)];
    expect(events.map((e) => e.type)).toEqual(["draw", "discard", "turn"]);
    const text = JSON.stringify(events);
    for (const secret of ["11", "12", "13", "14", "rack", "hand"]) expect(text).not.toContain(secret);
  });
  test("a turn passing to the viewer asks for the chime; an opponent's turn does not", () => {
    const a = msg("dama", 1, { board: [], turn: 1, lastMove: null });
    const b = msg("dama", 2, { board: [], turn: 0, lastMove: { path: [8, 16], captured: [] } });
    expect(soundFor(deriveGameEvents(a, b, 0)).turn).toBe(true);
    expect(soundFor(deriveGameEvents(a, b, 1)).turn).toBe(false);
  });
});

describe("tavla turn transitions", () => {
  const v = (patch: Record<string, unknown>) => ({
    phase: "move",
    turn: 0,
    dice: [1],
    bar: [0, 0],
    off: [0, 0],
    gameNumber: 1,
    lastRoll: { seat: 0, dice: [3, 1], blocked: false },
    draft: { moves: [{ from: "bar", to: 22, die: 3, hit: false }] },
    ...patch,
  });
  const none = { dice: [3, 1], draft: { moves: [] } };

  test("undo and reset are silent, even when a checker returns to the bar", () => {
    const entered = msg("tavla", 1, v({}));
    expect(deriveGameEvents(entered, msg("tavla", 2, v({ ...none, bar: [1, 0] })), 0)).toEqual([]);
    expect(deriveGameEvents(entered, msg("tavla", 2, v({ ...none, bar: [1, 0] })), 1)).toEqual([]);
  });
  test("a confirmed game win that does not end the match is announced", () => {
    const done = msg("tavla", 1, v({ dice: [], off: [15, 0] }));
    const over = msg("tavla", 2, v({ phase: "gameOver", dice: [], off: [15, 0], draft: null }));
    expect(deriveGameEvents(done, over, 1).map((e) => e.type)).toEqual(["round"]);
  });
  test("resigning with a checker taken back to the bar is not a hit", () => {
    const entered = msg("tavla", 1, v({ resignedBy: null }));
    const resigned = msg("tavla", 2, v({ phase: "matchOver", dice: [], bar: [1, 0], draft: null, resignedBy: 0 }), {
      status: "COMPLETED",
      outcome: { winnerSeats: [1], scores: { 0: 0, 1: 0 } } as never,
    });
    expect(deriveGameEvents(entered, resigned, 1).map((e) => e.type)).toEqual(["end"]);
  });
  test("a confirmed turn gives the opponent exactly one turn notification", () => {
    const done = msg("tavla", 1, v({ dice: [] }));
    const next = msg("tavla", 2, v({ phase: "roll", turn: 1, dice: [], draft: null }));
    expect(deriveGameEvents(done, next, 1)).toEqual([{ type: "turn", mine: true }]);
    expect(soundFor(deriveGameEvents(done, next, 1))).toEqual({ main: null, turn: true });
    expect(soundFor(deriveGameEvents(done, next, 0)).turn).toBe(false);
  });
});

describe("sync replies", () => {
  test("a message marked as a sync reply is recognised; live pushes are not", () => {
    const live = { version: 9 };
    const reply = markSynced({ version: 9 });
    expect(isSynced(reply)).toBe(true);
    expect(isSynced(live)).toBe(false);
    expect(isSynced(null)).toBe(false);
  });
});
