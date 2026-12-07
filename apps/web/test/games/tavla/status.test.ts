import { describe, expect, test } from "bun:test";
import type { TavlaView } from "@magdurlar/shared/games/tavla";
import { diceDisplay, tavlaControls, tavlaStatus } from "../../../src/games/tavla/status.ts";

const view = (patch: Partial<TavlaView> = {}): TavlaView => ({
  seat: 0,
  colors: ["white", "black"],
  points: [],
  bar: [0, 0],
  off: [0, 0],
  phase: "roll",
  turn: 0,
  dice: [],
  lastRoll: null,
  openingRolls: [3, 1],
  legalSteps: [],
  matchPoints: 5,
  score: [0, 0],
  gameNumber: 1,
  lastGame: null,
  resignedBy: null,
  draft: null,
  ...patch,
});

const name = (seat: number) => (seat === 0 ? "Ada" : "Bora");
const status = (patch: Partial<TavlaView>, me: number | null = 0, live = true) =>
  tavlaStatus(view(patch), me, live, name);
const draft = (moves: number, playable: number) => ({
  moves: Array.from({ length: moves }, () => ({ from: 13, to: 10, die: 3, hit: false })),
  playable,
  canConfirm: playable === 0,
});
const rolled = (seat: number, blocked = false) => ({ seat, dice: [3, 1] as [number, number], blocked });

describe("tavla status", () => {
  test("every turn state has its own message", () => {
    expect(status({ phase: "opening", openingRolls: [null, null] })).toBe("Başlangıç zarını at");
    expect(status({ phase: "opening", openingRolls: [3, 3] })).toBe("Başlangıç zarını at");
    expect(status({ phase: "opening", openingRolls: [3, null] })).toBe("Rakibin başlangıç zarı bekleniyor");
    expect(status({})).toBe("Sıra sende — Zar at");
    expect(status({ turn: 1, lastRoll: rolled(0, true) })).toBe("Oynanabilir hamle yok — Sıra geçti");
    expect(status({ turn: 1, lastRoll: rolled(0) })).toBe("Tur tamamlandı — Rakibin sırası");
    expect(status({ turn: 1, lastRoll: rolled(1) })).toBe("Rakibin zar atması bekleniyor");
    expect(status({ turn: 1 })).toBe("Rakibin zar atması bekleniyor");
    expect(status({ phase: "move", dice: [3, 1], draft: draft(0, 2) })).toBe("Sıra sende — 2 zar hakkın kaldı");
    expect(status({ phase: "move", draft: draft(2, 0) })).toBe("Hamlelerin tamamlandı — Turunu bitir");
    expect(status({ phase: "move", turn: 1, draft: draft(1, 1) })).toBe("Rakip oynuyor — hamleler onaylanmadı");
    expect(status({ phase: "gameOver" })).toBe("Oyun bitti — Yeni oyun için zar at");
    expect(status({ phase: "matchOver" })).toBe("Maç bitti");
    expect(status({ phase: "move" }, 0, false)).toBe("Oyun bitti");
    expect(status({}, null)).toBe("Sıra: Ada — zar atacak");
    expect(status({ phase: "move", draft: draft(1, 1) }, null)).toBe("Sıra: Ada — oynuyor (onaylanmadı)");
    expect(status({ phase: "move", dice: [1] })).toBe("Sıra sende — 1 zar hakkın kaldı");
  });

  test("controls follow the draft; nothing is enabled while an action is in flight", () => {
    const controls = (patch: Partial<TavlaView>, me: number | null = 0, pending = false) =>
      tavlaControls(view(patch), me, true, pending);
    const none = { turn: false, undo: false, confirm: false };
    expect(controls({ phase: "move", draft: draft(0, 2) })).toEqual({ turn: true, undo: false, confirm: false });
    expect(controls({ phase: "move", draft: draft(1, 1) })).toEqual({ turn: true, undo: true, confirm: false });
    expect(controls({ phase: "move", draft: draft(2, 0) })).toEqual({ turn: true, undo: true, confirm: true });
    expect(controls({ phase: "move", draft: draft(2, 0) }, 0, true)).toEqual({ ...none, turn: true });
    expect(controls({ phase: "move", turn: 1, draft: draft(2, 0) })).toEqual(none);
    expect(controls({ phase: "move" }, null)).toEqual(none);
    expect(controls({ phase: "roll" })).toEqual(none);
    // An older API sends no draft: no new controls.
    expect(controls({ phase: "move", draft: undefined })).toEqual(none);
  });

  test("the rolled dice stay listed with the used ones marked", () => {
    const shown = (dice: [number, number], left: number[]) =>
      diceDisplay(view({ phase: "move", dice: left, lastRoll: { seat: 0, dice, blocked: false } })).map(
        (d) => `${d.value}${d.used ? "x" : ""}`,
      );
    expect(shown([3, 1], [3, 1])).toEqual(["3", "1"]);
    expect(shown([3, 1], [1])).toEqual(["3x", "1"]);
    expect(shown([3, 1], [])).toEqual(["3x", "1x"]);
    expect(shown([2, 2], [2, 2, 2, 2])).toEqual(["2", "2", "2", "2"]);
    expect(shown([2, 2], [2])).toEqual(["2", "2x", "2x", "2x"]);
  });
});
