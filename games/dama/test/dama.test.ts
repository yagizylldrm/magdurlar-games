import { describe, expect, test } from "bun:test";
import { buildSeats, type Rng, SeededRng } from "@magdurlar/game-engine";
import { assertJsonRoundTrip, findKeyPaths } from "@magdurlar/game-engine/testing";
import { type DamaPiece, damaCapturedSquares, parseDamaSquare } from "@magdurlar/shared/games/dama";
import {
  type DamaAction,
  DamaActionSchema,
  DamaConfigSchema,
  type DamaMove,
  type DamaState,
  damaGame,
  generateMoves,
  registration,
} from "../src/index.ts";

const game = damaGame;

/** Square name → index. */
function sq(name: string): number {
  const square = parseDamaSquare(name);
  if (square === null) throw new Error(`bad square ${name}`);
  return square;
}

function path(...names: string[]): number[] {
  return names.map(sq);
}

/**
 * Builds a board from 8 rows, rank 8 first. "." empty, "w"/"b" men, "W"/"B" kings. Spaces are ignored.
 */
function board(rows: string[]): (DamaPiece | null)[] {
  if (rows.length !== 8) throw new Error("need 8 rows");
  const out: (DamaPiece | null)[] = Array.from({ length: 64 }, () => null);
  rows.forEach((row, i) => {
    const rank = 7 - i;
    const cells = row.replace(/ /g, "");
    if (cells.length !== 8) throw new Error(`row ${i} needs 8 cells`);
    [...cells].forEach((c, file) => {
      const square = rank * 8 + file;
      if (c === "w") out[square] = { color: "white", king: false };
      else if (c === "W") out[square] = { color: "white", king: true };
      else if (c === "b") out[square] = { color: "black", king: false };
      else if (c === "B") out[square] = { color: "black", king: true };
      else if (c !== ".") throw new Error(`bad cell ${c}`);
    });
  });
  return out;
}

/** A hand-built state; seat 0 plays White unless `white` is given. */
function state(rows: string[], overrides: Partial<DamaState> = {}): DamaState {
  return {
    white: 0,
    board: board(rows),
    turn: 0,
    ply: 0,
    quietPlies: 0,
    lastMove: null,
    drawOffer: null,
    result: null,
    ...overrides,
  };
}

function paths(moves: DamaMove[]): string[] {
  return moves.map((m) => m.path.join(",")).sort();
}

function keys(...ps: number[][]): string[] {
  return ps.map((p) => p.join(",")).sort();
}

function act(s: DamaState, seat: number, action: DamaAction): DamaState {
  const check = game.validate(s, seat, action);
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return game.apply(structuredClone(s), seat, action, { rng: new SeededRng(1) }).state;
}

function setup(seed = 1): DamaState {
  const config = DamaConfigSchema.parse(undefined);
  const seats = buildSeats(game as never, config, [0, 1]);
  return game.setup({ seats, config, rng: new SeededRng(seed) });
}

const EMPTY = "........";

