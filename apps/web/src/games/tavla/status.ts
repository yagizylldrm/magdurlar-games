import type { TavlaView } from "@magdurlar/shared/games/tavla";

/** The one line shown (and announced) in the Tavla status region. */
export function tavlaStatus(
  view: TavlaView,
  me: number | null,
  live: boolean,
  nameOf: (seat: number) => string,
): string {
  if (view.phase === "matchOver") return "Maç bitti";
  if (!live) return "Oyun bitti";
  if (view.phase === "gameOver") return "Oyun bitti — Yeni oyun için zar at";
  if (view.phase === "opening") {
    if (me === null) return "Başlangıç zarları atılıyor";
    const [a, b] = view.openingRolls;
    const mine = view.openingRolls[me] === null || (a !== null && a === b);
    return mine ? "Başlangıç zarını at" : "Rakibin başlangıç zarı bekleniyor";
  }
  if (me === null) {
    return `Sıra: ${nameOf(view.turn)} — ${view.phase === "roll" ? "zar atacak" : "oynuyor (onaylanmadı)"}`;
  }
  if (view.phase === "move") {
    if (view.turn !== me) return "Rakip oynuyor — hamleler onaylanmadı";
    if (view.draft?.canConfirm) return "Hamlelerin tamamlandı — Turunu bitir";
    return `Sıra sende — ${view.draft?.playable ?? view.dice.length} zar hakkın kaldı`;
  }
  if (view.turn === me) return "Sıra sende — Zar at";
  if (view.lastRoll?.seat !== me) return "Rakibin zar atması bekleniyor";
  return view.lastRoll.blocked ? "Oynanabilir hamle yok — Sıra geçti" : "Tur tamamlandı — Rakibin sırası";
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
