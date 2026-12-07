import { describe, expect, test } from "bun:test";
import {
  pruneHistory,
  pushHistory,
  type RackLayout,
  reconcileLayout,
  UNDO_LIMIT,
  undoLayout,
} from "../../../src/games/okey/layout.ts";
import { okeyStatus } from "../../../src/games/okey/status.ts";

const layout = (order: number[], groups: number[][] = []): RackLayout => ({ order, groups });
const has = (rack: number[]) => (id: number) => rack.includes(id);

describe("rack undo history", () => {
  test("is bounded and skips repeats", () => {
    let stack: RackLayout[] = [];
    for (let i = 0; i < UNDO_LIMIT + 5; i++) stack = pushHistory(stack, layout([i]));
    expect(stack.length).toBe(UNDO_LIMIT);
    expect(pushHistory(stack, layout([UNDO_LIMIT + 4]))).toEqual(stack);
  });

  test("restores order and groups one edit at a time", () => {
    const rack = [1, 2, 3];
    const stack = [layout([1, 2, 3]), layout([3, 2, 1]), layout([3, 2, 1], [[3, 2]])];
    const first = undoLayout(stack, layout([3, 2, 1]), rack, has(rack));
    expect(first?.layout).toEqual(layout([3, 2, 1], [[3, 2]]));
    const second = undoLayout(first?.stack ?? [], first?.layout as RackLayout, rack, has(rack));
    expect(second?.layout).toEqual(layout([3, 2, 1]));
  });

  test("a drawn tile stays and a departed tile never returns", () => {
    const rack = [2, 3, 9];
    expect(reconcileLayout(layout([3, 1, 2], [[1, 2], [3]]), rack, has(rack))).toEqual(layout([3, 2, 9], [[3]]));
    expect(undoLayout([layout([1, 3, 2])], layout([2, 3, 9]), rack, has(rack))?.layout.order).toEqual([3, 2, 9]);
    // An entry that differs only by a tile that is gone leaves nothing to undo.
    expect(undoLayout([layout([2, 3, 1])], layout([2, 3, 9]), rack, has(rack))).toBeNull();
  });
});

test("a group pruned when its tile left is not restored if the tile comes back", () => {
  const away = [2, 3];
  const pruned = pruneHistory([layout([1, 2, 3], [[1, 2]])], away, has(away));
  const back = [2, 3, 1];
  expect(reconcileLayout(pruned[0] as RackLayout, back, has(back))).toEqual(layout([2, 3, 1]));
});

describe("okey status", () => {
  const base = {
    is101: false,
    phase: "draw" as const,
    mine: true,
    who: "Ayşe",
    canTake: false,
    opened: false,
    selected: 0,
    openTotal: 0 as number | null,
    pairs: 0,
  };
  test("draw, discard, opening and waiting", () => {
    expect(okeyStatus(base).text).toBe("Sıra sende — Desteden taş çek");
    expect(okeyStatus({ ...base, canTake: true }).text).toBe("Sıra sende — Desteden çek ya da yandaki taşı al");
    expect(okeyStatus({ ...base, phase: "discard" })).toMatchObject({
      text: "Sıra sende — Bir taş at ya da bitir",
      detail: "Atmak veya bitirmek için tek bir taş seç.",
    });
    expect(okeyStatus({ ...base, is101: true, phase: "discard", openTotal: 80, selected: 1 }).detail).toBe(
      "Açmak için 21 puan daha gerek.",
    );
    expect(okeyStatus({ ...base, is101: true, phase: "discard", openTotal: 105 }).text).toBe("Açabilirsin: 105 puan");
    expect(okeyStatus({ ...base, is101: true, phase: "discard", openTotal: null, pairs: 5 }).text).toBe(
      "Açabilirsin: 5 çift",
    );
    expect(okeyStatus({ ...base, mine: false })).toMatchObject({ kind: "opponent", text: "Ayşe taş çekiyor" });
  });
});