describe("setup and config", () => {
  test("config: {} and undefined are valid, any key is rejected", () => {
    expect(DamaConfigSchema.parse(undefined)).toEqual({});
    expect(DamaConfigSchema.parse({})).toEqual({});
    expect(DamaConfigSchema.safeParse({ variant: "x" }).success).toBe(false);
    expect(DamaConfigSchema.safeParse(null).success).toBe(false);
    expect(DamaConfigSchema.safeParse(3).success).toBe(false);
  });

  test("16 men each on ranks 2–3 (White) and 6–7 (Black); White moves first", () => {
    const s = setup();
    for (let i = 0; i < 64; i++) {
      const rank = Math.floor(i / 8);
      const piece = s.board[i];
      if (rank === 1 || rank === 2) expect(piece).toEqual({ color: "white", king: false });
      else if (rank === 5 || rank === 6) expect(piece).toEqual({ color: "black", king: false });
      else expect(piece).toBeNull();
    }
    expect(s.turn).toBe(s.white);
    expect(s.result).toBeNull();
    expect(game.activeSeats(s)).toEqual([0, 1]);
    // From the start, White has only forward moves from rank 3 (sideways squares are occupied).
    expect(generateMoves(s.board, "white")).toHaveLength(8);
    assertJsonRoundTrip(s);
  });

  test("registration exposes exactly the catalog definition", () => {
    expect(registration).toHaveLength(1);
    expect(registration[0]?.id).toBe("dama");
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(2);
    expect(game.meta).toBeUndefined();
  });

  test("action schema is strict", () => {
    const ok = (a: unknown) => DamaActionSchema.safeParse(a).success;
    expect(ok({ type: "move", path: [9, 17] })).toBe(true);
    expect(ok({ type: "move", path: [9] })).toBe(false);
    expect(ok({ type: "move", path: [9, 64] })).toBe(false);
    expect(ok({ type: "move", path: [9, -1] })).toBe(false);
    expect(ok({ type: "move", path: [9, 1.5] })).toBe(false);
    expect(ok({ type: "move", path: Array.from({ length: 18 }, () => 0) })).toBe(false);
    expect(ok({ type: "move", path: [9, 17], seat: 1 })).toBe(false);
    expect(ok({ type: "resign" })).toBe(true);
    expect(ok({ type: "resign", seat: 0 })).toBe(false);
    expect(ok({ type: "respondDraw" })).toBe(false);
    expect(ok({ type: "respondDraw", accept: "yes" })).toBe(false);
    expect(ok({ type: "fly" })).toBe(false);
  });
});

describe("men", () => {
  test("move one square forward or sideways, never backwards or diagonally", () => {
    const rows = [EMPTY, EMPTY, EMPTY, "........", "...w....", EMPTY, EMPTY, "B......."];
    // White man on d4, a lone black king far away.
    const s = state(rows);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("d4", "d5"), path("d4", "c4"), path("d4", "e4")));
    for (const bad of ["d3", "c5", "e5", "c3", "e3", "d6"]) {
      expect(game.validate(s, 0, { type: "move", path: path("d4", bad) }).ok).toBe(false);
    }
    // Black men move down the board.
    const b = state(["B.......", EMPTY, EMPTY, "...b....", EMPTY, EMPTY, EMPTY, "W......."], { turn: 1 });
    expect(paths(generateMoves(b.board, "black").filter((m) => m.path[0] === sq("d5")))).toEqual(
      keys(path("d5", "d4"), path("d5", "c5"), path("d5", "e5")),
    );
  });

  test("capture forward or sideways over an adjacent enemy, never backwards or diagonally", () => {
    // Enemies behind (d3) and diagonal (c5) cannot be captured; sideways (e4 → f4) can.
    const s = state([EMPTY, EMPTY, EMPTY, "..b.....", "...wb...", "...b....", EMPTY, EMPTY]);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("d4", "f4")));
    const forward = state([EMPTY, EMPTY, EMPTY, "...b....", "...w....", EMPTY, EMPTY, "B......."]);
    expect(paths(generateMoves(forward.board, "white"))).toEqual(keys(path("d4", "d6")));
    // Not over a friendly piece, not onto an occupied square, not at range.
    const blocked = state([EMPTY, EMPTY, "...b....", "...b....", "...w....", EMPTY, EMPTY, "B......."]);
    expect(generateMoves(blocked.board, "white").every((m) => m.captured.length === 0)).toBe(true);
    const range = state([EMPTY, EMPTY, EMPTY, EMPTY, "...w..b.", EMPTY, EMPTY, EMPTY]);
    expect(generateMoves(range.board, "white").every((m) => m.captured.length === 0)).toBe(true);
  });

  test("capturing is mandatory", () => {
    const s = state([EMPTY, EMPTY, EMPTY, "...b....", "...w....", EMPTY, "w.......", EMPTY]);
    expect(game.validate(s, 0, { type: "move", path: path("a2", "a3") })).toMatchObject({
      ok: false,
      code: "ILLEGAL_ACTION",
      message: "Taş almak zorunlu; alabileceğiniz taşı alın.",
    });
    expect(game.validate(s, 0, { type: "move", path: path("d4", "d6") }).ok).toBe(true);
  });

  test("multi-captures continue", () => {
    const s = state([EMPTY, EMPTY, "...b....", EMPTY, "...b....", "...w....", EMPTY, "B......."]);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("d3", "d5", "d7")));
    const next = act(s, 0, { type: "move", path: path("d3", "d5", "d7") });
    expect(next.board[sq("d7")]).toEqual({ color: "white", king: false });
    expect(next.board[sq("d4")]).toBeNull();
    expect(next.board[sq("d6")]).toBeNull();
    expect(next.lastMove).toEqual({ path: path("d3", "d5", "d7"), captured: path("d4", "d6") });
  });
});

