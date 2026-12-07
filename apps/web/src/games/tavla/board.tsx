import {
  absolutePoint,
  isTavlaView,
  relativePoint,
  TAVLA_CHECKERS,
  type TavlaFrom,
  type TavlaStep,
  type TavlaView,
  tavlaPlaceLabel,
} from "@magdurlar/shared/games/tavla";
import { RotateCcw, Undo2 } from "lucide-react";
import { type Ref, useEffect, useRef, useState } from "react";
import { useFx, useFxToken } from "@/components/game/feedback.tsx";
import { ScorePanel } from "@/components/game/score-panel.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";
import { PlayerPlate } from "../satranc/player-plate.tsx";
import { diceDisplay, tavlaControls, tavlaStatus } from "./status.ts";

const COLOR_NAME = ["beyaz", "siyah"] as const;
/** Relative points (from the viewer's bear-off edge) drawn left to right: far row, then near row. */
const FAR_ROW = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
const NEAR_ROW = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const MAX_DRAWN = 5;

function colorName(seat: number): string {
  return COLOR_NAME[seat === 1 ? 1 : 0];
}

/** Seat expected to act now, for the turn indicator. */
function activeSeat(view: TavlaView): number | null {
  if (view.phase === "roll" || view.phase === "move") return view.turn;
  if (view.phase === "opening") {
    const [a, b] = view.openingRolls;
    if (a !== null && b === null) return 1;
    if (a === null && b !== null) return 0;
  }
  return null;
}

function canRoll(view: TavlaView, me: number | null): boolean {
  if (me === null) return false;
  switch (view.phase) {
    case "roll":
      return view.turn === me;
    case "opening": {
      const [a, b] = view.openingRolls;
      return view.openingRolls[me] === null || (a !== null && a === b);
    }
    case "gameOver":
      return true;
    default:
      return false;
  }
}

/** Board artwork colours. Fixed (not theme tokens) so checker contrast never depends on the theme. */
const TAVLA_VARS = {
  "--tv-frame": "#2b3d50",
  "--tv-felt": "#17222e",
  "--tv-point-a": "#6b8fae",
  "--tv-point-b": "#3a5670",
  "--tv-bar": "#22313f",
} as React.CSSProperties;

/** A checker: a turned disc with a rim and a recessed ring. `badge` shows the stack size on the top checker. */
function Checker({ seat, badge }: { seat: number; badge?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex aspect-square w-[88%] shrink-0 items-center justify-center rounded-full border-2",
        seat === 0
          ? "border-paper-edge bg-[radial-gradient(circle_at_35%_30%,#ffffff_0%,#f7f0e1_45%,#cdbf9d_100%)] shadow-[0_2px_3px_rgba(0,0,0,0.55)]"
          : "border-[#c9d3dd] bg-[radial-gradient(circle_at_35%_30%,#5d6a77_0%,#222b34_50%,#0b1015_100%)] shadow-[0_2px_3px_rgba(0,0,0,0.6)]",
      )}
    >
      <span
        className={cn(
          "absolute inset-[22%] rounded-full border",
          seat === 0 ? "border-paper-edge/80" : "border-[#c9d3dd]/60",
        )}
      />
      {badge !== undefined ? (
        <span
          className={cn(
            "relative text-[0.65rem] font-bold leading-none tabular-nums sm:text-sm",
            seat === 0 ? "text-ink" : "text-paper",
          )}
        >
          {badge}
        </span>
      ) : null}
    </span>
  );
}

function Stack({ seat, count, reverse }: { seat: number; count: number; reverse: boolean }) {
  const drawn = Math.min(count, MAX_DRAWN);
  return (
    <span className={cn("relative z-10 flex w-full items-center", reverse ? "flex-col-reverse" : "flex-col")}>
      {Array.from({ length: drawn }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: checkers in a stack are interchangeable
        <Checker key={i} seat={seat} badge={count > MAX_DRAWN && i === drawn - 1 ? count : undefined} />
      ))}
    </span>
  );
}

