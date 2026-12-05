import { describe, expect, test } from "bun:test";
import {
  insufficientMaterial,
  legalMoves,
  makeMove,
  parseFen,
  perft,
  positionKey,
  START_FEN,
  toFen,
  toSan,
} from "../src/chess.ts";

const KIWIPETE = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -";
const POSITION_3 = "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -";

describe("perft", () => {
  test("start position depths 1-4", () => {
    const pos = parseFen(START_FEN);
    expect([1, 2, 3, 4].map((d) => perft(pos, d))).toEqual([20, 400, 8902, 197281]);
  });
  test("Kiwipete depths 1-3", () => {
    const pos = parseFen(KIWIPETE);
    expect([1, 2, 3].map((d) => perft(pos, d))).toEqual([48, 2039, 97862]);
  });
  test("position 3 depths 1-4", () => {
    const pos = parseFen(POSITION_3);
    expect([1, 2, 3, 4].map((d) => perft(pos, d))).toEqual([14, 191, 2812, 43238]);
  });
});

describe("FEN", () => {
  test("round-trips full FENs", () => {
    for (const fen of [
      START_FEN,
      "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
      "8/8/8/8/8/8/8/K6k b - - 12 40",
    ]) {
      expect(toFen(parseFen(fen))).toBe(fen);
    }
  });
  test("accepts large move counters and keeps them round-tripping", () => {
    const fen = "4k3/8/8/8/8/8/8/4K3 b - - 0 9999";
    const next = makeMove(parseFen(fen), { from: 60, to: 59, piece: "k", captured: null });
    expect(toFen(next)).toBe("3k4/8/8/8/8/8/8/4K3 w - - 1 10000");
    expect(toFen(parseFen(toFen(next)))).toBe(toFen(next));
  });
  test("defaults missing clocks and records the en passant square", () => {
    const pos = parseFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6");
    expect(pos.halfmove).toBe(0);
    expect(pos.fullmove).toBe(1);
    expect(toFen(pos)).toBe("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  });
  test.each([
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1",
    "rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNX w KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KX - 0 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e5 0 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - bogus 1",
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 -1",
    "4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1",
    "4k3/8/8/3pP3/8/8/8/4K3 b - d6 0 1",
    "4k3/8/8/3pP3/8/8/8/4K3 w - d3 0 1",
    "4k3/8/8/8/8/8/8/8 w - - 0 1",
    "4k3/8/8/8/8/8/8/3KK3 w - - 0 1",
  ])("rejects malformed FEN %s", (fen) => {
    expect(() => parseFen(fen)).toThrow();
  });
});

function san(fen: string, from: string, to: string, promotion?: string): string {
  const pos = parseFen(fen);
  const moves = legalMoves(pos);
  const sq = (s: string) => (Number(s[1]) - 1) * 8 + "abcdefgh".indexOf(s[0] as string);
  const move = moves.find((m) => m.from === sq(from) && m.to === sq(to) && m.promotion === promotion);
  if (!move) throw new Error(`no move ${from}${to}`);
  return toSan(pos, move, moves);
}

describe("SAN", () => {
  test("pawns, pieces, captures, castling, promotion, check and mate", () => {
    expect(san(START_FEN, "e2", "e4")).toBe("e4");
    expect(san(START_FEN, "g1", "f3")).toBe("Nf3");
    expect(san(KIWIPETE, "e1", "g1")).toBe("O-O");
    expect(san(KIWIPETE, "e1", "c1")).toBe("O-O-O");
    expect(san(KIWIPETE, "d5", "e6")).toBe("dxe6");
    expect(san(KIWIPETE, "e5", "f7")).toBe("Nxf7");
    expect(san("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1", "b7", "b8", "q")).toBe("b8=Q+");
    expect(san("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1", "b7", "b8", "n")).toBe("b8=N");
    expect(san("rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", "d8", "h4")).toBe("Qh4#");
  });
  test("disambiguates by file, rank or square", () => {
    expect(san("4k3/8/8/8/8/8/8/R4RK1 w - - 0 1", "a1", "d1")).toBe("Rad1");
    expect(san("4k3/R7/8/8/8/8/8/R3K3 w - - 0 1", "a1", "a4")).toBe("R1a4");
    expect(san("8/7k/8/8/Q2Q4/8/8/Q3K3 w - - 0 1", "a4", "d1")).toBe("Qa4d1");
  });
});

describe("repetition keys", () => {
  const key = (fen: string) => positionKey(parseFen(fen));
  test("(a) a double push with no adjacent enemy pawn gives the key without en passant", () => {
    const after = makeMove(parseFen("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"), {
      from: 12,
      to: 28,
      piece: "P",
      captured: null,
      double: true,
    });
    expect(after.ep).toBe(20);
    expect(positionKey(after)).toBe(key("4k3/8/8/8/4P3/8/8/4K3 b - - 0 1"));
  });
  test("(b) a pinned adjacent pawn gives no en passant right", () => {
    // Black king a4, black pawn d4 pinned along the 4th rank by the white rook h4 once e4 is played.
    const pinned = "8/8/8/8/k2p3R/8/4P3/4K3 w - - 0 1";
    const pos = makeMove(parseFen(pinned), { from: 12, to: 28, piece: "P", captured: null, double: true });
    expect(pos.ep).toBe(20);
    expect(legalMoves(pos).some((m) => m.enPassant)).toBe(false);
    expect(positionKey(pos)).toBe(key("8/8/8/8/k2pP2R/8/8/4K3 b - - 0 1"));
  });
  test("(c) a legal en passant capture makes the key differ", () => {
    const pos = makeMove(parseFen("4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1"), {
      from: 12,
      to: 28,
      piece: "P",
      captured: null,
      double: true,
    });
    expect(legalMoves(pos).some((m) => m.enPassant)).toBe(true);
    expect(positionKey(pos)).not.toBe(key("4k3/8/8/8/3pP3/8/8/4K3 b - - 0 1"));
    expect(positionKey(pos).endsWith(" e")).toBe(true);
  });
  test("(d) castling rights are part of the key", () => {
    expect(key("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")).not.toBe(key("r3k2r/8/8/8/8/8/8/R3K2R w Qkq - 0 1"));
  });
});

describe("insufficient material", () => {
  const dead = (fen: string) => insufficientMaterial(parseFen(fen).board);
  test("draws: K v K, K+B v K, K+N v K, K+B v K+B same colour", () => {
    expect(dead("4k3/8/8/8/8/8/8/4K3 w - - 0 1")).toBe(true);
    expect(dead("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1")).toBe(true);
    expect(dead("4kn2/8/8/8/8/8/8/4K3 w - - 0 1")).toBe(true);
    // c1 and f8 are both dark squares.
    expect(dead("4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1")).toBe(true);
  });
  test("not draws: opposite-coloured bishops, two knights, a pawn, a rook, B+N", () => {
    // c1 dark, c8 light.
    expect(dead("2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1")).toBe(false);
    expect(dead("4k3/8/8/8/8/8/8/1NN1K3 w - - 0 1")).toBe(false);
    expect(dead("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1")).toBe(false);
    expect(dead("4k3/8/8/8/8/8/8/R3K3 w - - 0 1")).toBe(false);
    expect(dead("4k3/8/8/8/8/8/8/1NB1K3 w - - 0 1")).toBe(false);
    expect(dead("4kb2/8/8/8/8/8/8/2B1KB2 w - - 0 1")).toBe(false);
  });
});