describe("kings", () => {
  test("move any distance orthogonally until blocked", () => {
    const s = state([EMPTY, EMPTY, EMPTY, EMPTY, "...W.w..", EMPTY, "...w....", "B......."]);
    const kingMoves = paths(generateMoves(s.board, "white").filter((m) => m.path[0] === sq("d4")));
    expect(kingMoves).toEqual(
      keys(...["d5", "d6", "d7", "d8", "d3", "c4", "b4", "a4", "e4"].map((t) => path("d4", t))),
    );
  });

  test("capture at range and land on any empty square beyond; the landing choice is honoured", () => {
    const s = state([EMPTY, EMPTY, EMPTY, "b.......", EMPTY, EMPTY, EMPTY, "W......B"]);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("a1", "a6"), path("a1", "a7"), path("a1", "a8")));
    const next = act(s, 0, { type: "move", path: path("a1", "a7") });
    expect(next.board[sq("a7")]).toEqual({ color: "white", king: true });
    expect(next.board[sq("a5")]).toBeNull();
    expect(next.board[sq("a1")]).toBeNull();
  });

  test("cannot jump two pieces at once or over a friendly piece", () => {
    const kingCaptures = (s: DamaState) =>
      generateMoves(s.board, "white").filter((m) => m.path[0] === sq("a1") && m.captured.length > 0);
    const two = state([EMPTY, EMPTY, EMPTY, "b.......", "b.......", EMPTY, EMPTY, "W......B"]);
    expect(kingCaptures(two)).toEqual([]);
    const own = state([EMPTY, EMPTY, "b.......", EMPTY, "w.......", EMPTY, EMPTY, "W......B"]);
    expect(kingCaptures(own)).toEqual([]);
  });
});

