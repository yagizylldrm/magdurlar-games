import { describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import { assertJsonRoundTrip, findKeyPaths } from "@magdurlar/game-engine/testing";
import { seatOfColor } from "@magdurlar/shared/games/satranc";
import {
  inCheck,
  legalActions,
  legalMoves,
  positionOf,
  type SatrancActionParsed,
  SatrancActionSchema,
  SatrancConfigSchema,
  type SatrancState,
  START_FEN,
  satrancGame,
  stateFromFen,
  toFen,
} from "../src/index.ts";

const game = satrancGame;
const seats = [
  { seat: 0, team: null },
  { seat: 1, team: null },
];

function fresh(seed = 1): SatrancState {
  return game.setup({ seats, config: SatrancConfigSchema.parse({}), rng: new SeededRng(seed) });
}

/** Validates then applies (on a copy, as the runtime does). Throws if rejected. */
function act(state: SatrancState, seat: number, action: SatrancActionParsed): SatrancState {
  const check = game.validate(state, seat, action);
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return assertJsonRoundTrip(game.apply(structuredClone(state), seat, action, { rng: new SeededRng(0) }).state);
}

/** Plays moves in UCI-like notation ("e2e4", "b7b8q") for whichever side is to move. */
function moves(state: SatrancState, ...uci: string[]): SatrancState {
  let s = state;
  for (const m of uci) {
    const seat = seatOfColor(s.white, s.turn);
    const promotion = m[4] as "q" | "r" | "b" | "n" | undefined;
    s = act(s, seat, { type: "move", from: m.slice(0, 2), to: m.slice(2, 4), ...(promotion ? { promotion } : {}) });
  }
  return s;
}

function moveCheck(state: SatrancState, uci: string) {
  const promotion = uci[4] as "q" | "r" | "b" | "n" | undefined;
  return game.validate(state, seatOfColor(state.white, state.turn), {
    type: "move",
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    ...(promotion ? { promotion } : {}),
  });
}

const KNIGHT_CYCLE = ["g1f3", "g8f6", "f3g1", "f6g8"];

describe("setup and config", () => {
  test("config is an empty strict object with a default", () => {
    expect(SatrancConfigSchema.parse(undefined)).toEqual({});
    expect(SatrancConfigSchema.parse({})).toEqual({});
    expect(SatrancConfigSchema.safeParse({ clocks: true }).success).toBe(false);
    expect(SatrancConfigSchema.safeParse("x").success).toBe(false);
    expect(SatrancConfigSchema.safeParse(null).success).toBe(false);
  });

  test("starts from the standard position with no result", () => {
    const s = fresh();
    expect(toFen(positionOf(s))).toBe(START_FEN);
    expect(s.positions).toHaveLength(1);
    expect(s.history).toEqual([]);
    expect(game.outcome(s)).toBeNull();
    expect(game.activeSeats(s)).toEqual([0, 1]);
  });

  test("the rng chooses White; both seats occur", () => {
    const whites = new Set(Array.from({ length: 20 }, (_, i) => fresh(i + 1).white));
    expect(whites).toEqual(new Set([0, 1]));
  });

  test("definition matches the catalog contract", () => {
    expect(game.id).toBe("satranc");
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(2);
    expect(game.meta).toBeUndefined();
  });
});

describe("action schema", () => {
  test.each([
    { type: "move", from: "e2", to: "e9" },
    { type: "move", from: "e2", to: "e4", promotion: "k" },
    { type: "move", from: "e2", to: "e4", seat: 1 },
    { type: "move", from: "E2", to: "e4" },
    { type: "move", from: "e2" },
    { type: "respondDraw" },
    { type: "respondDraw", accept: "yes" },
    { type: "resign", seat: 0 },
    { type: "castle" },
  ])("rejects %o", (action) => {
    expect(SatrancActionSchema.safeParse(action).success).toBe(false);
  });
  test("accepts every action type", () => {
    for (const a of [
      { type: "move", from: "e2", to: "e4" },
      { type: "move", from: "b7", to: "b8", promotion: "n" },
      { type: "resign" },
      { type: "offerDraw" },
      { type: "respondDraw", accept: false },
    ]) {
      expect(SatrancActionSchema.safeParse(a).success).toBe(true);
    }
  });
});

describe("turns", () => {
  test("only the side to move may move; both may resign or offer", () => {
    const s = fresh();
    const white = s.white;
    const black = 1 - white;
    expect(game.validate(s, black, { type: "move", from: "e7", to: "e5" })).toMatchObject({
      ok: false,
      code: "NOT_YOUR_TURN",
    });
    expect(game.validate(s, white, { type: "move", from: "e2", to: "e5" })).toMatchObject({
      ok: false,
      code: "ILLEGAL_ACTION",
    });
    expect(game.validate(s, white, { type: "move", from: "e7", to: "e5" }).ok).toBe(false);
    expect(game.validate(s, black, { type: "resign" }).ok).toBe(true);
    expect(game.validate(s, black, { type: "offerDraw" }).ok).toBe(true);
  });
});

describe("castling", () => {
  test("legal castling moves the rook too, both sides", () => {
    const s = stateFromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const k = moves(s, "e1g1");
    expect(k.board[6]).toBe("K");
    expect(k.board[5]).toBe("R");
    expect(k.board[7]).toBeNull();
    expect(k.castling).toBe("kq");
    const q = moves(k, "e8c8");
    expect(q.board[58]).toBe("k");
    expect(q.board[59]).toBe("r");
    expect(q.history.map((h) => h.san)).toEqual(["O-O", "O-O-O"]);
  });
  test("castling out of check is rejected", () => {
    const s = stateFromFen("4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(moveCheck(s, "e1g1").ok).toBe(false);
    expect(moveCheck(s, "e1c1").ok).toBe(false);
  });
  test("castling through an attacked square is rejected", () => {
    const s = stateFromFen("5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(moveCheck(s, "e1g1").ok).toBe(false);
    expect(moveCheck(s, "e1c1").ok).toBe(true);
    const q = stateFromFen("3r2k1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(moveCheck(q, "e1c1").ok).toBe(false);
    expect(moveCheck(q, "e1g1").ok).toBe(true);
  });
  test("castling into check, with a blocked path or without rights is rejected", () => {
    expect(moveCheck(stateFromFen("6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1g1").ok).toBe(false);
    expect(moveCheck(stateFromFen("6k1/8/8/8/8/8/8/RN2K2R w KQ - 0 1"), "e1c1").ok).toBe(false);
    expect(moveCheck(stateFromFen("6k1/8/8/8/8/8/8/R3K2R w Q - 0 1"), "e1g1").ok).toBe(false);
    // b1 attacked does not matter for queen-side castling (the king does not cross it).
    expect(moveCheck(stateFromFen("1r4k1/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1c1").ok).toBe(true);
  });
  test("moving the king or a rook, or losing a rook, removes the rights", () => {
    const s = stateFromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    expect(moves(s, "e1e2").castling).toBe("kq");
    expect(moves(s, "h1h2").castling).toBe("Qkq");
    expect(moves(s, "a1a8").castling).toBe("Kk");
    const back = moves(s, "e1f1", "e8f8", "f1e1", "f8e8");
    expect(moveCheck(back, "e1g1").ok).toBe(false);
  });
});

describe("en passant", () => {
  test("only immediately after the double push", () => {
    const s = stateFromFen("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1");
    const after = moves(s, "d7d5");
    expect(moveCheck(after, "e5d6").ok).toBe(true);
    const captured = moves(after, "e5d6");
    expect(captured.board[35]).toBeNull();
    expect(captured.board[43]).toBe("P");
    expect(captured.history.at(-1)?.san).toBe("exd6");
    const late = moves(after, "e1e2", "e8e7");
    expect(moveCheck(late, "e5d6").ok).toBe(false);
  });
});

describe("pins", () => {
  test("pinned pieces cannot leave the line", () => {
    const s = stateFromFen("4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1");
    expect(moveCheck(s, "e2c3").ok).toBe(false);
    expect(moveCheck(s, "e2g3").ok).toBe(false);
    const b = stateFromFen("6k1/8/8/b7/8/8/3R4/4K3 w - - 0 1");
    expect(moveCheck(b, "d2d5").ok).toBe(false);
    expect(moveCheck(stateFromFen("6k1/8/8/q7/8/8/3B4/4K3 w - - 0 1"), "d2c3").ok).toBe(true);
  });
});

describe("promotion", () => {
  const s = stateFromFen("6k1/1P6/8/8/8/8/8/4K3 w - - 0 1");
  test("is required on the last rank", () => {
    expect(moveCheck(s, "b7b8")).toMatchObject({ ok: false, message: "Terfi için bir taş seçin." });
  });
  test.each([
    ["q", "Q"],
    ["r", "R"],
    ["b", "B"],
    ["n", "N"],
  ])("promotes to %s", (promotion, piece) => {
    expect(moves(s, `b7b8${promotion}`).board[57]).toBe(piece as "Q");
  });
  test("is rejected on other moves", () => {
    expect(moveCheck(fresh(), "e2e4q")).toMatchObject({ ok: false, message: "Bu hamlede terfi yapılamaz." });
  });
  test("captures can promote, for Black too", () => {
    const b = stateFromFen("4k3/8/8/8/8/8/p7/1N2K3 b - - 0 1");
    expect(moves(b, "a2b1r").board[1]).toBe("r");
  });
});

describe("game end", () => {
  test("fool's mate ends with checkmate for Black", () => {
    const s = moves(fresh(3), "f2f3", "e7e5", "g2g4", "d8h4");
    const black = 1 - s.white;
    expect(s.result).toEqual({ winner: black, reason: "checkmate" });
    expect(s.history.at(-1)?.san).toBe("Qh4#");
    expect(game.outcome(s)).toEqual({
      winnerSeats: [black],
      scores: { [black]: 1, [s.white]: 0 },
      reason: "checkmate",
    });
    expect(game.activeSeats(s)).toEqual([]);
    expect(game.validate(s, s.white, { type: "resign" })).toMatchObject({ ok: false, code: "INVALID_STATE" });
    expect(game.projectForSpectator(s).legalMoves).toEqual([]);
  });

  test("stalemate is a draw", () => {
    const s = moves(stateFromFen("k7/8/2K5/8/8/8/8/1Q6 w - - 0 1", 1), "b1b6");
    expect(s.result).toEqual({ winner: null, reason: "stalemate" });
    expect(game.outcome(s)).toEqual({ winnerSeats: [], scores: { 0: 0.5, 1: 0.5 }, reason: "stalemate" });
  });

  test("insufficient material after a capture is a draw", () => {
    const s = moves(stateFromFen("4k3/8/8/8/8/8/3r4/2B1K3 w - - 0 1"), "c1d2");
    expect(s.result).toEqual({ winner: null, reason: "material" });
  });

  test("K+B v K+B with opposite-coloured bishops is not a draw", () => {
    const s = moves(stateFromFen("2b1k3/8/8/8/8/8/3r4/2B1K3 w - - 0 1"), "c1d2");
    expect(s.result).toBeNull();
  });

  test("checkmate takes precedence over the fifty-move rule", () => {
    const s = moves(stateFromFen("7k/8/6K1/8/8/8/8/R7 w - - 99 80"), "a1a8");
    expect(s.result?.reason).toBe("checkmate");
  });
});

describe("threefold repetition", () => {
  test("(e) the third occurrence ends the game, the second does not", () => {
    const twice = moves(fresh(), ...KNIGHT_CYCLE);
    expect(twice.result).toBeNull();
    const thrice = moves(twice, ...KNIGHT_CYCLE.slice(0, 3));
    expect(thrice.result).toBeNull();
    const done = moves(thrice, "f6g8");
    expect(done.result).toEqual({ winner: null, reason: "repetition" });
    expect(game.outcome(done)?.winnerSeats).toEqual([]);
  });

  test("(a) a double push without a legal en passant counts as the same position", () => {
    // After 1.e4 the position (Black to move) has no en passant right, so it recurs after each cycle.
    const s = moves(fresh(), "e2e4", "g8f6", "g1f3", "f6g8", "f3g1");
    expect(s.result).toBeNull();
    const done = moves(s, "g8f6", "g1f3", "f6g8", "f3g1");
    expect(done.result?.reason).toBe("repetition");
  });

  test("(b) a pinned adjacent pawn gives no en passant right", () => {
    const start = stateFromFen("1n6/8/8/8/k2p3R/8/4P3/1N2K3 w - - 0 1");
    const cycle = ["b8a6", "b1a3", "a6b8", "a3b1"];
    const s = moves(start, "e2e4", ...cycle);
    expect(s.result).toBeNull();
    expect(moves(s, ...cycle).result?.reason).toBe("repetition");
  });

  test("(c) a legal en passant capture makes the first position differ", () => {
    const start = stateFromFen("1n2k3/8/8/8/3p4/8/4P3/1N2K3 w - - 0 1");
    const cycle = ["b8a6", "b1a3", "a6b8", "a3b1"];
    // In (a)/(b) the position after the second cycle is the third occurrence; here it is only the second,
    // because the first occurrence (with a legal en passant capture) has a different key.
    const two = moves(start, "e2e4", ...cycle, ...cycle);
    expect(two.result).toBeNull();
    // The game then ends on the first intermediate position that occurs for the third time.
    expect(moves(two, "b8a6").result?.reason).toBe("repetition");
  });

  test("(d) losing castling rights makes otherwise identical positions differ", () => {
    const start = stateFromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const cycle = ["h1g1", "h8g8", "g1h1", "g8h8"];
    const two = moves(start, ...cycle, ...cycle);
    // Without castling rights in the key this would already be the third occurrence of the start position.
    expect(two.result).toBeNull();
    // h1g1 now yields a key without Black's king-side right, unlike the first cycle; h8g8 is the third occurrence.
    const next = moves(two, "h1g1");
    expect(next.result).toBeNull();
    expect(moves(next, "h8g8").result?.reason).toBe("repetition");
  });
});

describe("fifty-move rule", () => {
  test("the 100th half-move ends the game, the 99th does not", () => {
    const s = moves(stateFromFen("4k3/8/8/8/8/8/8/R3K3 w - - 98 70"), "a1a2");
    expect(s.halfmove).toBe(99);
    expect(s.result).toBeNull();
    const done = moves(s, "e8d8");
    expect(done.result).toEqual({ winner: null, reason: "fifty" });
  });
  test("a capture resets the counter", () => {
    const before = moves(stateFromFen("4k3/8/8/8/8/8/4K3/R6n w - - 96 70"), "a1b1", "e8d8");
    expect(before.positions).toHaveLength(3);
    expect(before.halfmove).toBe(98);
    const s = moves(before, "b1h1");
    expect(s.halfmove).toBe(0);
    expect(s.positions).toHaveLength(1);
    expect(s.result).toBeNull();
  });
  test("a pawn move resets the counter", () => {
    const shuffled = moves(stateFromFen("4k3/8/8/8/8/8/P7/R3K3 w - - 96 70"), "a1b1", "e8d8");
    expect(shuffled.positions).toHaveLength(3);
    const s = moves(shuffled, "a2a3");
    expect(s.halfmove).toBe(0);
    expect(s.positions).toHaveLength(1);
    expect(moves(s, "d8e8").result).toBeNull();
  });
});

describe("resignation and draw offers", () => {
  test("either player may resign at any time; the opponent wins", () => {
    const s = fresh();
    const black = 1 - s.white;
    const done = act(s, black, { type: "resign" });
    expect(done.result).toEqual({ winner: s.white, reason: "resign" });
    expect(game.outcome(done)).toEqual({
      winnerSeats: [s.white],
      scores: { [s.white]: 1, [black]: 0 },
      reason: "resign",
    });
  });

  test("an accepted offer ends in a draw", () => {
    const s = act(fresh(), 0, { type: "offerDraw" });
    expect(s.drawOffer).toBe(0);
    expect(game.validate(s, 0, { type: "respondDraw", accept: true })).toMatchObject({ ok: false });
    expect(game.validate(s, 1, { type: "offerDraw" })).toMatchObject({ ok: false });
    const done = act(s, 1, { type: "respondDraw", accept: true });
    expect(done.result).toEqual({ winner: null, reason: "agreement" });
    expect(game.outcome(done)?.scores).toEqual({ 0: 0.5, 1: 0.5 });
  });

  test("a declined offer is cleared and play continues", () => {
    const s = act(act(fresh(), 1, { type: "offerDraw" }), 0, { type: "respondDraw", accept: false });
    expect(s.drawOffer).toBeNull();
    expect(s.result).toBeNull();
    expect(game.validate(s, 0, { type: "respondDraw", accept: true })).toMatchObject({ ok: false });
  });

  test("an offer answered by the opponent moving is cleared; the offerer's own move keeps it", () => {
    const s = fresh();
    const white = s.white;
    const offered = act(s, white, { type: "offerDraw" });
    const afterOwn = moves(offered, "e2e4");
    expect(afterOwn.drawOffer).toBe(white);
    const afterReply = moves(afterOwn, "e7e5");
    expect(afterReply.drawOffer).toBeNull();
    expect(game.validate(afterReply, 1 - white, { type: "respondDraw", accept: true }).ok).toBe(false);
  });
});

describe("projections", () => {
  test("player and spectator views are equal except the seat", () => {
    const s = moves(fresh(5), "e2e4", "e7e5", "g1f3");
    const spectator = game.projectForSpectator(s);
    for (const seat of [0, 1]) {
      const { seat: own, ...rest } = game.projectForPlayer(s, seat);
      expect(own).toBe(seat);
      expect(rest).toEqual(spectator);
    }
    expect(spectator.turn).toBe("b");
    expect(spectator.lastMove).toEqual({ from: "g1", to: "f3" });
    expect(spectator.history.map((h) => h.san)).toEqual(["e4", "e5", "Nf3"]);
    expect(spectator.legalMoves).toHaveLength(legalMoves(positionOf(s)).length);
    expect(spectator.board).toHaveLength(64);
  });

  test("internal bookkeeping (repetition keys, raw clocks) is not projected", () => {
    const view = game.projectForPlayer(fresh(), 0);
    for (const key of ["positions", "castling", "ep", "halfmove"]) expect(findKeyPaths(view, key)).toEqual([]);
  });

  test("check flag and draw offer are public", () => {
    const s = act(moves(fresh(), "e2e4", "f7f6", "d1h5"), 0, { type: "offerDraw" });
    const view = game.projectForSpectator(s);
    expect(view.check).toBe(true);
    expect(view.drawOffer).toBe(0);
  });
});

describe("random playouts", () => {
  // Termination is guaranteed: the fifty-move rule bounds every stretch without a pawn move or capture to
  // 100 plies, and each side has at most 8 pawns x 6 advances plus 30 capturable pieces, so no game exceeds
  // roughly (96 + 30) * 100 plies; in practice random games end far below the 6 000-ply cap.
  const CAP = 6000;
  test("50 seeded games terminate with valid invariants", () => {
    const reasons = new Map<string, number>();
    for (let seed = 1; seed <= 50; seed++) {
      const rng = new SeededRng(seed);
      let s = game.setup({ seats, config: {}, rng });
      let ply = 0;
      while (!s.result) {
        if (ply >= CAP) throw new Error(`seed ${seed}: exceeded ${CAP} plies`);
        const seat = seatOfColor(s.white, s.turn);
        const options = legalActions(s, seat).filter((a) => a.type === "move");
        expect(options.length).toBeGreaterThan(0);
        const action = options[rng.int(options.length)] as SatrancActionParsed;
        s = assertJsonRoundTrip(game.apply(s, seat, action, { rng }).state);
        ply++;
        // Invariants: one king each, no pawn on a back rank, the side that just moved is not in check.
        expect(s.board.filter((p) => p === "K")).toHaveLength(1);
        expect(s.board.filter((p) => p === "k")).toHaveLength(1);
        for (let f = 0; f < 8; f++) {
          expect(["P", "p"]).not.toContain(s.board[f]);
          expect(["P", "p"]).not.toContain(s.board[56 + f]);
        }
        expect(inCheck(positionOf(s), s.turn === "w" ? "b" : "w")).toBe(false);
        expect(s.halfmove).toBeLessThanOrEqual(100);
        expect(s.history).toHaveLength(ply);
      }
      const outcome = game.outcome(s);
      expect(outcome).not.toBeNull();
      const total = Object.values(outcome?.scores ?? {}).reduce((a, b) => a + b, 0);
      expect(total).toBe(1);
      reasons.set(s.result.reason, (reasons.get(s.result.reason) ?? 0) + 1);
    }
    expect(
      [...reasons.keys()].every((r) => ["checkmate", "stalemate", "repetition", "fifty", "material"].includes(r)),
    ).toBe(true);
  }, 30_000);

  test("the same seed reproduces the same game", () => {
    const run = () => {
      const rng = new SeededRng(42);
      let s = game.setup({ seats, config: {}, rng });
      for (let i = 0; i < 200 && !s.result; i++) {
        const seat = seatOfColor(s.white, s.turn);
        const options = legalActions(s, seat).filter((a) => a.type === "move");
        s = game.apply(s, seat, options[rng.int(options.length)] as SatrancActionParsed, { rng }).state;
      }
      return s;
    };
    expect(run()).toEqual(run());
  });

  test("legalActions only returns actions validate accepts", () => {
    const s = act(moves(fresh(9), "e2e4"), 0, { type: "offerDraw" });
    for (const seat of [0, 1]) {
      for (const a of legalActions(s, seat)) expect(game.validate(s, seat, a).ok).toBe(true);
    }
  });
});
