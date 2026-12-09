import type { TavlaView } from "@magdurlar/shared/games/tavla";
import { msg } from "@/i18n/index.ts";

/** The one line shown (and announced) in the Tavla status region. */
export function tavlaStatus(
  view: TavlaView,
  me: number | null,
  live: boolean,
  nameOf: (seat: number) => string,
): string {
  const t = msg().tavla.status;
  if (view.phase === "matchOver") return t.matchOver;
  if (!live) return t.over;
  if (view.phase === "gameOver") return t.gameOver;
  if (view.phase === "opening") {
    if (me === null) return t.openingRolling;
    const [a, b] = view.openingRolls;
    const mine = view.openingRolls[me] === null || (a !== null && a === b);
    return mine ? t.rollOpening : t.waitOpening;
  }
  if (me === null) {
    return t.spectator(nameOf(view.turn), view.phase === "roll");
  }
  if (view.phase === "move") {
    if (view.turn !== me) return t.opponentPlays;
    if (view.draft?.canConfirm) return t.finishTurn;
    return t.diceLeft(view.draft?.playable ?? view.dice.length);
  }
  if (view.turn === me) return t.yourRoll;
  if (view.lastRoll?.seat !== me) return t.waitRoll;
  return view.lastRoll.blocked ? t.noMoves : t.turnDone;
}

export interface TavlaControls {
  /** The turn controls are shown: the viewer is moving and the server offers transactional turns. */
  turn: boolean;
  undo: boolean;
  confirm: boolean;
}

export function tavlaControls(view: TavlaView, me: number | null, live: boolean, pending: boolean): TavlaControls {
  const draft = view.draft;
  const turn = live && me !== null && view.phase === "move" && view.turn === me && Boolean(draft);
  return {
    turn,
    undo: turn && !pending && (draft?.moves.length ?? 0) > 0,
    confirm: turn && !pending && draft?.canConfirm === true,
  };
}

/** The dice as rolled (four for doubles), each marked once it has been played. */
export function diceDisplay(view: TavlaView): { value: number; used: boolean }[] {
  const roll = view.lastRoll?.dice;
  if (!roll) return view.dice.map((value) => ({ value, used: false }));
  const [a, b] = roll;
  const left = [...view.dice];
  const shown = (a === b ? [a, a, a, a] : [a, b]).map((value) => {
    const i = left.indexOf(value);
    if (i >= 0) left.splice(i, 1);
    return { value, used: i < 0 };
  });
  return shown;
}