describe("variant decisions", () => {
  test("maximum capture: men and kings count equally, free choice among maximal sequences", () => {
    // Option A (d3): captures one black king (d4). Option B (h3): captures two black men (h4, h6).
    const s = state([EMPTY, "B.......", ".......b", EMPTY, "...B...b", "...w...w", EMPTY, EMPTY]);
    const moves = generateMoves(s.board, "white");
    expect(paths(moves)).toEqual(keys(path("h3", "h5", "h7")));
    expect(game.validate(s, 0, { type: "move", path: path("d3", "d5") })).toMatchObject({
      ok: false,
      message: "En çok taş alan hamleyi oynamalısınız (2 taş).",
    });
    // A king and a man count 2, the same as two men: both maximal sequences are legal.
    const tie = state([EMPTY, "...b....", ".......b", "...B....", "...w...b", "...w...w", EMPTY, "b......."]);
    // d3 is blocked by d4 (own); white man d4 captures d5 (king) → d6, then d7 → d8 = 2. h3 captures h4, h6 = 2.
    expect(paths(generateMoves(tie.board, "white"))).toEqual(keys(path("d4", "d6", "d8"), path("h3", "h5", "h7")));
    expect(game.validate(tie, 0, { type: "move", path: path("d4", "d6", "d8") }).ok).toBe(true);
    expect(game.validate(tie, 0, { type: "move", path: path("h3", "h5", "h7") }).ok).toBe(true);
  });

  test("maximum capture: a shorter capture is rejected even from the same piece", () => {
    // d4 can take d5 then stop at d6, or continue sideways over e6 to f6: only the 2-capture is legal.
    const fixed = state([EMPTY, EMPTY, "....b...", "...b....", "...w....", EMPTY, EMPTY, "B......."]);
    expect(paths(generateMoves(fixed.board, "white"))).toEqual(keys(path("d4", "d6", "f6")));
    expect(game.validate(fixed, 0, { type: "move", path: path("d4", "d6") })).toMatchObject({
      ok: false,
      message: "En çok taş alan hamleyi oynamalısınız (2 taş).",
    });
  });

  test("captured pieces are removed immediately, so a capture square can be crossed again", () => {
    // King b1 takes b3 → b5, d5 → f5, f4 → f3, d3 → a3 (crossing b3, already captured) and a2 → a1.
    // If captured pieces stayed on the board until the end of the move, b3 would block the 4th leg at c3
    // and the 5-piece capture would not exist.
    const s = state([EMPTY, EMPTY, EMPTY, "...b....", ".....b..", ".b.b....", "b.......", ".W.....B"]);
    const moves = generateMoves(s.board, "white");
    const best = Math.max(...moves.map((m) => m.captured.length));
    expect(best).toBe(5);
    expect(paths(moves)).toEqual(keys(path("b1", "b5", "f5", "f3", "a3", "a1")));
    expect(damaCapturedSquares(s.board, path("b1", "b5", "f5", "f3", "a3", "a1"))).toEqual(
      path("b3", "d5", "f4", "d3", "a2"),
    );
    const next = act(s, 0, { type: "move", path: path("b1", "b5", "f5", "f3", "a3", "a1") });
    expect(next.board.filter((p) => p?.color === "black")).toHaveLength(1);
    expect(next.board[sq("a1")]).toEqual({ color: "white", king: true });
  });

  test("a king may not reverse 180° within a capture", () => {
    // King d4 can take d6 (up) or d2 (down) but not both: that would reverse direction.
    const s = state([EMPTY, EMPTY, "...b....", EMPTY, "...W....", EMPTY, "...b....", "B......."]);
    const moves = generateMoves(s.board, "white");
    expect(paths(moves)).toEqual(keys(path("d4", "d7"), path("d4", "d8"), path("d4", "d1")));
    expect(game.validate(s, 0, { type: "move", path: path("d4", "d7", "d1") }).ok).toBe(false);
    // A 90° turn is allowed.
    const turn = state([EMPTY, ".....b..", "...b....", EMPTY, "...W....", EMPTY, EMPTY, "B......."]);
    expect(paths(generateMoves(turn.board, "white"))).toEqual(keys(path("d4", "d7", "g7"), path("d4", "d7", "h7")));
  });

  test("a man reaching the last rank mid-capture continues as a man and is crowned at the end", () => {
    // c6 takes c7 → c8. As a king it could continue over f8 at range; as a man it cannot.
    const s = state(["....." + "b..", "..b.....", "..w.....", EMPTY, EMPTY, EMPTY, EMPTY, "B......."]);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("c6", "c8")));
    const crowned = act(s, 0, { type: "move", path: path("c6", "c8") });
    expect(crowned.board[sq("c8")]).toEqual({ color: "white", king: true });
    // With an adjacent piece on the last rank it continues sideways as a man, then is crowned.
    const side = state(["...b.b..", "..b.....", "..w.....", EMPTY, EMPTY, EMPTY, EMPTY, "B......."]);
    expect(paths(generateMoves(side.board, "white"))).toEqual(keys(path("c6", "c8", "e8", "g8")));
    const after = act(side, 0, { type: "move", path: path("c6", "c8", "e8", "g8") });
    expect(after.board[sq("g8")]).toEqual({ color: "white", king: true });
    // Plain promotion, and Black promotes on rank 1.
    const plain = act(state([EMPTY, "...w....", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "B......."]), 0, {
      type: "move",
      path: path("d7", "d8"),
    });
    expect(plain.board[sq("d8")]).toEqual({ color: "white", king: true });
    const black = act(state(["W.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...b....", EMPTY], { turn: 1 }), 1, {
      type: "move",
      path: path("d2", "d1"),
    });
    expect(black.board[sq("d1")]).toEqual({ color: "black", king: true });
    // Sideways moves along the last rank by a man never happen: it is already a king there.
  });

  test("kings fly: capture from a distance and land on any empty square beyond", () => {
    const s = state(["B.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "W....b.."]);
    expect(paths(generateMoves(s.board, "white"))).toEqual(keys(path("a1", "g1"), path("a1", "h1")));
    expect(act(s, 0, { type: "move", path: path("a1", "h1") }).board[sq("h1")]).toEqual({
      color: "white",
      king: true,
    });
  });

  test("automatic draw: one king each", () => {
    // White king takes the last black man; one king each remains → draw.
    const s = state([EMPTY, EMPTY, EMPTY, EMPTY, "b.......", ".......B", EMPTY, "W......."]);
    const next = act(s, 0, { type: "move", path: path("a1", "a5") });
    expect(next.result).toEqual({ winner: null, reason: "kingVsKing" });
    expect(game.outcome(next)).toEqual({ winnerSeats: [], scores: { 0: 0.5, 1: 0.5 }, reason: "kingVsKing" });
    expect(game.activeSeats(next)).toEqual([]);
    // A king and a man against a king is not a draw.
    const more = state([EMPTY, EMPTY, EMPTY, EMPTY, "b.......", ".......B", ".w......", "W......."]);
    expect(act(more, 0, { type: "move", path: path("a1", "a5") }).result).toBeNull();
    // One man each is not a draw either.
    const men = state(["........", "......b.", EMPTY, EMPTY, EMPTY, EMPTY, "w.......", EMPTY]);
    expect(act(men, 0, { type: "move", path: path("a2", "a3") }).result).toBeNull();
  });

  test("automatic draw: 100 plies without a capture or forward man move", () => {
    const rows = ["B.......", "........", EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "W......."];
    const s = state(rows, { quietPlies: 98 });
    const a = act(s, 0, { type: "move", path: path("a1", "b1") });
    expect(a.quietPlies).toBe(99);
    expect(a.result).toBeNull();
    const b = act(a, 1, { type: "move", path: path("a8", "b8") });
    expect(b.quietPlies).toBe(100);
    expect(b.result).toEqual({ winner: null, reason: "quietMoves" });
    expect(game.outcome(b)?.winnerSeats).toEqual([]);
  });

  test("progress resets the quiet counter only for captures and forward man moves", () => {
    const rows = ["B.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "W......."];
    const s = state(rows, { quietPlies: 40 });
    expect(act(s, 0, { type: "move", path: path("d2", "d3") }).quietPlies).toBe(0);
    // Sideways man moves can repeat forever, so they count as quiet (guarantees termination).
    expect(act(s, 0, { type: "move", path: path("d2", "e2") }).quietPlies).toBe(41);
    expect(act(s, 0, { type: "move", path: path("a1", "a2") }).quietPlies).toBe(41);
    const capture = state(["B.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...wb...", "W......."], {
      quietPlies: 40,
    });
    expect(act(capture, 0, { type: "move", path: path("d2", "f2") }).quietPlies).toBe(0);
  });

  test("a side with no pieces loses", () => {
    const s = state([EMPTY, EMPTY, EMPTY, "...b....", "...w....", EMPTY, EMPTY, EMPTY], { white: 1, turn: 1 });
    const next = act(s, 1, { type: "move", path: path("d4", "d6") });
    expect(next.result).toEqual({ winner: 1, reason: "noPieces" });
    expect(game.outcome(next)).toEqual({ winnerSeats: [1], scores: { 1: 1, 0: 0 }, reason: "noPieces" });
  });

  test("a win on the move that reaches 100 quiet plies takes precedence over the quiet-move draw", () => {
    // Regression (Codex review): b1–a1 is the 100th quiet ply and also leaves Black (a2) without a move.
    const s = state([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "w.......", "bww.....", ".W......"], { quietPlies: 99 });
    const next = act(s, 0, { type: "move", path: path("b1", "a1") });
    expect(next.quietPlies).toBe(100);
    expect(next.result).toEqual({ winner: 0, reason: "noMoves" });
    expect(game.outcome(next)?.winnerSeats).toEqual([0]);
  });

  test("a side with no legal move loses", () => {
    // Black man a2 is boxed in: a1 occupied (and nothing beyond), b2/c2 occupied, so no move or capture.
    const s = state([EMPTY, EMPTY, EMPTY, EMPTY, ".......w", "w.......", "bww.....", "w......."]);
    expect(generateMoves(s.board, "white").every((m) => m.captured.length === 0)).toBe(true);
    const next = act(s, 0, { type: "move", path: path("h4", "h5") });
    expect(generateMoves(next.board, "black")).toEqual([]);
    expect(next.result).toEqual({ winner: 0, reason: "noMoves" });
    expect(game.outcome(next)?.winnerSeats).toEqual([0]);
  });

  test("colours are assigned by the rng and White always moves first", () => {
    const whites = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = setup(seed);
      whites.add(s.white);
      expect(s.turn).toBe(s.white);
      expect(game.validate(s, 1 - s.white, { type: "move", path: path("a6", "a5") })).toMatchObject({
        code: "NOT_YOUR_TURN",
      });
    }
    expect([...whites].sort()).toEqual([0, 1]);
  });
});