/** Borne-off checkers drawn as flat slabs, so fifteen of them still fit a narrow tray. */
function OffStack({ seat, count, fromBottom }: { seat: number; count: number; fromBottom: boolean }) {
  return (
    <span className={cn("flex w-[80%] gap-px", fromBottom ? "flex-col-reverse" : "flex-col")} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: borne-off checkers are interchangeable
          key={i}
          className={cn(
            "h-1.5 rounded-sm border sm:h-2",
            seat === 0 ? "border-paper-edge bg-paper" : "border-[#c9d3dd] bg-[#1b232b]",
          )}
        />
      ))}
    </span>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[24, 24]],
  2: [
    [14, 14],
    [34, 34],
  ],
  3: [
    [14, 14],
    [24, 24],
    [34, 34],
  ],
  4: [
    [14, 14],
    [34, 14],
    [14, 34],
    [34, 34],
  ],
  5: [
    [14, 14],
    [34, 14],
    [24, 24],
    [14, 34],
    [34, 34],
  ],
  6: [
    [14, 13],
    [34, 13],
    [14, 24],
    [34, 24],
    [14, 35],
    [34, 35],
  ],
};

/** `used` marks a die already played; `past` only dims the dice of an earlier roll. */
function Die({
  value,
  used = false,
  past = false,
  className,
}: {
  value: number;
  used?: boolean;
  past?: boolean;
  className?: string;
}) {
  // The faces always come from the server projection; the roll only plays while the real values settle.
  const rolling = useFx("dice");
  return (
    <svg
      viewBox="0 0 48 48"
      role="img"
      aria-label={used ? `Zar: ${value}, kullanıldı` : `Zar: ${value}`}
      data-used={used ? "true" : undefined}
      className={cn(
        "size-12 shrink-0 drop-shadow-[0_3px_3px_rgba(0,0,0,0.5)] sm:size-14",
        (used || past) && "opacity-45",
        !used && !past && rolling && "fx-roll",
        className,
      )}
      data-testid="tavla-die"
      data-die={value}
    >
      <rect x="2" y="2" width="44" height="44" rx="9" fill="#f7f0e1" stroke="#a89c80" strokeWidth="2" />
      <rect
        x="5"
        y="5"
        width="38"
        height="38"
        rx="6"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.6"
        strokeWidth="1"
      />
      {(PIPS[value] ?? []).map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={3.8} fill="#0d1612" />
      ))}
    </svg>
  );
}

function pips(view: TavlaView, seat: number): number {
  let total = (view.bar[seat] ?? 0) * 25;
  view.points.forEach((pt, i) => {
    if (pt.owner === seat) total += pt.count * relativePoint(seat, i + 1);
  });
  return total;
}

/** Tavla's own wording with the shared connection, absent-player and finished-turn notes beside it. */
function TurnStatus({
  board,
  text,
  needsMe,
  activeSeat,
  headlineRef,
}: {
  board: BoardProps;
  text: string;
  needsMe: boolean;
  activeSeat: number | null;
  headlineRef: Ref<HTMLParagraphElement>;
}) {
  const line = useGameStatus({ ...board, sending: false }, { kind: needsMe ? "mine" : "opponent", text }, activeSeat);
  return (
    <GameStatus
      line={line}
      headline={text}
      headlineTestId="tavla-status"
      headlineRef={headlineRef}
      className="short-land:py-1"
    />
  );
}

