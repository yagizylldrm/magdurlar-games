import {
  absolutePoint,
  isTavlaView,
  TAVLA_CHECKERS,
  type TavlaFrom,
  type TavlaStep,
  type TavlaView,
  tavlaPlaceLabel,
} from "@magdurlar/shared/games/tavla";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";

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

function Checker({ seat }: { seat: number }) {
  return (
    <span
      className={cn(
        "flex aspect-square w-full max-w-6 shrink-0 items-center justify-center rounded-full border text-[0.6rem] font-semibold sm:max-w-7",
        seat === 0 ? "border-cream-500 bg-cream-50 text-felt-950" : "border-cream-500 bg-felt-950 text-cream-50",
      )}
      aria-hidden="true"
    />
  );
}

function Stack({ seat, count, reverse }: { seat: number; count: number; reverse: boolean }) {
  const drawn = Math.min(count, MAX_DRAWN);
  return (
    <span className={cn("relative z-10 flex w-full items-center gap-0.5", reverse ? "flex-col-reverse" : "flex-col")}>
      {Array.from({ length: drawn }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: checkers in a stack are interchangeable
        <Checker key={i} seat={seat} />
      ))}
      {count > MAX_DRAWN ? (
        // The count sits beside the stack (not inside a checker) so it stays legible on narrow columns.
        <span
          className="rounded-sm bg-felt-950 px-0.5 font-mono text-[0.6rem] leading-none text-cream-50"
          aria-hidden="true"
        >
          {count}
        </span>
      ) : null}
    </span>
  );
}

function Die({ value, used = false }: { value: number; used?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-md border border-line bg-cream-50 font-mono text-lg font-semibold text-felt-950 motion-safe:transition-opacity",
        used && "opacity-40",
      )}
      data-testid="tavla-die"
      data-die={value}
    >
      {value}
    </span>
  );
}