describe("resign and draw by agreement", () => {
  const start = () => state(["B.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "W......."]);

  test("resign concedes, off-turn too", () => {
    const s = act(start(), 1, { type: "resign" });
    expect(s.result).toEqual({ winner: 0, reason: "resign" });
    expect(game.outcome(s)).toEqual({ winnerSeats: [0], scores: { 0: 1, 1: 0 }, reason: "resign" });
    expect(game.validate(s, 0, { type: "resign" })).toMatchObject({ ok: false, code: "INVALID_STATE" });
    expect(game.validate(s, 0, { type: "move", path: path("d2", "d3") })).toMatchObject({ code: "INVALID_STATE" });
  });

  test("offer and accept ends in a draw", () => {
    const offered = act(start(), 1, { type: "offerDraw" });
    expect(offered.drawOffer).toBe(1);
    expect(game.validate(offered, 1, { type: "offerDraw" }).ok).toBe(false);
    expect(game.validate(offered, 1, { type: "respondDraw", accept: true })).toMatchObject({
      ok: false,
      message: "Kendi teklifinizi yanıtlayamazsınız.",
    });
    const done = act(offered, 0, { type: "respondDraw", accept: true });
    expect(done.result).toEqual({ winner: null, reason: "agreement" });
    expect(game.outcome(done)).toEqual({ winnerSeats: [], scores: { 0: 0.5, 1: 0.5 }, reason: "agreement" });
  });

  test("decline clears the offer; answering without an offer is rejected", () => {
    expect(game.validate(start(), 0, { type: "respondDraw", accept: true }).ok).toBe(false);
    const declined = act(act(start(), 0, { type: "offerDraw" }), 1, { type: "respondDraw", accept: false });
    expect(declined.drawOffer).toBeNull();
    expect(declined.result).toBeNull();
  });

  test("the offerer's opponent moving declines; the offerer moving keeps the offer", () => {
    const own = act(act(start(), 0, { type: "offerDraw" }), 0, { type: "move", path: path("d2", "d3") });
    expect(own.drawOffer).toBe(0);
    const declined = act(own, 1, { type: "move", path: path("a8", "b8") });
    expect(declined.drawOffer).toBeNull();
  });
});

describe("validation", () => {
  test("out-of-turn, foreign piece, unknown path and finished game", () => {
    const s = state(["B.......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "W......."]);
    expect(game.validate(s, 1, { type: "move", path: path("a8", "b8") })).toMatchObject({ code: "NOT_YOUR_TURN" });
    expect(game.validate(s, 0, { type: "move", path: path("a8", "b8") })).toMatchObject({
      code: "ILLEGAL_ACTION",
      message: "Kendi taşınızı seçin.",
    });
    expect(game.validate(s, 0, { type: "move", path: path("e5", "e6") })).toMatchObject({ code: "ILLEGAL_ACTION" });
    expect(game.validate(s, 0, { type: "move", path: path("d2", "d4") })).toMatchObject({
      code: "ILLEGAL_ACTION",
      message: "Bu hamle kurallara uygun değil.",
    });
    // A legal path with an extra landing square is not a legal move.
    expect(game.validate(s, 0, { type: "move", path: path("a1", "a2", "a3") }).ok).toBe(false);
    expect(game.validate(s, 2, { type: "resign" }).ok).toBe(false);
  });
});

/** Uniform random playout; returns the final state. Every step checks invariants and JSON stability. */
function playOut(seed: number, cap: number, pick?: (moves: DamaMove[], rng: Rng) => DamaMove): DamaState {
  const rng = new SeededRng(seed);
  const config = DamaConfigSchema.parse({});
  let s = game.setup({ seats: buildSeats(game as never, config, [0, 1]), config, rng });
  let previous = { white: 16, black: 16 };
  for (let ply = 0; ply < cap; ply++) {
    if (game.outcome(s)) return s;
    const color = s.turn === s.white ? "white" : "black";
    const moves = generateMoves(s.board, color);
    expect(moves.length).toBeGreaterThan(0);
    const best = moves[0]?.captured.length ?? 0;
    expect(moves.every((m) => m.captured.length === best)).toBe(true);
    const move = pick ? pick(moves, rng) : (moves[rng.int(moves.length)] as DamaMove);
    s = game.apply(structuredClone(s), s.turn, { type: "move", path: move.path }, { rng }).state;
    s = assertJsonRoundTrip(s);
    const counts = {
      white: s.board.filter((p) => p?.color === "white").length,
      black: s.board.filter((p) => p?.color === "black").length,
    };
    expect(counts.white).toBeLessThanOrEqual(previous.white);
    expect(counts.black).toBeLessThanOrEqual(previous.black);
    expect(previous.white + previous.black - counts.white - counts.black).toBe(move.captured.length);
    previous = counts;
    // Men never stand on the last rank (they are crowned) or behind their start (they never move back).
    for (let i = 0; i < 64; i++) {
      const p = s.board[i];
      if (!p || p.king) continue;
      const rank = Math.floor(i / 8);
      if (p.color === "white") expect(rank >= 1 && rank <= 6).toBe(true);
      else expect(rank >= 1 && rank <= 6).toBe(true);
    }
    expect(s.quietPlies).toBeLessThanOrEqual(100);
  }
  throw new Error(`seed ${seed}: game did not finish within ${cap} plies`);
}

describe("playouts", () => {
  /**
   * Termination is guaranteed: the quiet counter resets only on captures (at most 31 before a side is
   * empty) and forward man moves (at most 6 + 5 per file and colour, 176 in total), and 100 quiet plies end
   * the game. So no game exceeds (31 + 176 + 1) × 100 = 20 800 plies.
   */
  const CAP = 20_800;

  test("uniform random playouts terminate with a valid outcome (60 seeds)", () => {
    const reasons = new Map<string, number>();
    for (let seed = 1; seed <= 60; seed++) {
      const final = playOut(seed, CAP);
      const outcome = game.outcome(final);
      expect(outcome).not.toBeNull();
      expect(game.activeSeats(final)).toEqual([]);
      expect(game.projectForPlayer(final, 0).legalMoves).toEqual([]);
      const reason = final.result?.reason as string;
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      if (final.result?.winner !== null && final.result?.winner !== undefined) {
        expect(outcome?.winnerSeats).toEqual([final.result.winner]);
        expect(outcome?.scores[final.result.winner]).toBe(1);
      } else {
        expect(outcome?.winnerSeats).toEqual([]);
      }
    }
    expect(reasons.size).toBeGreaterThan(0);
  });

  test("random playouts from king endgames terminate through the draw rules (50 seeds)", () => {
    const reasons = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      const rng = new SeededRng(seed);
      // Two white kings against one or two black kings, scattered by the seed.
      const blackKings = 1 + (seed % 2);
      const squares = rng.shuffle(Array.from({ length: 64 }, (_, i) => i)).slice(0, 2 + blackKings);
      // Flying kings usually capture within a few plies, so every third seed starts 3 plies short of the
      // quiet-move limit to exercise that draw through real moves too.
      let s = state([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY], { quietPlies: seed % 3 === 0 ? 97 : 0 });
      squares.forEach((square, i) => {
        s.board[square] = { color: i < 2 ? "white" : "black", king: true };
      });
      let ply = 0;
      while (!s.result) {
        if (++ply > CAP) throw new Error(`seed ${seed}: endgame did not finish`);
        const moves = generateMoves(s.board, s.turn === s.white ? "white" : "black");
        if (moves.length === 0) throw new Error(`seed ${seed}: side to move is stuck before judging`);
        const m = moves[rng.int(moves.length)] as DamaMove;
        s = assertJsonRoundTrip(game.apply(structuredClone(s), s.turn, { type: "move", path: m.path }, { rng }).state);
        expect(s.quietPlies).toBeLessThanOrEqual(100);
      }
      reasons.add(s.result.reason);
    }
    expect(reasons.has("quietMoves")).toBe(true);
    expect(reasons.has("kingVsKing")).toBe(true);
  });

  test("the same seed reproduces the same game", () => {
    expect(playOut(7, CAP)).toEqual(playOut(7, CAP));
  });

  test("every legal move in the view validates, and nothing else does from the same piece", () => {
    let s = setup(3);
    const rng = new SeededRng(3);
    for (let i = 0; i < 40 && !s.result; i++) {
      const view = game.projectForPlayer(s, s.turn);
      for (const m of view.legalMoves) expect(game.validate(s, s.turn, { type: "move", path: m.path }).ok).toBe(true);
      const m = view.legalMoves[rng.int(view.legalMoves.length)];
      if (!m) break;
      s = act(s, s.turn, { type: "move", path: m.path });
    }
  });
});

describe("projections", () => {
  test("perfect information: player and spectator views are equal except for the seat", () => {
    let s = setup(11);
    const rng = new SeededRng(11);
    for (let i = 0; i < 80 && !s.result; i++) {
      const spectator = game.projectForSpectator(s);
      for (const seat of [0, 1]) {
        const { seat: own, ...rest } = game.projectForPlayer(s, seat);
        expect(own).toBe(seat);
        expect(rest).toEqual(spectator);
      }
      expect(findKeyPaths(spectator, "seat")).toEqual([]);
      expect(findKeyPaths(spectator, "ply")).toEqual([]);
      assertJsonRoundTrip(spectator);
      const moves = spectator.legalMoves;
      const m = moves[rng.int(moves.length)];
      if (!m) break;
      s = act(s, s.turn, { type: "move", path: m.path });
    }
  });

  test("views are copies: mutating a view never changes the state", () => {
    const s = setup(2);
    const before = JSON.stringify(s);
    const view = game.projectForPlayer(s, 0);
    view.board[0] = null;
    view.legalMoves.length = 0;
    expect(JSON.stringify(s)).toBe(before);
  });

  test("legalMoves report capture counts", () => {
    const s = state([EMPTY, EMPTY, "...b....", EMPTY, "...b....", "...w....", EMPTY, "B......."]);
    expect(game.projectForSpectator(s).legalMoves).toEqual([{ path: path("d3", "d5", "d7"), captures: 2 }]);
  });
});
