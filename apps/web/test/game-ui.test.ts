import { describe, expect, test } from "bun:test";
import { progressPercent, rankScores, readiness } from "../src/lib/game-ui.ts";

describe("progressPercent", () => {
  test("clamps and guards", () => {
    expect(progressPercent(50, 100)).toBe(50);
    expect(progressPercent(150, 100)).toBe(100);
    expect(progressPercent(-5, 100)).toBe(0);
    expect(progressPercent(5, 0)).toBe(0);
    expect(progressPercent(Number.NaN, 10)).toBe(0);
  });
});

describe("rankScores", () => {
  test("winners first, then best score; ties share a rank", () => {
    const rows = rankScores({ 0: 40, 1: 90, 2: 40, 3: 10 }, [1]);
    expect(rows.map((r) => [r.seat, r.rank, r.winner])).toEqual([
      [1, 1, true],
      [0, 2, false],
      [2, 2, false],
      [3, 4, false],
    ]);
  });
  test("101 Okey counts penalty points: the lowest total wins and is listed first", () => {
    const rows = rankScores({ 0: 199, 1: 202, 2: 104, 3: 16 }, [3], { lowerWins: true });
    expect(rows.map((r) => [r.seat, r.rank, r.winner])).toEqual([
      [3, 1, true],
      [2, 2, false],
      [0, 3, false],
      [1, 4, false],
    ]);
  });
  test("team games carry no rank numbers and list the winning team first", () => {
    const rows = rankScores({ 0: 10, 1: 50, 2: 20, 3: 30 }, [1, 3], { teams: true });
    expect(rows.map((r) => [r.seat, r.rank, r.winner])).toEqual([
      [1, null, true],
      [3, null, true],
      [2, null, false],
      [0, null, false],
    ]);
  });
  test("a draw has several winners and no scores is empty", () => {
    expect(rankScores({ 0: 5, 1: 5 }, [0, 1]).every((r) => r.winner)).toBe(true);
    expect(rankScores({}, [])).toEqual([]);
  });
});

describe("readiness", () => {
  test("counts ready members", () => {
    expect(readiness({ members: [{ ready: true }, { ready: false }, { ready: true }] as never })).toEqual({
      ready: 2,
      total: 3,
    });
  });
});
