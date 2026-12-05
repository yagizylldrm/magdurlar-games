import { describe, expect, test } from "bun:test";
import { isSatrancView, pieceLabel, seatOfColor, squareIndex, squareName } from "@magdurlar/shared/games/satranc";
import { satrancGame, stateFromFen } from "../src/index.ts";

describe("shared satranc helpers", () => {
  test("square names and indices round-trip", () => {
    for (let i = 0; i < 64; i++) expect(squareIndex(squareName(i))).toBe(i);
    expect(squareName(0)).toBe("a1");
    expect(squareName(63)).toBe("h8");
    expect(squareIndex("e4")).toBe(28);
    for (const bad of ["i1", "a9", "a0", "", "e44", "E4"]) expect(squareIndex(bad)).toBe(-1);
  });
  test("labels and seat mapping", () => {
    expect(pieceLabel("N")).toBe("beyaz at");
    expect(pieceLabel("k")).toBe("siyah şah");
    expect(seatOfColor(1, "w")).toBe(1);
    expect(seatOfColor(1, "b")).toBe(0);
  });
  test("the type guard accepts real projections and rejects other shapes", () => {
    const state = stateFromFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    expect(isSatrancView(satrancGame.projectForPlayer(state, 0))).toBe(true);
    expect(isSatrancView(satrancGame.projectForSpectator(state))).toBe(true);
    expect(isSatrancView(null)).toBe(false);
    expect(isSatrancView({ phase: "playing", handCounts: [] })).toBe(false);
    const view = satrancGame.projectForSpectator(state);
    expect(isSatrancView({ ...view, board: view.board.slice(1) })).toBe(false);
    expect(isSatrancView({ ...view, board: [...view.board.slice(1), "X"] })).toBe(false);
  });
});
