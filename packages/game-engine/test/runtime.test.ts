import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  ALLOWED,
  type CommitRequest,
  DuplicateActionError,
  defineGame,
  GameRuntime,
  type RuntimePersistence,
  reject,
  SeededRng,
  StaleStateError,
} from "../src/index.ts";

/** Tiny counting game: players alternate adding 1 or 2; first to reach the target wins. */
interface CountState {
  total: number;
  turn: number;
  target: number;
  secrets: number[];
  explode: boolean;
}
const countGame = defineGame<
  { target: number },
  CountState,
  { add: number },
  { total: number; mine: number },
  { total: number }
>({
  id: "count",
  minPlayers: 2,
  maxPlayers: 2,
  configSchema: z.object({ target: z.number().int().default(10) }),
  actionSchema: z.strictObject({ add: z.number().int() }),
  setup: ({ config, rng }) => ({
    total: 0,
    turn: 0,
    target: config.target,
    secrets: [rng.int(100), rng.int(100)],
    explode: false,
  }),
  activeSeats: (s) => (s.total >= s.target ? [] : [s.turn]),
  validate: (s, _seat, a) =>
    a.add === 1 || a.add === 2 ? ALLOWED : s.total < 0 ? ALLOWED : reject("ILLEGAL_ACTION", "1 or 2"),
  apply: (s, seat, a) => {
    if (s.explode) throw new Error("boom");
    s.total += a.add;
    s.turn = 1 - seat;
    return { state: s, events: [{ type: "added", payload: { seat, add: a.add } }] };
  },
  outcome: (s) => (s.total >= s.target ? { winnerSeats: [1 - s.turn], scores: { 0: 0, 1: 0 } } : null),
  projectForPlayer: (s, seat) => ({ total: s.total, mine: s.secrets[seat] ?? -1 }),
  projectForSpectator: (s) => ({ total: s.total }),
});

class MemoryPersistence implements RuntimePersistence {
  commits: CommitRequest[] = [];
  failNext: Error | null = null;
  delayMs = 0;
  /** When set, commit waits for it (holds an action in flight). */
  gate: Promise<void> | null = null;
  entered = 0;
  async commit(request: CommitRequest): Promise<void> {
    this.entered += 1;
    if (this.gate) await this.gate;
    if (this.delayMs) await Bun.sleep(this.delayMs);
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
    const last = this.commits.at(-1);
    if ((last?.version ?? 0) !== request.previousVersion) throw new StaleStateError();
    this.commits.push(request);
  }
}

function makeRuntime(overrides: Partial<CountState> = {}, recentActions: { seat: number; actionId: string }[] = []) {
  const persistence = new MemoryPersistence();
  const rng = new SeededRng(1);
  const state = { ...countGame.setup({ seats: [], config: { target: 10 }, rng }), ...overrides };
  const runtime = new GameRuntime(countGame as never, {
    state,
    version: 0,
    seats: [
      { seat: 0, team: null },
      { seat: 1, team: null },
    ],
    rng,
    persistence,
    recentActions,
  });
  return { runtime, persistence };
}

const id = () => crypto.randomUUID();