export default function TavlaBoard({ message, nameOf, onAction, pending }: BoardProps) {
  const [selected, setSelected] = useState<TavlaFrom | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  // A new projection invalidates any half-made selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the version changes
  useEffect(() => {
    setSelected(null);
    setConfirmResign(false);
  }, [message.version, message.gameSessionId]);

  const view = message.view;
  if (!isTavlaView(view)) return <p className="text-cream-300">Tavla masası yüklenemedi.</p>;

  const me = message.seat;
  const live = message.status === "ACTIVE";
  const orientation = me ?? 0;
  const myMove = live && me !== null && view.phase === "move" && view.turn === me && !pending;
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

  const renderPoint = (relative: number, far: boolean) => {
    const point = absolutePoint(orientation, relative);
    const pt = view.points[point - 1] ?? { owner: null, count: 0 };
    const isSource = sources.has(point);
    const isTarget = targets.has(point);
    const isSelected = selected === point;
    const dark = relative % 2 === 0;
    const owner = pt.owner === null ? "boş" : `${pt.count} ${colorName(pt.owner)} pul`;
    const hint = isSelected ? ", seçili" : isTarget ? ", buraya oyna" : isSource ? ", seçilebilir" : "";
    return (
      <button
        key={point}
        type="button"
        className={cn(
          "relative flex h-40 min-w-0 flex-1 items-center rounded-sm px-0.5 py-1 disabled:cursor-default sm:h-48",
          far ? "flex-col justify-start" : "flex-col-reverse justify-start",
          isSelected && "bg-brass-400/25 ring-2 ring-brass-300",
          isTarget && "bg-ok-500/25 ring-2 ring-ok-300",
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
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0.5 h-[85%]",
            far
              ? "top-0 [clip-path:polygon(0_0,100%_0,50%_100%)]"
              : "bottom-0 [clip-path:polygon(50%_0,0_100%,100%_100%)]",
            dark ? "bg-brass-500/60" : "bg-cream-300/35",
          )}
        />
        {pt.owner !== null && pt.count > 0 ? <Stack seat={pt.owner} count={pt.count} reverse={!far} /> : null}
        <span
          aria-hidden="true"
          className={cn("absolute z-10 text-[0.6rem] text-cream-500", far ? "-top-4" : "-bottom-4")}
        >
          {point}
        </span>
      </button>
    );
  };

  const half = (row: number[], far: boolean, from: number, to: number) => (
    <div className="flex flex-1 gap-0.5">{row.slice(from, to).map((rel) => renderPoint(rel, far))}</div>
  );

  const barSource = sources.has("bar");
  const offTarget = targets.has("off");
  const opponent = me === null ? 1 : 1 - me;
  const viewerSeat = me ?? 0;
  const barMine = view.bar[viewerSeat] ?? 0;
  const barTheirs = view.bar[opponent] ?? 0;
  const offMine = view.off[viewerSeat] ?? 0;
  const offTheirs = view.off[opponent] ?? 0;
  const [o0, o1] = view.openingRolls;
  const openingTie = o0 !== null && o0 === o1;

  const rollLabel =
    view.phase === "opening" ? "Başlangıç zarı at" : view.phase === "gameOver" ? "Yeni oyun için zar at" : "Zar at";

  return (
    <div
      className="flex flex-col gap-4"
      data-testid="tavla-board"
      data-phase={view.phase}
      data-version={message.version}
      data-turn={view.turn}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span data-testid="tavla-score">
          {nameOf(0)} ({colorName(0)}) {view.score[0]} – {view.score[1]} {nameOf(1)} ({colorName(1)}) ·{" "}
          {view.matchPoints} puanlık maç · {view.gameNumber}. oyun
        </span>
        <TurnIndicator message={message} activeSeat={live ? activeSeat(view) : null} nameOf={nameOf} />
      </div>

      <fieldset className="min-w-0 rounded-xl border-4 border-brass-500/60 bg-felt-950 p-2 sm:p-3">
        <legend className="sr-only">Tavla tahtası</legend>
        <div className="flex items-stretch gap-1.5">
          <div className="flex flex-1 flex-col justify-between gap-8 py-4">
            <div className="flex gap-1.5">
              {half(FAR_ROW, true, 0, 6)}
              <div className="w-2 rounded bg-felt-800 sm:w-3" aria-hidden="true" />
              {half(FAR_ROW, true, 6, 12)}
            </div>
            <div className="flex gap-1.5">
              {half(NEAR_ROW, false, 0, 6)}
              <div className="w-2 rounded bg-felt-800 sm:w-3" aria-hidden="true" />
              {half(NEAR_ROW, false, 6, 12)}
            </div>
          </div>
          <div className="flex w-12 flex-col justify-between gap-2 sm:w-14">
            <button
              type="button"
              className={cn(
                "flex flex-1 flex-col items-center justify-start gap-1 rounded-md border border-line bg-felt-800 p-1 disabled:cursor-default",
                selected === "bar" && "ring-2 ring-brass-300",
              )}
              disabled={!barSource}
              onClick={() => clickPlace("bar")}
              aria-label={`Kırık pullar: ${colorName(0)} ${view.bar[0]}, ${colorName(1)} ${view.bar[1]}${barSource ? (selected === "bar" ? ", seçili" : ", seçilebilir") : ""}`}
              aria-pressed={barSource ? selected === "bar" : undefined}
              data-testid="tavla-bar"
              data-white={view.bar[0]}
              data-black={view.bar[1]}
              data-source={barSource ? "true" : undefined}
            >
              <span className="text-[0.6rem] text-cream-500">Kırık</span>
              {barTheirs > 0 ? <Stack seat={opponent} count={barTheirs} reverse={false} /> : null}
              {barMine > 0 ? <Stack seat={viewerSeat} count={barMine} reverse={false} /> : null}
            </button>
            <button
              type="button"
              className={cn(
                "flex flex-1 flex-col items-center justify-end gap-1 rounded-md border border-line bg-felt-800 p-1 disabled:cursor-default",
                offTarget && "bg-ok-500/25 ring-2 ring-ok-300",
              )}
              disabled={!offTarget}
              onClick={() => clickPlace("off")}
              aria-label={`Toplanan pullar: ${colorName(0)} ${view.off[0]}, ${colorName(1)} ${view.off[1]}${offTarget ? ", pulu topla" : ""}`}
              data-testid="tavla-off"
              data-white={view.off[0]}
              data-black={view.off[1]}
              data-target={offTarget ? "true" : undefined}
            >
              <span className="font-mono text-xs text-cream-300">
                {offTheirs}/{TAVLA_CHECKERS}
              </span>
              <span className="font-mono text-xs text-cream-50">
                {offMine}/{TAVLA_CHECKERS}
              </span>
              <span className="text-[0.6rem] text-cream-500">Toplanan</span>
            </button>
          </div>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {view.phase === "opening" || (view.phase === "roll" && view.lastRoll === null) ? (
          <p className="text-sm text-cream-300" data-testid="tavla-opening">
            Başlangıç zarları: {nameOf(0)} {o0 ?? "–"} · {nameOf(1)} {o1 ?? "–"}
            {openingTie ? " · Berabere, yeniden atılacak." : ""}
            {view.phase === "roll" ? ` · ${nameOf(view.turn)} başlıyor.` : ""}
          </p>
        ) : null}
        {view.phase === "move" ? (
          <div className="flex items-center gap-2" data-testid="tavla-dice">
            <span className="sr-only">Kalan zarlar:</span>
            {view.dice.map((d, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: dice with equal values are interchangeable
              <Die key={i} value={d} />
            ))}
          </div>
        ) : null}
        {view.lastRoll && view.phase !== "move" && view.phase !== "opening" ? (
          <p className="flex items-center gap-2 text-sm text-cream-300" data-testid="tavla-last-roll">
            {nameOf(view.lastRoll.seat)} attı: <Die value={view.lastRoll.dice[0]} used />{" "}
            <Die value={view.lastRoll.dice[1]} used />
            {view.lastRoll.blocked ? <span>Oynanacak hamle kalmadı; sıra geçti.</span> : null}
          </p>
        ) : null}
        {view.lastGame && view.phase !== "move" ? (
          <p className="text-sm text-brass-300" data-testid="tavla-last-game">
            {nameOf(view.lastGame.winner)} oyunu kazandı{view.lastGame.mars ? " (mars)" : ""}: +{view.lastGame.points}{" "}
            puan.
          </p>
        ) : null}
        {view.phase === "matchOver" ? (
          <p className="text-sm font-medium text-brass-300" data-testid="tavla-match-over">
            {view.resignedBy !== null
              ? `${nameOf(view.resignedBy)} maçı bıraktı.`
              : `Maçı ${nameOf(view.score[0] >= view.matchPoints ? 0 : 1)} kazandı.`}
          </p>
        ) : null}
      </div>

      {me !== null && live ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => onAction({ type: "roll" })}
            disabled={!canRoll(view, me) || pending}
            data-testid="tavla-roll"
            aria-label={rollLabel}
          >
            {rollLabel}
          </Button>
          {selected !== null ? (
            <span className="text-sm text-cream-300">Seçili: {tavlaPlaceLabel(selected)}. Yeşil haneye tıklayın.</span>
          ) : myMove ? (
            <span className="text-sm text-cream-300">Oynatmak istediğiniz pulu seçin.</span>
          ) : null}
          <span className="ml-auto flex gap-2">
            {confirmResign ? (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => onAction({ type: "resign" })}
                  disabled={pending}
                  data-testid="tavla-resign-confirm"
                >
                  Evet, maçı bırak
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmResign(false)}>
                  Vazgeç
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmResign(true)}
                disabled={pending}
                data-testid="tavla-resign"
              >
                Maçı bırak
              </Button>
            )}
          </span>
        </div>
      ) : null}
    </div>
  );
}
