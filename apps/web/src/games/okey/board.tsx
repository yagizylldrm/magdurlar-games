import {
  analyzeMeld,
  analyzePair,
  isFalseJoker,
  isWild,
  meldValue,
  OKEY_COLOR_LABELS,
  type Okey101PublicView,
  type Okey101TableMeld,
  type OkeyAnyView,
  type OkeyHandEnd,
  OPEN_MIN_PAIRS,
  OPEN_THRESHOLD,
  openingValue,
  previousSeat,
  type TileFace,
  tileFace,
  tileLabel,
} from "@magdurlar/shared/games/okey";
import { ArrowLeft, ArrowRight, ChevronDown, Undo2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { useFx } from "@/components/game/feedback.tsx";
import { SeatPresence, usePresence } from "@/components/game/presence.tsx";
import { ProgressMeter, ScorePanel } from "@/components/game/score-panel.tsx";
import { TeamMark } from "@/components/game/team-mark.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { useFlip } from "@/lib/use-flip.ts";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import type { BoardProps } from "../common/types.ts";
import { useResetOn } from "../common/use-reset.ts";
import { pruneHistory, pushHistory, type RackLayout, undoLayout } from "./layout.ts";
import { okeyStatus } from "./status.ts";
import { TileBack, TileFaceView, TileStack } from "./tile.tsx";

// ---------------------------------------------------------------------------
// View narrowing
// ---------------------------------------------------------------------------

interface PlayerExtras {
  seat: number;
  rack: number[];
  canTakeDiscard: boolean;
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((n) => typeof n === "number");
}

/** Narrows a server projection to an Okey or 101 Okey view (player or spectator). */
export function isOkeyView(view: unknown): view is OkeyAnyView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  if (v.variant !== "okey" && v.variant !== "okey-101") return false;
  if (typeof v.indicator !== "number" || typeof v.stockCount !== "number" || typeof v.handNumber !== "number") {
    return false;
  }
  if (typeof v.okey !== "object" || v.okey === null) return false;
  if (!Array.isArray(v.discards) || !v.discards.every(isNumberArray) || !isNumberArray(v.rackCounts)) return false;
  if (v.rack !== undefined && !isNumberArray(v.rack)) return false;
  if (v.variant === "okey") return isNumberArray(v.points);
  return Array.isArray(v.table) && Array.isArray(v.opened) && isNumberArray(v.scores) && Array.isArray(v.teams);
}

function playerExtras(view: OkeyAnyView): PlayerExtras | null {
  const v = view as Partial<PlayerExtras>;
  if (typeof v.seat !== "number" || !Array.isArray(v.rack)) return null;
  return { seat: v.seat, rack: v.rack, canTakeDiscard: v.canTakeDiscard === true };
}

function seriesKey(id: number, okey: TileFace): number {
  if (isWild(id, okey)) return 10_000 + id;
  if (isFalseJoker(id)) return 9_000 + id;
  const face = tileFace(id);
  return face ? face.color * 1_000 + face.n * 10 + (id % 26 >= 13 ? 1 : 0) : 8_000 + id;
}

function pairKey(id: number, okey: TileFace): number {
  if (isWild(id, okey)) return 10_000 + id;
  if (isFalseJoker(id)) return 9_000 + id;
  const face = tileFace(id);
  return face ? face.n * 100 + face.color * 10 + (id % 26 >= 13 ? 1 : 0) : 8_000 + id;
}

type GroupKind = "run" | "set" | "pair" | null;

function groupInfo(tiles: readonly number[], okey: TileFace): { kind: GroupKind; value: number } {
  const meld = analyzeMeld(tiles, okey);
  if (meld) return { kind: meld.kind, value: meldValue(meld) };
  if (analyzePair(tiles, okey)) return { kind: "pair", value: 0 };
  return { kind: null, value: 0 };
}

const GROUP_LABEL: Record<Exclude<GroupKind, null>, string> = { run: "Seri", set: "Aynı sayı", pair: "Çift" };
const MELD_LABEL: Record<Okey101TableMeld["kind"], string> = { run: "Seri", set: "Aynı sayı", pairs: "Çift" };
const HOW_LABEL: Record<OkeyHandEnd, string> = { melds: "perlerle", pairs: "çiftlerle", void: "bitirilmeden" };

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

// Tile widths: table pieces follow the shared tile size, rack tiles fill their grid cell.
const PILE_TILE = "w-[var(--play-tile-w)]";
const MELD_TILE = "w-[clamp(1.5rem,5.4vw,2.25rem)]";

type Position = "bottom" | "left" | "top" | "right";
/** Seats clockwise from the viewer: the next player sits on the viewer's left, the previous one on the right. */
const POSITIONS: Record<number, readonly Position[]> = {
  1: ["bottom"],
  2: ["bottom", "top"],
  3: ["bottom", "left", "right"],
  4: ["bottom", "left", "top", "right"],
};

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