describe("GameRuntime", () => {
  test("applies valid actions, bumps the version and persists state + history", async () => {
    const { runtime, persistence } = makeRuntime();
    const res = await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 2 } });
    expect(res).toMatchObject({ ok: true, version: 1 });
    expect(runtime.version).toBe(1);
    expect(persistence.commits[0]).toMatchObject({ previousVersion: 0, version: 1, seat: 0, action: { add: 2 } });
    expect((runtime.projectFor(1) as { total: number }).total).toBe(2);
  });

  test.each([
    ["stale version", 0, { actionId: "a", expectedVersion: 5, action: { add: 1 } }, "STALE_VERSION"],
    ["out of turn", 1, { actionId: "a", expectedVersion: 0, action: { add: 1 } }, "NOT_YOUR_TURN"],
    ["unknown seat", 7, { actionId: "a", expectedVersion: 0, action: { add: 1 } }, "FORBIDDEN"],
    ["malformed action", 0, { actionId: "a", expectedVersion: 0, action: { add: "x" } }, "VALIDATION_ERROR"],
    ["extra keys", 0, { actionId: "a", expectedVersion: 0, action: { add: 1, seat: 1 } }, "VALIDATION_ERROR"],
    ["rule violation", 0, { actionId: "a", expectedVersion: 0, action: { add: 3 } }, "ILLEGAL_ACTION"],
  ])("rejects %s without changing state", async (_label, seat, request, code) => {
    const { runtime, persistence } = makeRuntime();
    const res = await runtime.submit(seat, request);
    expect(res).toMatchObject({ ok: false, code, version: 0 });
    expect(runtime.version).toBe(0);
    expect(persistence.commits).toHaveLength(0);
  });

  test("duplicate action ids are rejected, including ids known from history", async () => {
    const { runtime } = makeRuntime({}, [{ seat: 0, actionId: "seen-before" }]);
    expect(await runtime.submit(0, { actionId: "seen-before", expectedVersion: 0, action: { add: 1 } })).toMatchObject({
      ok: false,
      code: "DUPLICATE_ACTION",
    });
    const actionId = id();
    expect((await runtime.submit(0, { actionId, expectedVersion: 0, action: { add: 1 } })).ok).toBe(true);
    // Same seat replaying the id: duplicate. Another seat using the same id: independent (matches the DB constraint).
    expect((await runtime.submit(1, { actionId, expectedVersion: 1, action: { add: 1 } })).ok).toBe(true);
    expect(await runtime.submit(0, { actionId, expectedVersion: 2, action: { add: 1 } })).toMatchObject({
      ok: false,
      code: "DUPLICATE_ACTION",
    });
  });

  test("the guard runs inside the queue: an action queued behind one in flight is rejected after revocation", async () => {
    const { runtime, persistence } = makeRuntime();
    let release = () => {};
    persistence.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let secondSessionValid = true;
    const first = runtime.submit(0, {
      actionId: id(),
      expectedVersion: 0,
      action: { add: 1 },
      guard: async () => true,
    });
    while (persistence.entered === 0) await Bun.sleep(1); // first action is now held at persistence
    const second = runtime.submit(1, {
      actionId: id(),
      expectedVersion: 1,
      action: { add: 1 },
      guard: async () => secondSessionValid,
    });
    await Bun.sleep(5);
    secondSessionValid = false; // revoked while queued behind the in-flight action
    persistence.gate = null;
    release();
    expect(await first).toMatchObject({ ok: true, version: 1 });
    expect(await second).toMatchObject({ ok: false, code: "UNAUTHENTICATED", version: 1 });
    expect(persistence.commits.map((c) => c.version)).toEqual([1]);
  });

  test("submit context is passed through to persistence", async () => {
    const { runtime, persistence } = makeRuntime();
    await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 }, context: { sessionId: "s1" } });
    expect(persistence.commits[0]?.context).toEqual({ sessionId: "s1" });
  });

  test("a throwing apply or failing persistence leaves state untouched", async () => {
    const exploding = makeRuntime({ explode: true });
    expect(await exploding.runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })).toMatchObject(
      {
        ok: false,
        code: "ILLEGAL_ACTION",
      },
    );

    const { runtime, persistence } = makeRuntime();
    persistence.failNext = new Error("db down");
    await expect(runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })).rejects.toThrow(
      "db down",
    );
    expect(runtime.version).toBe(0);
    expect((runtime.projectFor(0) as { total: number }).total).toBe(0);
    expect((await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })).ok).toBe(true);
  });

  test("persistence-level duplicates and stale writes are surfaced", async () => {
    const { runtime, persistence } = makeRuntime();
    persistence.failNext = new DuplicateActionError();
    expect(await runtime.submit(0, { actionId: "dup", expectedVersion: 0, action: { add: 1 } })).toMatchObject({
      code: "DUPLICATE_ACTION",
    });
    persistence.failNext = new StaleStateError();
    expect(await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })).toMatchObject({
      code: "STALE_VERSION",
    });
    expect(runtime.isStale).toBe(true);
    expect(await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })).toMatchObject({
      code: "STALE_VERSION",
    });
  });

  test("concurrent submissions are serialized: exactly one wins per version", async () => {
    const { runtime, persistence } = makeRuntime({ target: 1000 });
    persistence.delayMs = 1;
    const results = await Promise.all(
      Array.from({ length: 50 }, () => runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 1 } })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.code === "STALE_VERSION")).toBe(true);

    // A well-behaved client chain: each submission targets the version it saw.
    let version = runtime.version;
    let seat = 1;
    for (let i = 0; i < 20; i++) {
      const res = await runtime.submit(seat, { actionId: id(), expectedVersion: version, action: { add: 1 } });
      expect(res.ok).toBe(true);
      version += 1;
      seat = 1 - seat;
    }
    expect(persistence.commits.map((c) => c.version)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  });

  test("completed games reject further actions", async () => {
    const { runtime } = makeRuntime({ target: 2 });
    const done = await runtime.submit(0, { actionId: id(), expectedVersion: 0, action: { add: 2 } });
    expect(done).toMatchObject({ ok: true, outcome: { winnerSeats: [0] } });
    expect(await runtime.submit(1, { actionId: id(), expectedVersion: 1, action: { add: 1 } })).toMatchObject({
      ok: false,
      code: "INVALID_STATE",
    });
  });

  test("projections are per seat and the spectator view hides secrets", () => {
    const { runtime } = makeRuntime({ secrets: [11, 22] });
    expect(runtime.projectFor(0)).toEqual({ total: 0, mine: 11 });
    expect(runtime.projectFor(1)).toEqual({ total: 0, mine: 22 });
    expect(runtime.projectFor(null)).toEqual({ total: 0 });
  });
});
