import type { GameStateMessage } from "@magdurlar/shared";
import type { SoundName } from "./audio.ts";

/**
 * Presentation events derived from two consecutive confirmed projections. They carry public facts only
 * (seats, squares, counts): never a card, tile or hand, so an animation cannot leak hidden information.
 */
export type GameEvent =
  | { type: "turn"; mine: boolean }
  | { type: "deal" }
  | { type: "play"; seat: number | null }
  | { type: "collect"; seat: number | null }
  | { type: "pisti"; seat: number | null }
  | { type: "bid" }
  | { type: "trump" }
  | { type: "trick"; winner: number }
  | { type: "move"; from: string | null; to: string | null }
  | { type: "capture" }
  | { type: "check" }
  | { type: "promote" }
  | { type: "king" }
  | { type: "dice"; seat: number | null }
  | { type: "hit" }
  | { type: "bearoff" }
  | { type: "draw"; seat: number | null }
  | { type: "discard"; seat: number }
  | { type: "meld"; seat: number }
  | { type: "round" }
  | { type: "end"; won: boolean | null };

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === "object" && v !== null ? (v as Rec) : {});
const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const sum = (v: unknown): number => arr(v).reduce<number>((a, b) => a + num(b), 0);
const len = (v: unknown): number => arr(v).length;

/**
 * A transition is animated only when it is exactly the next confirmed version of the same session. The
 * first snapshot, a reconnect sync that skipped versions, a duplicate and a stale message all return false.
 */
export function isCleanTransition(prev: GameStateMessage | null, next: GameStateMessage): boolean {
  return prev !== null && prev.gameSessionId === next.gameSessionId && next.version === prev.version + 1;
}

const countPieces = (board: unknown): number => arr(board).filter((c) => c !== null && c !== undefined).length;
const countKings = (board: unknown): number => arr(board).filter((c) => rec(c).king === true).length;

function pisti(p: Rec, n: Rec, out: GameEvent[]): void {
  if (
    num(n.handNumber) > num(p.handNumber) ||
    (sum(n.handCounts) > sum(p.handCounts) && num(n.stockCount) < num(p.stockCount))
  ) {
    out.push({ type: "deal" });
  }
  const pistiBefore = arr(p.pistis).reduce<number>((a, s) => a + num(rec(s).normal) + num(rec(s).vale), 0);
  const pistiAfter = arr(n.pistis).reduce<number>((a, s) => a + num(rec(s).normal) + num(rec(s).vale), 0);
  const cap = rec(n.lastCapture);
  const seat = typeof cap.seat === "number" ? cap.seat : null;
  if (num(n.tableCount) < num(p.tableCount) || (num(n.tableCount) === 0 && num(p.tableCount) > 0)) {
    out.push(pistiAfter > pistiBefore ? { type: "pisti", seat } : { type: "collect", seat });
  } else if (sum(n.handCounts) < sum(p.handCounts) || num(n.tableCount) > num(p.tableCount)) {
    out.push({ type: "play", seat: null });
  }
}

function batak(p: Rec, n: Rec, out: GameEvent[]): void {
  if (num(n.handNumber) > num(p.handNumber)) out.push({ type: "round" });
  const pa = rec(p.auction);
  const na = rec(n.auction);
  if (n.phase === "bidding" && (na.highestBid !== pa.highestBid || len(na.passed) !== len(pa.passed)))
    out.push({ type: "bid" });
  if (p.trump === null && n.trump !== null) out.push({ type: "trump" });
  const lt = rec(n.lastTrick);
  if (
    n.lastTrick !== null &&
    JSON.stringify(n.lastTrick) !== JSON.stringify(p.lastTrick) &&
    typeof lt.winner === "number"
  ) {
    out.push({ type: "trick", winner: lt.winner });
  } else if (len(n.trick) > len(p.trick)) out.push({ type: "play", seat: null });
}

function satranc(p: Rec, n: Rec, out: GameEvent[]): void {
  const last = rec(n.lastMove);
  const from = typeof last.from === "string" ? last.from : null;
  const to = typeof last.to === "string" ? last.to : null;
  if (len(n.history) <= len(p.history)) return;
  const san = String(rec(arr(n.history).at(-1)).san ?? "");
  out.push({ type: "move", from, to });
  if (countPieces(n.board) < countPieces(p.board)) out.push({ type: "capture" });
  if (san.includes("=")) out.push({ type: "promote" });
  if (n.check === true) out.push({ type: "check" });
}

function dama(p: Rec, n: Rec, out: GameEvent[]): void {
  const last = rec(n.lastMove);
  const path = arr(last.path);
  if (JSON.stringify(n.lastMove) === JSON.stringify(p.lastMove) || path.length < 2) return;
  const sq = (v: unknown) => (typeof v === "number" ? String(v) : null);
  out.push({ type: "move", from: sq(path[0]), to: sq(path.at(-1)) });
  if (len(last.captured) > 0) out.push({ type: "capture" });
  if (countKings(n.board) > countKings(p.board)) out.push({ type: "king" });
}