/** True below the sm breakpoint; the rack uses it to pick its row count. */
function useNarrowViewport(): boolean {
  const query = "(max-width: 639px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export default function OkeyBoard(props: BoardProps) {
  const view = props.message.view;
  if (!isOkeyView(view)) {
    return <p className="text-secondary">Okey masası yüklenemedi: beklenmeyen oyun durumu.</p>;
  }
  // Local rack order, selection and groups reset per game session and hand (tile ids are reused).
  return <OkeyTable key={`${props.message.gameSessionId}:${view.handNumber}`} {...props} view={view} />;
}

function OkeyTable(props: BoardProps & { view: OkeyAnyView }) {
  const { message, view, nameOf, onAction, pending, connected = true } = props;
  const online = usePresence();
  const drawFx = useFx("draw");
  const discardFx = useFx("discard");
  const meldFx = useFx("meld");
  const dealFx = useFx("deal");
  const rackRef = useRef<HTMLDivElement>(null);
  // Tiles that appeared in the viewer's rack with this confirmed projection (a draw), found by comparing
  // the previous and current rack of this seat only; opponents' tiles are never involved.
  const rackHistory = useRef<{ version: number; before: number[]; after: number[] }>({
    version: -1,
    before: [],
    after: [],
  });
  const extras = message.seat === null ? null : playerExtras(view);
  if (rackHistory.current.version !== message.version) {
    rackHistory.current = { version: message.version, before: rackHistory.current.after, after: extras?.rack ?? [] };
  }
  const freshTiles = new Set(
    drawFx ? rackHistory.current.after.filter((t) => !rackHistory.current.before.includes(t)) : [],
  );
  const okey = view.okey;
  const seatCount = view.rackCounts.length;
  const is101 = view.variant === "okey-101";
  const active = view.phase !== "complete" && message.status === "ACTIVE";
  const activeSeat = view.phase !== "complete" ? view.turn : null;
  const myTurn = extras !== null && active && view.turn === extras.seat;
  const canAct = myTurn && !pending;
  const viewerSeat = extras?.seat ?? 0;

  const prevSeat = extras ? previousSeat(extras.seat, seatCount) : null;
  const prevTop = prevSeat !== null ? view.discards[prevSeat]?.at(-1) : undefined;
  const discardTakeable = extras?.canTakeDiscard && view.phase === "draw" && prevTop !== undefined;

  const [meldOpen, setMeldOpen] = useState(false);
  const [order, setOrder] = useState<number[]>([]);
  const [selectedRaw, setSelected] = useState<number[]>([]);
  const [groupsRaw, setGroups] = useState<number[][]>([]);
  // The side discard the player chose to add to the next group; ignored once that tile is no longer takeable.
  const [includedTile, setIncludedTile] = useState<number | null>(null);
  // Local arrangement history; this component is remounted for every session and hand.
  const [history, setHistory] = useState<RackLayout[]>([]);
  const includeDiscard = discardTakeable === true && prevTop !== undefined && includedTile === prevTop;

  const rack = extras?.rack ?? [];
  const rackSet = new Set(rack);
  // User order for tiles still present, newly received tiles appended.
  const displayOrder = [...order.filter((id) => rackSet.has(id)), ...rack.filter((id) => !order.includes(id))];
  const usable = (id: number) => rackSet.has(id) || (discardTakeable === true && id === prevTop);
  // Forget everything that referred to a tile the moment it leaves, in case it comes back later in the hand.
  useResetOn(`${rack.join()}|${discardTakeable ? prevTop : ""}`, () => {
    setHistory((stack) => pruneHistory(stack, rack, usable));
    setGroups((saved) => saved.filter((g) => g.every(usable)));
    setOrder((saved) => saved.filter((id) => rackSet.has(id)));
  });
  // After a gap in the connection the rack may look unchanged although tiles left and came back (another tab
  // can play this seat), so unsent groups and their history are dropped. The tile order stays.
  const [awayAt, setAwayAt] = useState<number | null>(null);
  if (!connected && awayAt === null) setAwayAt(message.version);
  if (connected && awayAt !== null) {
    setAwayAt(null);
    if (message.version !== awayAt) {
      setHistory([]);
      setGroups([]);
      setSelected([]);
      setIncludedTile(null);
    }
  }
  const groups = groupsRaw.filter((g) => g.length > 0 && g.every(usable));
  const grouped = new Set(groups.flat());
  const selected = selectedRaw.filter((id) => rackSet.has(id) && !grouped.has(id));
  const loose = displayOrder.filter((id) => !grouped.has(id));
  // Okey: two rows of up to 8. 101 (21–22 tiles): two rows of 11, or three rows of 8 on a phone so tiles stay tappable.
  const narrow = useNarrowViewport();
  const rowCount = is101 && narrow ? 3 : 2;
  const rackCols = is101 && !narrow ? 11 : 8;
  const perRow = Math.max(1, Math.ceil(loose.length / rowCount));
  const rows = Array.from({ length: rowCount }, (_, r) => loose.slice(r * perRow, (r + 1) * perRow)).filter(
    (row, r) => row.length > 0 || r < 2,
  );
  const singleSelected = selected.length === 1 ? selected[0] : undefined;

  const opened = is101 && extras ? ((view as Okey101PublicView).opened[extras.seat] ?? null) : null;

  function send(action: Record<string, unknown>) {
    onAction(action);
  }

  function toggle(id: number) {
    setSelected(selected.includes(id) ? selected.filter((t) => t !== id) : [...selected, id]);
  }

  const current: RackLayout = { order: displayOrder, groups };
  const undo = undoLayout(history, current, rack, usable);

  /** Every local edit goes through here, so it can be undone. Nothing here is sent to the server. */
  function edit(next: Partial<RackLayout>) {
    setHistory((stack) => pushHistory(stack, current));
    setOrder(next.order ?? current.order);
    setGroups(next.groups ?? current.groups);
  }

  function applyUndo() {
    if (!undo) return;
    setHistory(undo.stack);
    setOrder(undo.layout.order);
    setGroups(undo.layout.groups);
    setSelected([]);
  }

  function sortBy(key: (id: number, okey: TileFace) => number) {
    edit({ order: [...displayOrder].sort((a, b) => key(a, okey) - key(b, okey)) });
  }

  function move(delta: -1 | 1) {
    if (singleSelected === undefined) return;
    // Swap with the adjacent visible (ungrouped) tile so the visible rack order always changes.
    const at = loose.indexOf(singleSelected);
    const neighbour = loose[at + delta];
    if (at < 0 || neighbour === undefined) return;
    const next = [...displayOrder];
    const from = next.indexOf(singleSelected);
    const to = next.indexOf(neighbour);
    next[from] = neighbour;
    next[to] = singleSelected;
    edit({ order: next });
  }

  function makeGroup() {
    const tiles = [...selected];
    if (includeDiscard && discardTakeable && prevTop !== undefined && !grouped.has(prevTop)) tiles.push(prevTop);
    if (tiles.length === 0) return;
    edit({ groups: [...groups, tiles] });
    setSelected([]);
    setIncludedTile(null);
  }

  const groupsWithDiscard = prevTop !== undefined && groups.some((g) => g.includes(prevTop));
  const allMelds = groups.length > 0 && openingValue(groups, okey) !== null;
  const allPairs = groups.length > 0 && groups.every((g) => analyzePair(g, okey) !== null);
  const openTotal = allMelds ? (openingValue(groups, okey) ?? 0) : null;

  // ----- seat layout -----
  const positions = POSITIONS[Math.min(4, Math.max(1, seatCount))] ?? POSITIONS[4] ?? [];
  const seatAt = new Map<Position, number>();
  for (let seat = 0; seat < seatCount; seat++) {
    const pos = positions[(seat - viewerSeat + seatCount) % seatCount];
    if (pos) seatAt.set(pos, seat);
  }

  function detailLines(seat: number): ReactNode {
    const count = view.rackCounts[seat] ?? 0;
    if (view.variant === "okey") {
      return (
        <>
          <span>{count} taş</span>
          <span className="font-medium text-secondary">{view.points[seat] ?? 0} puan</span>
        </>
      );
    }
    const state = view.opened[seat];
    const team = view.teams[seat];
    return (
      <>
        <span>{count} taş</span>
        <span className="font-medium text-secondary">{view.scores[seat] ?? 0} puan</span>
        <span>{state === "melds" ? "açtı" : state === "pairs" ? "çiftten açtı" : "açmadı"}</span>
        {team !== null && team !== undefined ? <TeamMark team={team} /> : null}
      </>
    );
  }

  function renderSeat(seat: number, pos: Position) {
    const isTurn = activeSeat === seat;
    const count = view.rackCounts[seat] ?? 0;
    const vertical = pos === "left" || pos === "right";
    const backs =
      pos === "bottom" ? null : (
        <span
          aria-hidden="true"
          className={cn("flex max-sm:hidden", vertical ? "flex-col items-center pt-1" : "justify-center pl-2")}
        >
          {Array.from({ length: Math.min(count, 15) }, (_, i) => (
            <TileBack
              // biome-ignore lint/suspicious/noArrayIndexKey: opponent tiles are anonymous
              key={i}
              className={cn(vertical ? "-mt-4 first:mt-0 aspect-[7/5] w-7" : "-ml-3 first:ml-0 w-4 sm:w-5")}
            />
          ))}
        </span>
      );
    return (
      <div className={cn("flex min-w-0 flex-col items-center gap-1 max-sm:w-full", vertical ? "sm:w-28" : "")}>
        {backs}
        <div
          data-testid="seat-info"
          data-seat={seat}
          data-turn={isTurn}
          data-online={online(seat)}
          aria-current={isTurn ? "true" : undefined}
          className={cn(
            "flex w-full min-w-0 max-w-56 items-center gap-2 rounded-lg border bg-surface px-2 py-1.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-0.5 max-sm:overflow-hidden max-sm:text-center",
            vertical && "sm:flex-col sm:gap-1 sm:text-center",
            isTurn ? "border-accent ring-2 ring-accent" : "border-line",
          )}
        >
          <Avatar name={nameOf(seat)} size="sm" className="max-sm:hidden" />
          <span className="w-full min-w-0 flex-1">
            <span className="block truncate text-sm font-medium" title={nameOf(seat)}>
              {nameOf(seat)}
              {seat === extras?.seat ? <span className="font-normal text-muted"> (sen)</span> : null}
            </span>
            <SeatPresence seat={seat} />
            <span
              className={cn(
                "flex flex-wrap gap-x-2 text-[0.7rem] leading-tight text-muted tabular-nums",
                (vertical || true) && "max-sm:justify-center",
                vertical && "justify-center",
              )}
            >
              {seat === view.dealer ? <span>dağıtan</span> : null}
              {detailLines(seat)}
            </span>
            {isTurn ? (
              <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-accent">
                <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                  <path d="M2 1 9 5 2 9Z" className="fill-accent" />
                </svg>
                Sırada
              </span>
            ) : null}
          </span>
        </div>
      </div>
    );
  }

  function renderPile(seat: number) {
    const pile = view.discards[seat] ?? [];
    const top = pile.at(-1);
    const isSide = seat === prevSeat && view.phase === "draw" && extras !== null;
    const topTile =
      top !== undefined ? (
        <span
          key={discardFx?.event.seat === seat ? discardFx.token : 0}
          className={discardFx?.event.seat === seat ? "fx-pop" : undefined}
          id={`discard-top-${seat}`}
          data-tile={top}
          role="img"
          aria-label={`${nameOf(seat)} son attığı: ${tileLabel(top, okey)}`}
        >
          <TileFaceView id={top} okey={okey} className={PILE_TILE} />
        </span>
      ) : (
        <span
          className={cn(
            "flex aspect-[5/7] items-center justify-center rounded-[14%] border border-dashed border-edge text-xs text-muted",
            PILE_TILE,
          )}
        >
          –
        </span>
      );
    return (
      <div
        data-testid="discard-pile"
        data-seat={seat}
        className={cn(
          "flex flex-col items-center gap-0.5 rounded-lg p-1",
          isSide && discardTakeable ? "bg-canvas/50" : "",
        )}
      >
        {!is101 && isSide ? (
          <button
            type="button"
            data-testid="draw-discard"
            aria-label="Yandaki taşı al"
            aria-describedby={`discard-top-${seat}`}
            data-legal={canAct && discardTakeable ? "true" : undefined}
            disabled={!canAct || !discardTakeable}
            onClick={() => send({ type: "draw", from: "discard" })}
            className="play-target -m-1 rounded-lg p-1"
          >
            {topTile}
          </button>
        ) : (
          <span
            className={cn(
              "rounded-md",
              // Not a control in 101 Okey (the tile is taken through the group builder); outline only.
              isSide && discardTakeable && "outline-2 outline-accent outline-offset-2 outline-dashed",
            )}
          >
            {topTile}
          </span>
        )}
        <span className="text-center text-[0.65rem] leading-tight text-muted tabular-nums">
          {isSide && canAct && discardTakeable ? <span className="block font-medium text-accent">Al</span> : null}
          {pile.length}
        </span>
      </div>
    );
  }

  const seatBlock = (pos: Position) => {
    const seat = seatAt.get(pos);
    return seat === undefined ? <div /> : renderSeat(seat, pos);
  };
  const pileBlock = (pos: Position) => {
    const seat = seatAt.get(pos);
    return seat === undefined ? <div /> : renderPile(seat);
  };

  useFlip(rackRef, rows.flat().join());

  const status = useGameStatus(
    props,
    okeyStatus({
      is101,
      phase: active ? (view.phase === "draw" ? "draw" : "discard") : "complete",
      mine: myTurn,
      who: activeSeat === null ? "" : nameOf(activeSeat),
      canTake: Boolean(discardTakeable),
      opened: opened !== null,
      selected: selected.length,
      openTotal: groups.length === 0 ? 0 : openTotal,
      pairs: allPairs && openTotal === null ? groups.length : 0,
    }),
    activeSeat,
  );
  const turn = { message, activeSeat, nameOf };

  const meldPlayers = is101 ? (view as Okey101PublicView) : null;
  // Melds are needed on screen while this player can lay a tile onto one; otherwise they can be folded away on phones.
  const meldsRequired =
    meldPlayers !== null &&
    canAct &&
    meldPlayers.table.some((m) => m.kind !== "pairs") &&
    ((opened !== null && view.phase === "discard") || (view.phase === "draw" && Boolean(discardTakeable)));
  const showMelds = meldsRequired || meldOpen;

  return (
    <div className="flex flex-col gap-3" data-testid="okey-board" data-variant={view.variant}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-sm text-secondary">
          {is101 ? "101 Okey" : "Okey"} · El {view.handNumber}
          {meldPlayers ? `/${meldPlayers.hands}` : ""}
        </p>
      </div>
      {extras ? null : <GameStatus line={status} turn={turn} />}

      {/* The table, seen from above: the viewer at the bottom, play passes to the viewer's left. */}
      <div data-testid="okey-table" className="rounded-2xl border border-line bg-table/70 p-2 shadow-inner sm:p-4">
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-3 sm:gap-y-2">
          <div className="flex min-w-0 flex-col items-center gap-1 max-sm:order-2 max-sm:col-span-2 sm:col-start-2 sm:row-start-1 sm:flex-row sm:items-end sm:justify-center">
            {seatBlock("top")}
            {pileBlock("top")}
          </div>
          <div className="flex min-w-0 flex-col items-center gap-1 max-sm:order-1 max-sm:col-span-2 sm:col-start-1 sm:row-start-2 sm:flex-row sm:gap-3">
            {seatBlock("left")}
            {pileBlock("left")}
          </div>
          <div className="flex min-w-0 flex-col items-center gap-1 max-sm:order-3 max-sm:col-span-2 sm:col-start-3 sm:row-start-2 sm:flex-row-reverse sm:gap-3">
            {seatBlock("right")}
            {pileBlock("right")}
          </div>
          <div className="flex min-w-0 flex-col items-center justify-center gap-1 max-sm:order-4 max-sm:col-span-3 sm:col-start-2 sm:row-start-2">
            <div className="flex items-end justify-center gap-3 py-1">
              <div className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  data-testid="draw-stock"
                  aria-label="Desteden taş çek"
                  data-legal={canAct && view.phase === "draw" ? "true" : undefined}
                  disabled={!canAct || view.phase !== "draw"}
                  onClick={() => send(is101 ? { type: "draw" } : { type: "draw", from: "stock" })}
                  className={cn("play-target -m-1 rounded-lg p-2", drawFx && "fx-bump")}
                >
                  <TileStack count={view.stockCount} className="w-[var(--play-tile-w)]" />
                </button>
                <span className="text-[0.7rem] text-muted tabular-nums">
                  Deste: <span data-testid="stock-count">{view.stockCount}</span>
                </span>
              </div>
              <div className="flex flex-col items-center gap-1" data-testid="indicator" data-tile={view.indicator}>
                <span role="img" aria-label={`Gösterge: ${tileLabel(view.indicator)}`}>
                  <TileFaceView id={view.indicator} okey={okey} className={PILE_TILE} />
                </span>
                <span className="text-[0.7rem] text-muted">Gösterge</span>
              </div>
            </div>
            <p className="flex items-center gap-1.5 text-center text-xs text-secondary" data-testid="okey-label">
              <svg viewBox="0 0 12 12" className="size-3 text-tile-wild" fill="currentColor" aria-hidden="true">
                <path d="m6 .6 1.5 3.4 3.7.3-2.8 2.4.9 3.6L6 8.4 2.7 10.3l.9-3.6L.8 4.3 4.5 4Z" />
              </svg>
              Okey:{" "}
              <span className="font-medium text-accent">
                {OKEY_COLOR_LABELS[okey.color]} {okey.n}
              </span>
            </p>
          </div>
          <div className="flex min-w-0 flex-col items-center gap-1 max-sm:order-5 max-sm:col-span-3 sm:col-start-2 sm:row-start-3 sm:flex-row sm:items-end sm:justify-center">
            {seatBlock("bottom")}
            {pileBlock("bottom")}
          </div>
        </div>
      </div>

      {view.lastHand ? (
        <div
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-secondary"
          data-testid="last-hand"
        >
          <p>
            Son el:{" "}
            {view.lastHand.winner !== null
              ? `${nameOf(view.lastHand.winner)} ${HOW_LABEL[view.lastHand.how]} bitirdi`
              : "bitirilmeden kapandı"}
            {view.lastHand.okeyDiscard ? " (okey atarak)" : ""}
          </p>
          <p className="text-muted">
            {view.lastHand.deltas.map((delta, seat) => `${nameOf(seat)}: ${signed(delta)}`).join(" · ")}
          </p>
        </div>
      ) : null}
      {view.variant === "okey-101" && view.lastPenalty ? (
        <p className="text-sm text-danger" data-testid="last-penalty">
          Ceza: {nameOf(view.lastPenalty.seat)} +101 (
          {view.lastPenalty.reason === "islek" ? "işlek taş attı" : "okey attı"}, {view.lastPenalty.hand}. el)
        </p>
      ) : null}

      {meldPlayers ? (
        <section
          className="rounded-2xl border border-line bg-table/50 p-3 max-sm:order-2"
          aria-label="Masadaki perler"
          data-testid="meld-area"
          data-expanded={showMelds}
        >
          {/* Phones: a disclosure. It is forced open while a meld is needed for the current action (lay-off). */}
          <h3 className="text-sm text-secondary">
            <button
              type="button"
              data-testid="meld-toggle"
              aria-expanded={showMelds}
              aria-controls="meld-list"
              disabled={meldsRequired}
              onClick={() => setMeldOpen(!meldOpen)}
              className="flex min-h-11 w-full items-center justify-between gap-2 text-left max-sm:cursor-pointer sm:pointer-events-none sm:min-h-0"
            >
              <span>
                Masadaki perler <span className="tabular-nums text-muted">({meldPlayers.table.length})</span>
              </span>
              <ChevronDown aria-hidden="true" className={cn("size-4 sm:hidden", showMelds && "rotate-180")} />
            </button>
          </h3>
          <div id="meld-list" className={cn(!showMelds && "max-sm:hidden")}>
            {meldPlayers.table.length === 0 ? (
              <p className="mt-2 flex min-h-16 items-center justify-center rounded-lg border border-dashed border-edge px-3 text-center text-xs text-muted">
                Henüz per indirilmedi. Açan oyuncunun perleri burada görünür.
              </p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {meldPlayers.table.map((meld: Okey101TableMeld, index) => (
                  <li
                    key={meld.id}
                    data-testid="table-meld"
                    data-meld-id={meld.id}
                    className={cn(
                      "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-surface/80 px-2 py-2",
                      meldFx && index === meldPlayers.table.length - 1 && "fx-pop",
                    )}
                  >
                    <span className="flex min-w-24 flex-col text-xs text-secondary">
                      <span className="truncate font-medium" title={nameOf(meld.owner)}>
                        {index + 1}. {nameOf(meld.owner)}
                      </span>
                      <span className="text-muted">{MELD_LABEL[meld.kind]}</span>
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {meld.tiles.map((id) => (
                        <span key={id} data-tile={id} role="img" aria-label={tileLabel(id, okey)}>
                          <TileFaceView id={id} okey={okey} className={MELD_TILE} />
                        </span>
                      ))}
                    </span>
                    {extras ? (
                      <span className="ml-auto flex gap-1">
                        {view.phase === "discard" ? (
                          <Button
                            size="md"
                            variant="secondary"
                            data-testid="layoff"
                            aria-label={`Seçili taşı ${index + 1}. pere işle`}
                            disabled={!canAct || singleSelected === undefined || meld.kind === "pairs"}
                            onClick={() =>
                              singleSelected !== undefined &&
                              send({ type: "layoff", tile: singleSelected, meldId: meld.id })
                            }
                          >
                            İşle
                          </Button>
                        ) : null}
                        {view.phase === "draw" ? (
                          <Button
                            size="md"
                            variant="secondary"
                            data-testid="take-layoff"
                            aria-label={`Yandaki taşı ${index + 1}. pere işle`}
                            disabled={!canAct || !discardTakeable || meld.kind === "pairs"}
                            onClick={() => send({ type: "takeAndLayoff", meldId: meld.id })}
                          >
                            Yandaki taşı işle
                          </Button>
                        ) : null}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}

      {extras ? (
        <section
          className="flex flex-col gap-2 max-sm:order-1"
          aria-label="Istakan"
          onKeyDown={(e) => {
            if (e.key === "Escape") setSelected([]);
            if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              applyUndo();
            }
          }}
        >
          <div className="flex items-center gap-0.5 sm:gap-2">
            <h3 className="mr-auto min-w-0 truncate text-sm text-secondary">Istakan · {rack.length}</h3>
            <Button
              size="md"
              variant="ghost"
              className="px-2.5"
              data-testid="sort-series"
              onClick={() => sortBy(seriesKey)}
            >
              Seri diz
            </Button>
            <Button
              size="md"
              variant="ghost"
              className="px-2.5"
              data-testid="sort-pairs"
              onClick={() => sortBy(pairKey)}
            >
              Çift diz
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Seçili taşı sola taşı"
              disabled={singleSelected === undefined}
              onClick={() => move(-1)}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Seçili taşı sağa taşı"
              disabled={singleSelected === undefined}
              onClick={() => move(1)}
            >
              <ArrowRight aria-hidden="true" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              data-testid="rack-undo"
              aria-label="Son düzenlemeyi geri al"
              disabled={!undo}
              onClick={applyUndo}
            >
              <Undo2 aria-hidden="true" />
            </Button>
          </div>

          {/* Two-row rack: eight slots per row, so a 14/15-tile hand fits a 360 px phone without scrolling. */}
          <div
            ref={rackRef}
            data-testid="rack"
            data-cols={rackCols}
            className={cn(
              "mx-auto flex w-full max-w-[34rem] flex-col gap-1.5 rounded-xl border border-line bg-canvas p-2 shadow-inner sm:p-3",
              myTurn && "border-accent",
              rackCols === 11 && "max-w-[42rem]",
            )}
          >
            {rows.map((row, r) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the two rack rows are positional
                key={r}
                style={{ gridTemplateColumns: `repeat(${rackCols}, minmax(0, 1fr))` }}
                className="grid content-start gap-0 rounded-md border-b-[6px] border-accent-dim/60 bg-table/60 px-1 pt-2 pb-1 sm:gap-1.5"
              >
                {row.map((id) => {
                  const isSelected = selected.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid="rack-tile"
                      data-flip={id}
                      data-tile={id}
                      style={dealFx ? ({ "--i": rows.flat().indexOf(id) } as CSSProperties) : undefined}
                      data-selected={isSelected ? "true" : undefined}
                      aria-pressed={isSelected}
                      aria-label={`${tileLabel(id, okey)} taşı`}
                      onClick={() => toggle(id)}
                      className={cn(
                        "play-target rounded-[14%] p-0.5 motion-safe:transition-transform sm:p-0",
                        isSelected ? "-translate-y-2" : "hover:-translate-y-0.5",
                        dealFx && "fx-deal",
                        freshTiles.has(id) && "fx-pop",
                      )}
                    >
                      <TileFaceView id={id} okey={okey} labelled className="w-full" />
                    </button>
                  );
                })}
                {row.length === 0 ? <span className="aspect-[5/7] w-full" aria-hidden="true" /> : null}
              </div>
            ))}
          </div>

          <GameStatus line={status} turn={turn} />

          <div className="flex flex-wrap items-center justify-center gap-2">
            {myTurn && view.phase === "draw" && is101 ? (
              <Button
                size="md"
                variant="secondary"
                data-testid="take-and-open"
                aria-label="Yandaki taşla aç/indir"
                disabled={!canAct || !discardTakeable || !groupsWithDiscard}
                onClick={() => send({ type: "takeAndOpen", melds: groups })}
              >
                Yandaki taşla aç/indir
              </Button>
            ) : null}
            {view.phase === "discard" ? (
              <>
                <Button
                  size="md"
                  data-testid="discard-selected"
                  aria-label="Seçili taşı at"
                  disabled={!canAct || singleSelected === undefined}
                  onClick={() => singleSelected !== undefined && send({ type: "discard", tile: singleSelected })}
                >
                  Taşı at
                </Button>
                {is101 ? (
                  <>
                    <Button
                      size="md"
                      variant="secondary"
                      data-testid="open"
                      aria-label={openTotal !== null && opened === null ? `Aç · ${openTotal}` : "Aç"}
                      disabled={!canAct || opened !== null || groups.length === 0}
                      onClick={() => send({ type: "open", melds: groups })}
                    >
                      {openTotal !== null && opened === null ? `Aç · ${openTotal}` : "Aç"}
                    </Button>
                    <Button
                      size="md"
                      variant="secondary"
                      data-testid="lay-new"
                      aria-label="Yeni per indir"
                      disabled={!canAct || opened === null || groups.length === 0}
                      onClick={() => send({ type: "layNew", melds: groups })}
                    >
                      Yeni per indir
                    </Button>
                  </>
                ) : null}
                <Button
                  size="md"
                  variant="secondary"
                  data-testid="finish"
                  aria-label="Bitir"
                  className="border-success/70 text-success"
                  disabled={!canAct || singleSelected === undefined}
                  onClick={() => {
                    if (singleSelected === undefined) return;
                    if (is101) {
                      send(
                        groups.length > 0
                          ? { type: "finish", melds: groups, discard: singleSelected }
                          : { type: "finish", discard: singleSelected },
                      );
                    } else {
                      send({ type: "finish", discard: singleSelected, groups });
                    }
                  }}
                >
                  Bitir
                </Button>
              </>
            ) : null}
          </div>

          {active ? (
            <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3" aria-label="Gruplar">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto text-sm text-secondary">Gruplar</h3>
                {is101 && discardTakeable ? (
                  <Button
                    size="md"
                    variant="ghost"
                    data-testid="include-discard"
                    aria-pressed={includeDiscard}
                    aria-label="Yandaki taşı gruba ekle"
                    disabled={groupsWithDiscard}
                    className={includeDiscard ? "bg-table text-accent" : undefined}
                    onClick={() => setIncludedTile(includeDiscard ? null : (prevTop ?? null))}
                  >
                    Yandaki taşı gruba ekle
                  </Button>
                ) : null}
                <Button
                  size="md"
                  variant="secondary"
                  data-testid="make-group"
                  aria-label="Grup yap"
                  disabled={selected.length === 0 && !(includeDiscard && discardTakeable)}
                  onClick={makeGroup}
                >
                  Grup yap
                </Button>
                {selected.length > 0 ? (
                  <Button
                    size="md"
                    variant="ghost"
                    data-testid="clear-selection"
                    onClick={() => {
                      // This button disappears: hand focus back to a tile that was selected.
                      rackRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
                      setSelected([]);
                    }}
                  >
                    Seçimi bırak
                  </Button>
                ) : null}
                <Button
                  size="md"
                  variant="ghost"
                  data-testid="undo-group"
                  aria-label="Son grubu geri al"
                  disabled={groups.length === 0}
                  onClick={() => edit({ groups: groups.slice(0, -1) })}
                >
                  Son grubu geri al
                </Button>
                <Button
                  size="md"
                  variant="ghost"
                  data-testid="clear-groups"
                  aria-label="Grupları temizle"
                  disabled={groups.length === 0}
                  onClick={() => edit({ groups: [] })}
                >
                  Grupları temizle
                </Button>
              </div>
              {groups.length === 0 ? (
                <p className="text-xs text-muted">Taşları seçip “Grup yap” ile per veya çift oluştur.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {groups.map((group, index) => {
                    const info = groupInfo(group, okey);
                    return (
                      <li
                        key={group.join("-")}
                        data-testid="pending-group"
                        className={cn(
                          "fx-pop flex flex-wrap items-center gap-2 rounded-lg border bg-table/60 px-2 py-1.5",
                          info.kind ? "border-line" : "border-danger",
                        )}
                      >
                        <span className="flex flex-wrap gap-1">
                          {group.map((id) => (
                            <span key={id} data-tile={id} role="img" aria-label={tileLabel(id, okey)}>
                              <TileFaceView id={id} okey={okey} className={MELD_TILE} />
                            </span>
                          ))}
                        </span>
                        <span className="text-xs text-secondary">
                          {info.kind ? GROUP_LABEL[info.kind] : "Geçersiz"}
                          {info.kind === "run" || info.kind === "set" ? ` · ${info.value}` : ""}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-9"
                          aria-label={`${index + 1}. grubu kaldır`}
                          onClick={() => edit({ groups: groups.filter((_, i) => i !== index) })}
                        >
                          ✕
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {is101 ? (
                <div className="flex flex-col gap-1.5">
                  <p
                    key={opened === null && openTotal !== null && openTotal >= OPEN_THRESHOLD ? "ok" : "no"}
                    className={cn(
                      "text-sm tabular-nums",
                      opened === null && openTotal !== null && openTotal >= OPEN_THRESHOLD
                        ? "fx-bump font-medium text-success"
                        : "text-secondary",
                    )}
                    data-testid="open-total"
                    data-enough={
                      opened === null && openTotal !== null && openTotal >= OPEN_THRESHOLD ? "true" : undefined
                    }
                  >
                    {opened !== null
                      ? "Açtın: yeni per indirebilir veya taş işleyebilirsin."
                      : openTotal !== null
                        ? `Açılış toplamı: ${openTotal} / ${OPEN_THRESHOLD}${openTotal >= OPEN_THRESHOLD ? " ✓ Açabilirsin" : ""}`
                        : allPairs
                          ? `Çift sayısı: ${groups.length} / ${OPEN_MIN_PAIRS}`
                          : groups.length === 0
                            ? `Açılış toplamı: 0 / ${OPEN_THRESHOLD}`
                            : "Açarken seri/per ile çift karıştırılamaz ya da bir grup geçersiz"}
                  </p>
                  {opened === null ? (
                    allPairs && openTotal === null ? (
                      <ProgressMeter
                        label="Açılış için çift"
                        value={Math.min(groups.length, OPEN_MIN_PAIRS)}
                        max={OPEN_MIN_PAIRS}
                      />
                    ) : (
                      <ProgressMeter
                        label="Açılış toplamı"
                        value={Math.min(openTotal ?? 0, OPEN_THRESHOLD)}
                        max={OPEN_THRESHOLD}
                      />
                    )
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </section>
      ) : null}

      <ScorePanel
        className="max-sm:order-3"
        title="Puan tablosu"
        summary={
          extras
            ? view.variant === "okey"
              ? `Sen ${view.points[extras.seat] ?? 0} puan`
              : `Sen ${view.scores[extras.seat] ?? 0} puan`
            : undefined
        }
      >
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1 font-medium">Oyuncu</th>
              <th className="py-1 text-right font-medium">Taş</th>
              <th className="py-1 text-right font-medium">Puan</th>
            </tr>
          </thead>
          <tbody>
            {view.rackCounts.map((count, seat) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
              <tr key={seat} className="border-t border-line">
                <td className="max-w-40 truncate py-1.5 pr-2" title={nameOf(seat)}>
                  {nameOf(seat)}
                </td>
                <td className="py-1.5 text-right tabular-nums text-secondary">{count}</td>
                <td className="py-1.5 text-right font-medium tabular-nums">
                  {view.variant === "okey" ? (view.points[seat] ?? 0) : (view.scores[seat] ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {view.variant === "okey-101" && view.teamScores ? (
          <p className="mt-3 text-sm tabular-nums text-secondary" data-testid="team-scores">
            {Object.entries(view.teamScores)
              .map(([team, score]) => {
                const members = view.teams.flatMap((t, s) => (t === Number(team) ? [nameOf(s)] : []));
                return `Takım ${Number(team) + 1} (${members.join(", ")}): ${score}`;
              })
              .join(" · ")}
          </p>
        ) : null}
      </ScorePanel>
    </div>
  );
}