export default function TavlaBoard({ message, nameOf, onAction, pending, sending, connected }: BoardProps) {
  const [selected, setSelected] = useState<TavlaFrom | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const stepList = useRef<HTMLDivElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const statusRegion = useRef<HTMLParagraphElement>(null);
  const tookBack = useRef(false);
  // After a move from the list, keep keyboard users in the list: focus its first step once the new projection arrives.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once per projection
  useEffect(() => {
    // Firefox leaves focus on a button that disabled itself, where the others move it to the body.
    const active = document.activeElement;
    const lost = !active || active === document.body || !active.isConnected || active.matches(":disabled");
    const wasTakingBack = tookBack.current;
    tookBack.current = false;
    if (!lost || !(listOpen || wasTakingBack)) return;
    // With no step left to list, focus goes to "Geri al" (or the status line when that is disabled), never to
    // the irreversible "Turu bitir".
    const step = wasTakingBack ? null : stepList.current?.querySelector<HTMLElement>('[data-testid="tavla-step"]');
    const undo = undoButton.current?.disabled ? null : undoButton.current;
    (step ?? undo ?? statusRegion.current)?.focus();
  }, [message.version]);
  // A new projection or a lost connection invalidates any half-made selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only on a new version or connection change
  useEffect(() => {
    setSelected(null);
    setConfirmResign(false);
  }, [message.version, message.gameSessionId, connected]);

  // Effects follow confirmed transitions only: points whose count or owner changed between the previous
  // and the current projection pulse once; hits and bear-offs flash the bar and the tray.
  const fxToken = useFxToken();
  const hitFx = useFx("hit");
  const offFx = useFx("bearoff");
  const pointsNow = isTavlaView(message.view) ? message.view.points : null;
  const history = useRef<{ version: number; before: typeof pointsNow; after: typeof pointsNow }>({
    version: -1,
    before: null,
    after: null,
  });
  if (history.current.version !== message.version) {
    history.current = { version: message.version, before: history.current.after, after: pointsNow };
  }
  const changed = new Set<number>();
  if (fxToken !== null && history.current.before && history.current.after) {
    history.current.after.forEach((p, i) => {
      const was = history.current.before?.[i];
      if (!was || was.count !== p.count || was.owner !== p.owner) changed.add(i + 1);
    });
  }

  const view = message.view;
  if (!isTavlaView(view)) return <p className="text-secondary">Tavla masası yüklenemedi.</p>;

  const me = message.seat;
  const live = message.status === "ACTIVE";
  const orientation = me ?? 0;
  const myTurnToMove = live && me !== null && view.phase === "move" && view.turn === me;
  const myMove = myTurnToMove && !pending;
  const steps: TavlaStep[] = myMove ? view.legalSteps : [];
  const sources = new Set<TavlaFrom>(steps.map((s) => s.from));
  const targets = new Map<number | "off", TavlaStep>();
  for (const s of steps) {
    if (s.from !== selected) continue;
    const known = targets.get(s.to);
    // Several dice can bear off the same checker: use the smallest, keeping larger dice for later.
    if (!known || s.die < known.die) targets.set(s.to, s);
  }

  const clickPlace = (place: TavlaFrom | "off") => {
    if (place !== "bar") {
      const step = targets.get(place);
      if (step) {
        onAction({ type: "move", from: step.from, to: step.to, die: step.die });
        setSelected(null);
        return;
      }
    }
    if (place !== "off" && sources.has(place)) setSelected(selected === place ? null : place);
  };

  const pointCell = (relative: number, far: boolean) => {
    const point = absolutePoint(orientation, relative);
    const pt = view.points[point - 1] ?? { owner: null, count: 0 };
    const isSource = sources.has(point);
    const isTarget = targets.has(point);
    const isSelected = selected === point;
    const owner = pt.owner === null ? "boş" : `${pt.count} ${colorName(pt.owner)} pul`;
    const hint = isSelected ? ", seçili" : isTarget ? ", buraya oyna" : isSource ? ", seçilebilir" : "";
    const col = far ? FAR_ROW.indexOf(relative) : NEAR_ROW.indexOf(relative);
    const gridColumn = col < 6 ? col + 1 : col + 2;
    return (
      <button
        key={point}
        type="button"
        style={{ gridColumn, gridRow: far ? 2 : 3 }}
        className={cn(
          "play-target relative flex h-[40cqw] min-w-0 items-center rounded-sm py-0.5 disabled:cursor-default disabled:opacity-100",
          changed.has(point) && "fx-ring",
          far ? "flex-col justify-start" : "flex-col-reverse justify-start",
        )}
        disabled={!(isSource || isTarget)}
        onClick={() => clickPlace(point)}
        aria-label={`${point}. hane: ${owner}${hint}`}
        aria-pressed={isSource ? isSelected : undefined}
        data-testid="tavla-point"
        data-point={point}
        data-owner={pt.owner ?? ""}
        data-count={pt.count}
        data-source={isSource ? "true" : undefined}
        data-target={isTarget ? "true" : undefined}
        data-legal={isSource || isTarget ? "true" : undefined}
        data-selected={isSelected ? "true" : undefined}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-[6%] h-[92%]",
            far
              ? "top-0 [clip-path:polygon(0_0,100%_0,50%_100%)]"
              : "bottom-0 [clip-path:polygon(50%_0,0_100%,100%_100%)]",
            isTarget
              ? "bg-success"
              : isSelected
                ? "bg-accent"
                : relative % 2 === 0
                  ? "bg-(--tv-point-a)"
                  : "bg-(--tv-point-b)",
          )}
        />
        {pt.owner !== null && pt.count > 0 ? <Stack seat={pt.owner} count={pt.count} reverse={!far} /> : null}
      </button>
    );
  };

  const numberCell = (relative: number, far: boolean) => {
    const col = far ? FAR_ROW.indexOf(relative) : NEAR_ROW.indexOf(relative);
    return (
      <span
        key={`n${relative}`}
        aria-hidden="true"
        style={{ gridColumn: col < 6 ? col + 1 : col + 2, gridRow: far ? 1 : 4 }}
        className="text-center text-[0.6rem] leading-4 text-muted sm:text-xs"
      >
        {absolutePoint(orientation, relative)}
      </span>
    );
  };

  const barSource = sources.has("bar");
  const offTarget = targets.has("off");
  const viewerSeat = me ?? 0;
  const opponent = 1 - viewerSeat;
  const barMine = view.bar[viewerSeat] ?? 0;
  const barTheirs = view.bar[opponent] ?? 0;
  const offMine = view.off[viewerSeat] ?? 0;
  const offTheirs = view.off[opponent] ?? 0;
  const [o0, o1] = view.openingRolls;
  const openingTie = o0 !== null && o0 === o1;
  const turnSeat = live ? activeSeat(view) : null;
  const controls = tavlaControls(view, me, live, pending);
  const draftMoves = view.phase === "move" ? (view.draft?.moves ?? []) : [];
  const needsMe = live && me !== null && (controls.confirm || controls.turn || canRoll(view, me));
  const takeBack = (type: "undo" | "reset") => {
    tookBack.current = true;
    setSelected(null);
    onAction({ type });
  };

  const rollLabel =
    view.phase === "opening" ? "Başlangıç zarı at" : view.phase === "gameOver" ? "Yeni oyun için zar at" : "Zar at";

  const plate = (seat: number) => (
    <PlayerPlate
      name={nameOf(seat)}
      seat={seat}
      isSelf={seat === me}
      isTurn={turnSeat === seat}
      swatch={
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              "inline-block size-3 rounded-full border border-paper-edge",
              seat === 0 ? "bg-paper" : "bg-ink",
            )}
          />
          {seat === 0 ? "Beyaz" : "Siyah"}
        </span>
      }
      detail={<span className="tabular-nums">{pips(view, seat)} pip</span>}
      trailing={
        <span className="pl-2 text-right" title="Maç puanı">
          <span className="sr-only">Maç puanı: </span>
          <span className="text-lg font-semibold tabular-nums">{view.score[seat] ?? 0}</span>
        </span>
      }
    />
  );

  const stepLabel = (s: TavlaStep) =>
    `${tavlaPlaceLabel(s.from)}${s.from === "bar" ? "" : "den"} ${tavlaPlaceLabel(s.to)}${s.to === "off" ? "" : "ye"}, ${s.die} zarı ile`;
  // The list stays mounted while a move is in flight (buttons disabled), so keyboard focus and the open state survive.
  const listed = myTurnToMove ? view.legalSteps : [];
  const uniqueSteps = listed.filter(
    (s, i) => listed.findIndex((o) => o.from === s.from && o.to === s.to && o.die === s.die) === i,
  );

  return (
    <div
      className="grid min-w-0 gap-3 short-land:grid-cols-[minmax(0,1fr)_17rem] short-land:items-start short-land:gap-x-3 short-land:gap-y-2 lg:grid-cols-[minmax(0,1fr)_17rem] lg:grid-rows-[auto_auto_auto_auto_1fr] lg:items-start lg:gap-x-4 lg:gap-y-2"
      data-testid="tavla-board"
      data-phase={view.phase}
      data-version={message.version}
      data-turn={view.turn}
    >
      <div className="flex min-w-0 flex-col gap-2 short-land:contents lg:contents">
        <div className="short-land:col-start-2 short-land:row-start-2 lg:col-start-2 lg:row-start-2">
          {plate(opponent)}
        </div>

        <fieldset
          className="mx-auto w-full min-w-0 max-w-[min(100%,calc((100svh-17rem)*1.7))] short-land:col-start-1 short-land:row-span-6 short-land:row-start-1 lg:col-start-1 lg:row-span-5 lg:row-start-1 short-land:max-w-[min(100%,calc((100svh-5rem)*1.7))] max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none rounded-xl bg-(--tv-frame) p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)] sm:p-1.5"
          style={TAVLA_VARS}
        >
          <legend className="sr-only">Tavla tahtası</legend>
          <div className="@container">
            <div className="grid grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.4fr)_repeat(6,minmax(0,1fr))_minmax(0,2fr)] grid-rows-[auto_auto_auto_auto] gap-x-px rounded-md bg-(--tv-felt) px-0.5">
              {FAR_ROW.map((rel) => numberCell(rel, true))}
              {FAR_ROW.map((rel) => pointCell(rel, true))}
              {NEAR_ROW.map((rel) => pointCell(rel, false))}
              {NEAR_ROW.map((rel) => numberCell(rel, false))}

              <button
                type="button"
                style={{ gridColumn: 7, gridRow: "2 / 4" }}
                className={cn(
                  "play-target mx-px flex min-w-0 flex-col items-center justify-between rounded-sm bg-(--tv-bar) py-1 disabled:cursor-default disabled:opacity-100",
                  hitFx && "fx-ring",
                )}
                disabled={!barSource}
                onClick={() => clickPlace("bar")}
                aria-label={`Kırık pullar: ${colorName(0)} ${view.bar[0]}, ${colorName(1)} ${view.bar[1]}${barSource ? (selected === "bar" ? ", seçili" : ", seçilebilir") : ""}`}
                aria-pressed={barSource ? selected === "bar" : undefined}
                data-testid="tavla-bar"
                data-white={view.bar[0]}
                data-black={view.bar[1]}
                data-source={barSource ? "true" : undefined}
                data-legal={barSource ? "true" : undefined}
                data-selected={selected === "bar" ? "true" : undefined}
              >
                <span className="flex w-full flex-col items-center justify-end">
                  {barTheirs > 0 ? <Stack seat={opponent} count={barTheirs} reverse={true} /> : null}
                </span>
                <span
                  aria-hidden="true"
                  className="py-1 text-[0.55rem] font-medium tracking-widest text-muted uppercase [writing-mode:vertical-rl] sm:text-[0.65rem]"
                >
                  Kırık
                </span>
                <span className="flex w-full flex-col items-center justify-start">
                  {barMine > 0 ? <Stack seat={viewerSeat} count={barMine} reverse={false} /> : null}
                </span>
              </button>

              <button
                type="button"
                style={{ gridColumn: 14, gridRow: "2 / 4" }}
                className={cn(
                  "play-target ml-0.5 flex min-w-0 flex-col items-center justify-between rounded-sm py-1 disabled:cursor-default disabled:opacity-100",
                  offTarget ? "bg-success/35" : "bg-(--tv-bar)",
                  offFx && "fx-ring",
                )}
                disabled={!offTarget}
                onClick={() => clickPlace("off")}
                aria-label={`Toplanan pullar: ${colorName(0)} ${view.off[0]}, ${colorName(1)} ${view.off[1]}${offTarget ? ", pulu topla" : ""}`}
                data-testid="tavla-off"
                data-white={view.off[0]}
                data-black={view.off[1]}
                data-target={offTarget ? "true" : undefined}
                data-legal={offTarget ? "true" : undefined}
              >
                <span className="flex w-full flex-col items-center gap-0.5">
                  <span className="text-[0.6rem] tabular-nums text-secondary sm:text-xs">
                    {offTheirs}/{TAVLA_CHECKERS}
                  </span>
                  <OffStack seat={opponent} count={offTheirs} fromBottom={false} />
                </span>
                <span
                  aria-hidden="true"
                  className="py-1 text-[0.55rem] font-medium tracking-widest text-muted uppercase [writing-mode:vertical-rl] sm:text-[0.65rem]"
                >
                  Toplama
                </span>
                <span className="flex w-full flex-col-reverse items-center gap-0.5">
                  <span className="text-[0.6rem] tabular-nums text-fg sm:text-xs">
                    {offMine}/{TAVLA_CHECKERS}
                  </span>
                  <OffStack seat={viewerSeat} count={offMine} fromBottom={true} />
                </span>
              </button>
            </div>
          </div>
        </fieldset>

        <div className="short-land:col-start-2 short-land:row-start-3 lg:col-start-2 lg:row-start-3">
          {plate(viewerSeat)}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 short-land:col-start-2 short-land:row-start-1 short-land:gap-y-1 lg:col-start-2 lg:row-start-1">
          <TurnStatus
            board={{ message, nameOf, onAction, pending, sending, connected }}
            text={tavlaStatus(view, me, live, nameOf)}
            needsMe={needsMe}
            activeSeat={turnSeat}
            headlineRef={statusRegion}
          />
          {view.phase === "move" ? (
            <div
              className="flex min-h-16 flex-wrap items-center gap-2.5 rounded-lg bg-surface px-3 py-2 max-sm:min-h-12 max-sm:gap-1.5 max-sm:py-1 short-land:min-h-12 short-land:gap-1.5 short-land:py-1"
              data-testid="tavla-dice"
            >
              <span className="sr-only">Bu turun zarları:</span>
              {diceDisplay(view).map((d, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: dice with equal values are interchangeable
                <Die key={i} value={d.value} used={d.used} className="max-sm:size-10 short-land:size-9" />
              ))}
            </div>
          ) : null}
          {view.phase === "opening" || (view.phase === "roll" && view.lastRoll === null) ? (
            <p className="text-sm text-secondary" data-testid="tavla-opening">
              Başlangıç zarları: {nameOf(0)} {o0 ?? "–"} · {nameOf(1)} {o1 ?? "–"}
              {openingTie ? " · Berabere, yeniden atılacak." : ""}
              {view.phase === "roll" ? ` · ${nameOf(view.turn)} başlıyor.` : ""}
            </p>
          ) : null}
          {view.lastRoll && view.phase !== "move" && view.phase !== "opening" ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-secondary" data-testid="tavla-last-roll">
              {nameOf(view.lastRoll.seat)} attı:{" "}
              <span className="flex gap-1.5">
                <Die value={view.lastRoll.dice[0]} past className="size-9 sm:size-10" />
                <Die value={view.lastRoll.dice[1]} past className="size-9 sm:size-10" />
              </span>
              {view.lastRoll.blocked ? <span>Oynanacak hamle kalmadı; sıra geçti.</span> : null}
            </p>
          ) : null}
          {view.lastGame && view.phase !== "move" ? (
            <p className="text-sm text-accent" data-testid="tavla-last-game">
              {nameOf(view.lastGame.winner)} oyunu kazandı{view.lastGame.mars ? " (mars)" : ""}: +{view.lastGame.points}{" "}
              puan.
            </p>
          ) : null}
          {view.phase === "matchOver" ? (
            <p className="text-sm font-medium text-accent" data-testid="tavla-match-over">
              {view.resignedBy !== null
                ? `${nameOf(view.resignedBy)} teslim oldu; maçı ${nameOf(1 - view.resignedBy)} kazandı.`
                : `Maçı ${nameOf(view.score[0] >= view.matchPoints ? 0 : 1)} kazandı.`}
            </p>
          ) : null}
          {controls.turn ? (
            <fieldset className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:gap-1 lg:[&_button]:px-2.5 lg:[&_svg]:hidden max-sm:gap-1 max-sm:[&_button]:px-2.5 max-sm:[&_button]:text-sm max-sm:[&_svg]:hidden short-land:gap-1 short-land:[&_button]:px-2.5 short-land:[&_button]:text-sm short-land:[&_svg]:hidden">
              <legend className="sr-only">Tur kontrolleri</legend>
              <Button
                ref={undoButton}
                variant="secondary"
                onClick={() => takeBack("undo")}
                disabled={!controls.undo}
                data-testid="tavla-undo"
              >
                <Undo2 aria-hidden="true" className="size-4" />
                Geri al
              </Button>
              <Button
                variant="ghost"
                onClick={() => takeBack("reset")}
                disabled={!controls.undo}
                data-testid="tavla-reset"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                Baştan al
              </Button>
              <Button
                size="lg"
                className="ml-auto min-w-32 max-sm:min-w-0 short-land:min-w-0 lg:min-w-0"
                onClick={() => onAction({ type: "confirm" })}
                disabled={!controls.confirm}
                data-testid="tavla-confirm"
              >
                Turu bitir
              </Button>
            </fieldset>
          ) : me !== null && live ? (
            <Button
              size="lg"
              className="ml-auto min-w-32"
              onClick={() => onAction({ type: "roll" })}
              disabled={!canRoll(view, me) || pending}
              data-testid="tavla-roll"
              aria-label={rollLabel}
            >
              {rollLabel}
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary short-land:col-start-2 short-land:row-start-4 lg:col-start-2 lg:row-start-4">
          <span
            className={cn(
              "rounded-full px-3 py-1 font-medium has-[[data-testid=turn-indicator]:empty]:hidden",
              me !== null && live && turnSeat === me ? "bg-accent text-canvas" : "bg-surface text-secondary",
            )}
          >
            <TurnIndicator message={message} activeSeat={turnSeat} nameOf={nameOf} announce={false} />
          </span>
          {sending ? <span data-testid="tavla-sending">Gönderiliyor…</span> : null}
          {me !== null && live && selected !== null ? (
            <span>Seçili: {tavlaPlaceLabel(selected)}. Yeşil haneye dokunun.</span>
          ) : me !== null && live && myMove && view.legalSteps.length > 0 ? (
            <span>Oynatmak istediğiniz pulu seçin.</span>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3 short-land:col-start-2 short-land:row-start-5 lg:col-start-2 lg:row-start-5">
        {draftMoves.length > 0 ? (
          <section className="rounded-lg bg-surface px-3 py-2" data-testid="tavla-turn-moves">
            <h3 className="text-sm text-secondary">
              {!live ? "Onaylanmamış hamleler" : view.turn === me ? "Bu turdaki hamleler" : "Onaylanmamış hamleler"}
            </h3>
            <ol className="mt-1 flex flex-wrap gap-1.5">
              {draftMoves.map((s, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list only grows or shrinks at its end
                  key={i}
                  className="rounded-md border border-edge bg-table px-2 py-1 text-sm tabular-nums"
                >
                  <span className="sr-only">
                    {stepLabel(s)}
                    {s.hit ? ", pul vurdu" : ""}
                  </span>
                  <span aria-hidden="true">
                    {s.from === "bar" ? "Kırık" : s.from} → {s.to === "off" ? "Çıkış" : s.to}
                    <span className="ml-1 text-xs text-muted">({s.die})</span>
                    {s.hit ? <span className="ml-1 text-xs text-warning">vurdu</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {myTurnToMove && uniqueSteps.length > 0 ? (
          <details
            className="rounded-lg bg-surface"
            data-testid="tavla-step-list"
            open={listOpen}
            onToggle={(e) => setListOpen(e.currentTarget.open)}
          >
            <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-base font-semibold">
              Hamleyi listeden seç
            </summary>
            <div ref={stepList} className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto px-3 pb-3">
              {uniqueSteps.map((s) => (
                <button
                  key={`${s.from}-${s.to}-${s.die}`}
                  type="button"
                  data-testid="tavla-step"
                  data-selected={selected === s.from ? "true" : undefined}
                  aria-label={stepLabel(s)}
                  disabled={pending}
                  onClick={() => {
                    setSelected(null);
                    onAction({ type: "move", from: s.from, to: s.to, die: s.die });
                  }}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-edge bg-table px-3 text-sm tabular-nums hover:bg-table-hover data-[selected=true]:border-accent data-[selected=true]:ring-2 data-[selected=true]:ring-accent"
                >
                  {s.from === "bar" ? "Kırık" : s.from} → {s.to === "off" ? "Çıkış" : s.to}
                  <span className="ml-1.5 text-xs text-muted">({s.die})</span>
                </button>
              ))}
            </div>
          </details>
        ) : null}

        {me !== null && live ? (
          <div className="flex flex-wrap items-center gap-2">
            {confirmResign ? (
              <>
                <Button
                  variant="danger"
                  onClick={() => onAction({ type: "resign" })}
                  disabled={pending}
                  data-testid="tavla-resign-confirm"
                >
                  Evet, teslim ol
                </Button>
                <Button variant="ghost" onClick={() => setConfirmResign(false)}>
                  Vazgeç
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmResign(true)}
                disabled={pending}
                data-testid="tavla-resign"
              >
                Teslim ol
              </Button>
            )}
          </div>
        ) : null}

        <ScorePanel title="Maç durumu" summary={`${view.score[0]} – ${view.score[1]} · ${view.gameNumber}. oyun`}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="tabular-nums text-secondary" data-testid="tavla-score">
              {view.matchPoints} puanlık maç · {view.gameNumber}. oyun
            </p>
            <table className="w-full text-left tabular-nums">
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="pb-1 font-normal">
                    Oyuncu
                  </th>
                  <th scope="col" className="pb-1 text-right font-normal">
                    Puan
                  </th>
                  <th scope="col" className="pb-1 text-right font-normal">
                    Pip
                  </th>
                  <th scope="col" className="pb-1 text-right font-normal">
                    Kırık
                  </th>
                  <th scope="col" className="pb-1 text-right font-normal">
                    Toplanan
                  </th>
                </tr>
              </thead>
              <tbody>
                {[0, 1].map((seat) => (
                  <tr key={seat}>
                    <th scope="row" className="max-w-24 truncate py-0.5 font-normal" title={nameOf(seat)}>
                      {nameOf(seat)}
                    </th>
                    <td className="text-right">{view.score[seat]}</td>
                    <td className="text-right">{pips(view, seat)}</td>
                    <td className="text-right">{view.bar[seat]}</td>
                    <td className="text-right">
                      {view.off[seat]}/{TAVLA_CHECKERS}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ScorePanel>
      </div>
    </div>
  );
}