function tavla(p: Rec, n: Rec, out: GameEvent[]): void {
  // Taking a provisional step back is silent: a checker returning to the bar is not a hit.
  const steps = (v: Rec) => len(rec(v.draft).moves);
  if (p.phase === "move" && n.phase === "move" && p.turn === n.turn && steps(n) < steps(p)) return;
  // Resigning discards unconfirmed moves; the checkers going back are not game events.
  if (typeof n.resignedBy === "number" && typeof p.resignedBy !== "number") return;
  if (p.phase === "move" && n.phase === "gameOver") out.push({ type: "round" });
  const roll = rec(n.lastRoll);
  if (n.lastRoll !== null && JSON.stringify(n.lastRoll) !== JSON.stringify(p.lastRoll)) {
    out.push({ type: "dice", seat: typeof roll.seat === "number" ? roll.seat : null });
  } else if (arr(n.dice).length > 0 && JSON.stringify(n.dice) !== JSON.stringify(p.dice) && p.phase === "roll") {
    out.push({ type: "dice", seat: null });
  }
  if (sum(n.bar) > sum(p.bar)) out.push({ type: "hit" });
  if (sum(n.off) > sum(p.off)) out.push({ type: "bearoff" });
  if (num(n.gameNumber) > num(p.gameNumber)) out.push({ type: "round" });
  if (
    !out.some((e) => e.type === "hit" || e.type === "bearoff" || e.type === "dice") &&
    n.phase === "move" &&
    p.phase === "move"
  ) {
    out.push({ type: "move", from: null, to: null });
  }
}

function okey(p: Rec, n: Rec, out: GameEvent[]): void {
  if (num(n.handNumber) > num(p.handNumber)) {
    out.push({ type: "round" });
    out.push({ type: "deal" });
    return;
  }
  if (num(n.stockCount) < num(p.stockCount))
    out.push({ type: "draw", seat: typeof p.turn === "number" ? p.turn : null });
  const pd = arr(p.discards);
  const nd = arr(n.discards);
  for (let seat = 0; seat < nd.length; seat++) {
    if (len(nd[seat]) > len(pd[seat])) out.push({ type: "discard", seat });
  }
  const pt = len(p.table);
  const nt = len(n.table);
  if (nt > pt || sum(arr(n.table).map((m) => len(rec(m).tiles))) > sum(arr(p.table).map((m) => len(rec(m).tiles)))) {
    out.push({ type: "meld", seat: typeof p.turn === "number" ? p.turn : 0 });
  }
}

/** The seat expected to act in a projection (chess and Dama name a colour), or null. */
export function turnSeat(view: unknown): number | null {
  const v = rec(view);
  if (typeof v.turn === "number") return v.turn;
  if (v.turn === "w") return num(v.white);
  return v.turn === "b" ? 1 - num(v.white) : null;
}

export type TurnTransition = "gained" | "completed" | null;

/** Whether this confirmed step gave the viewer the turn or ended it. Null for anything but a clean +1. */
export function turnTransition(
  prev: GameStateMessage | null,
  next: GameStateMessage,
  mySeat: number | null,
): TurnTransition {
  if (mySeat === null || !prev || !isCleanTransition(prev, next) || next.status !== "ACTIVE") return null;
  const before = turnSeat(prev.view);
  const after = turnSeat(next.view);
  if (before === after) return null;
  if (after === mySeat) return "gained";
  return before === mySeat ? "completed" : null;
}

/**
 * Events for the step from `prev` to `next`, or an empty list when the step is not a clean +1 transition
 * (first snapshot, reconnect gap, duplicate, stale). `mySeat` is the viewer's seat, if any.
 */
export function deriveGameEvents(
  prev: GameStateMessage | null,
  next: GameStateMessage,
  mySeat: number | null,
): GameEvent[] {
  if (!isCleanTransition(prev, next) || prev === null) return [];
  const out: GameEvent[] = [];
  const p = rec(prev.view);
  const n = rec(next.view);
  switch (next.gameId) {
    case "pisti":
      pisti(p, n, out);
      break;
    case "ihaleli-batak":
    case "esli-batak":
      batak(p, n, out);
      break;
    case "satranc":
      satranc(p, n, out);
      break;
    case "dama":
      dama(p, n, out);
      break;
    case "tavla":
      tavla(p, n, out);
      break;
    case "okey":
    case "okey-101":
      okey(p, n, out);
      break;
  }
  if (prev.status === "ACTIVE" && next.status !== "ACTIVE") {
    const winners = next.outcome?.winnerSeats ?? [];
    const draw = winners.length === 0 || winners.length === Object.keys(next.outcome?.scores ?? {}).length;
    out.push({
      type: "end",
      won: mySeat === null || draw || next.status === "ABORTED" ? null : winners.includes(mySeat),
    });
  } else if (mySeat !== null && next.status === "ACTIVE") {
    const before = turnSeat(p);
    const after = turnSeat(n);
    if (after === mySeat && before !== mySeat) out.push({ type: "turn", mine: true });
    else if (after !== null && after !== before) out.push({ type: "turn", mine: false });
  }
  return out;
}

const PRIORITY: Partial<Record<GameEvent["type"], SoundName>> = {
  end: "win",
  pisti: "pisti",
  capture: "capture",
  hit: "capture",
  king: "pisti",
  round: "round",
  collect: "collect",
  trick: "collect",
  dice: "dice",
  bearoff: "move",
  check: "move",
  bid: "play",
  trump: "round",
  meld: "tile",
  discard: "tile",
  draw: "tile",
  move: "move",
  play: "play",
  deal: "deal",
};
const ORDER: GameEvent["type"][] = [
  "end",
  "pisti",
  "king",
  "capture",
  "hit",
  "round",
  "collect",
  "trick",
  "dice",
  "bearoff",
  "trump",
  "meld",
  "bid",
  "discard",
  "draw",
  "check",
  "move",
  "play",
  "deal",
];

/** The single most important sound for a batch of events (no stacking), and whether the turn chime follows. */
export function soundFor(events: readonly GameEvent[]): { main: SoundName | null; turn: boolean } {
  let main: SoundName | null = null;
  for (const type of ORDER) {
    const hit = events.find((e) => e.type === type);
    if (!hit) continue;
    if (hit.type === "end") main = hit.won === false ? "round" : "win";
    else main = PRIORITY[type] ?? null;
    break;
  }
  return { main, turn: events.some((e) => e.type === "turn" && e.mine) };
}
