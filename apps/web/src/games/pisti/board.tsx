import type { CardCode } from "@magdurlar/shared/games/cards";
import { isPistiPlayerView, isPistiView, type PistiHandBreakdown, type PistiView } from "@magdurlar/shared/games/pisti";
import { useState } from "react";
import { useConfirmedEvents, useFx, useFxAny } from "@/components/game/feedback.tsx";
import { ScorePanel } from "@/components/game/score-panel.tsx";
import { TeamMark } from "@/components/game/team-mark.tsx";
import { useT } from "@/i18n/index.ts";
import { cardName } from "@/lib/card-label.ts";
import { cn } from "@/lib/cn.ts";
import { FaceDownRow } from "../cards/card-row.tsx";
import { HandFan } from "../cards/hand-fan.tsx";
import { PlayingCard } from "../cards/playing-card.tsx";
import { Chip, Felt, TableSeat } from "../cards/table-seat.tsx";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import type { BoardProps } from "../common/types.ts";
import { captureText, pistiStatus } from "./status.ts";

/** Seats of one side, e.g. [0, 2] with partners. */
function sideSeats(view: PistiView, side: number): number[] {
  return view.sideOfSeat.flatMap((s, seat) => (s === side ? [seat] : []));
}

function sideName(view: PistiView, side: number, nameOf: (seat: number) => string): string {
  return sideSeats(view, side).map(nameOf).join(" & ");
}

/**
 * Opponent seats placed around the table from this player's point of view. Play goes s → s+1, drawn
 * to the player's right (counter-clockwise on screen, as is customary in Turkey).
 */
function opponentSlots(view: PistiView, mySeat: number | null): { seat: number; slot: "top" | "left" | "right" }[] {
  const n = view.seatCount;
  if (mySeat === null) return [];
  if (n === 2) return [{ seat: (mySeat + 1) % n, slot: "top" }];
  return [
    { seat: (mySeat + 1) % n, slot: "right" },
    { seat: (mySeat + 2) % n, slot: "top" },
    { seat: (mySeat + 3) % n, slot: "left" },
  ];
}

const SLOT_CLASS = {
  top: "col-span-3 row-start-1 justify-self-center",
  left: "col-start-1 row-start-2 self-center",
  right: "col-start-3 row-start-2 self-center",
} as const;

function Seat({
  view,
  seat,
  nameOf,
  mySeat,
  className,
  wide = false,
}: {
  view: PistiView;
  seat: number;
  nameOf: (seat: number) => string;
  mySeat: number | null;
  className?: string;
  wide?: boolean;
}) {
  const t = useT().cards.pisti;
  const active = view.turn === seat && view.phase === "playing";
  const count = view.handCounts[seat] ?? 0;
  const team = view.partners ? (view.sideOfSeat[seat] ?? null) : null;
  return (
    <TableSeat
      name={nameOf(seat)}
      isSelf={seat === mySeat}
      isTurn={active}
      team={team}
      testId={`seat-${seat}`}
      seat={seat}
      wide={wide}
      className={className}
      chips={view.dealer === seat ? <Chip>{t.dealer}</Chip> : null}
    >
      {seat === mySeat ? null : (
        <FaceDownRow count={count} label={t.hidden(nameOf(seat), count)} testId={`seat-${seat}-hand`} />
      )}
    </TableSeat>
  );
}

function Pile({ view, said }: { view: PistiView; said: string }) {
  const t = useT().cards.pisti;
  const played = useFx("play");
  const celebrate = useFx("pisti");
  const taken = useFxAny(["collect", "pisti"]);
  // Cards under the top card are shown as a few offset edges: depth reads at a glance without leaking anything.
  const under = Math.min(3, Math.max(0, view.tableCount - 1));
  return (
    <div className="relative flex flex-col items-center gap-2">
      {/* Read out by the status line; this is the visual celebration only. */}
      <p
        aria-hidden="true"
        className="pointer-events-none absolute -top-8 left-1/2 z-20 flex w-max max-w-[calc(100vw-3rem)] -translate-x-1/2 justify-center text-center text-base font-semibold text-accent sm:text-lg"
        data-testid="pisti-announcement"
      >
        {said ? (
          <span className="block max-w-full truncate rounded-full bg-canvas px-3 py-0.5 motion-safe:animate-pulse">
            {said}
          </span>
        ) : null}
      </p>
      <div className="flex items-end gap-3 sm:gap-5">
        <div className="flex flex-col items-center gap-1" data-testid="stock">
          {view.stockCount > 0 ? (
            <PlayingCard faceDown size="md" label={t.stockLabel(view.stockCount)} />
          ) : (
            <span className="block aspect-[5/7] w-[var(--play-card-w)] rounded-md border border-dashed border-edge" />
          )}
          <span className="text-xs text-secondary">
            {t.stock} <span data-testid="stock-count">{view.stockCount}</span>
          </span>
        </div>
        <section
          key={taken?.token ?? 0}
          aria-label={t.pileLabel}
          className={cn(
            "flex flex-col items-center gap-1 rounded-lg",
            taken && (celebrate ? "fx-celebrate" : "fx-ring"),
          )}
          data-testid="pile"
          data-count={view.tableCount}
        >
          <div className="relative flex items-end gap-1">
            {view.faceDownCount > 0 ? (
              <PlayingCard faceDown size="md" label={t.faceDownPile(view.faceDownCount)} testId="pile-face-down" />
            ) : null}
            <div className="relative" style={{ paddingRight: `${under * 3}px`, paddingBottom: `${under * 3}px` }}>
              {Array.from({ length: under }, (_, i) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: decorative layers
                  key={i}
                  aria-hidden="true"
                  className="absolute aspect-[5/7] w-[calc(var(--play-card-w)*1.12)] rounded-md border border-paper-edge bg-paper-dim"
                  style={{ left: `${(under - i) * 3}px`, top: `${(under - i) * 3}px` }}
                />
              ))}
              {view.tableTop ? (
                <PlayingCard
                  key={played?.token ?? 0}
                  code={view.tableTop}
                  size="lg"
                  label={t.tableTop(cardName(view.tableTop))}
                  testId="table-top"
                  className={cn("relative", played && "fx-pop")}
                />
              ) : (
                <span className="flex aspect-[5/7] w-[calc(var(--play-card-w)*1.12)] items-center justify-center rounded-md border border-dashed border-edge text-xs text-muted">
                  {t.empty}
                </span>
              )}
            </div>
          </div>
          <span className="text-xs text-secondary">
            {t.onTable} <span data-testid="table-count">{view.tableCount}</span>
          </span>
        </section>
      </div>
    </div>
  );
}

function Breakdown({ row }: { row: PistiHandBreakdown }) {
  return (
    <>
      <td className="px-2 py-1 text-right">{row.cards}</td>
      <td className="px-2 py-1 text-right">{row.cardPoints}</td>
      <td className="px-2 py-1 text-right">{row.majority}</td>
      <td className="px-2 py-1 text-right">{row.pisti + row.valePisti}</td>
      <td className="px-2 py-1 text-right font-medium text-fg">{row.total}</td>
    </>
  );
}

export default function PistiBoard(props: BoardProps) {
  const view = props.message.view;
  const t = useT().cards;
  if (!isPistiView(view)) return <p className="text-secondary">{t.loading}</p>;
  return <PistiTable {...props} view={view} />;
}

function PistiTable(props: BoardProps & { view: PistiView }) {
  const { message, nameOf, onAction, pending, view } = props;
  const c = useT().cards;
  const t = c.pisti;
  const scoreFx = useFxAny(["collect", "pisti"]);
  const [selectedCard, setSelectedCard] = useState<CardCode | null>(null);
  const { events } = useConfirmedEvents(message);
  const mine = isPistiPlayerView(view) ? view : null;
  const mySeat = mine ? mine.seat : null;
  const myTurn = mySeat !== null && view.turn === mySeat && message.status === "ACTIVE";
  const sides = view.scores.map((_, side) => side);
  const said = view.lastCapture && view.lastCapture.pisti > 0 ? (captureText(view.lastCapture, nameOf) ?? "") : "";
  const status = useGameStatus(
    props,
    pistiStatus(view, mySeat, nameOf, {
      card: myTurn && selectedCard ? cardName(selectedCard) : null,
      dealt: events.some((e) => e.type === "deal"),
      captured: events.some((e) => e.type === "collect" || e.type === "pisti"),
    }),
    message.status === "ACTIVE" ? view.turn : null,
  );
  const mySide = mySeat !== null ? (view.sideOfSeat[mySeat] ?? null) : null;

  const play = (card: CardCode) => onAction({ type: "play", card });

  return (
    <div className="flex flex-col gap-3" data-testid="pisti-board" data-version={message.version}>
      <Felt className="flex flex-col gap-2 sm:gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
          <span className="flex flex-wrap items-center gap-1.5">
            <Chip>{t.hand(view.handNumber)}</Chip>
            <Chip>{t.targetChip(view.targetScore)}</Chip>
            {view.seatCount === 4 ? <Chip>{view.partners ? t.partnersChip : t.singlesChip}</Chip> : null}
          </span>
        </div>

        <section aria-label={t.scoreboard} data-testid="scores">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
            {sides.map((side) => (
              <li
                key={side}
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-lg bg-canvas/70 px-3 py-1.5 text-sm",
                  mySide === side && "ring-1 ring-accent-dim",
                )}
                data-testid={`side-${side}`}
              >
                {view.partners ? <TeamMark team={side} /> : null}
                <span className="min-w-0 flex-1 truncate text-secondary" title={sideName(view, side, nameOf)}>
                  {sideName(view, side, nameOf)}
                  {mySide === side ? ` ${c.you}` : ""}
                </span>
                <span
                  key={scoreFx ? `${scoreFx.token}-${view.scores[side]}` : 0}
                  className={cn("text-lg font-semibold tabular-nums text-fg", scoreFx && "fx-bump")}
                  data-testid={`side-${side}-score`}
                >
                  {view.scores[side] ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-3">
          <ul aria-label={c.players} className="contents">
            {mySeat === null
              ? view.handCounts.map((_, seat) => (
                  <Seat
                    // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
                    key={seat}
                    view={view}
                    seat={seat}
                    nameOf={nameOf}
                    mySeat={mySeat}
                    className="col-span-3 justify-self-center"
                    wide
                  />
                ))
              : opponentSlots(view, mySeat).map(({ seat, slot }) => (
                  <Seat
                    key={seat}
                    view={view}
                    seat={seat}
                    nameOf={nameOf}
                    mySeat={mySeat}
                    className={SLOT_CLASS[slot]}
                  />
                ))}
          </ul>
          <div className="col-start-2 row-start-2 justify-self-center">
            <Pile view={view} said={said} />
          </div>
        </div>

        {mine ? (
          <>
            <ul aria-label={c.me} className="flex justify-center">
              <Seat view={view} seat={mine.seat} nameOf={nameOf} mySeat={mySeat} wide />
            </ul>
            <GameStatus line={status} turn={{ message, activeSeat: view.turn, nameOf }} />
            <HandFan
              onSelectionChange={setSelectedCard}
              cards={mine.hand}
              label={c.yourHand}
              size="lg"
              legal={null}
              actionLabel={(card) => c.play(cardName(card))}
              active={myTurn}
              pending={pending}
              onPlay={play}
              testId="my-hand"
              cardTestId="hand-card"
            />
          </>
        ) : (
          <GameStatus line={status} turn={{ message, activeSeat: view.turn, nameOf }} />
        )}
      </Felt>

      <ScorePanel
        title={t.breakdown}
        summary={sides.map((side) => `${sideName(view, side, nameOf)} ${view.scores[side] ?? 0}`).join(" · ")}
      >
        <ul className="grid gap-2 sm:grid-cols-2">
          {sides.map((side) => (
            <li key={side} className="flex items-center justify-between gap-2 rounded-md bg-canvas px-3 py-2 text-sm">
              <span className="min-w-0 truncate text-fg">{sideName(view, side, nameOf)}</span>
              <span className="tabular-nums text-secondary">
                {t.captured(view.capturedCounts[side] ?? 0, view.pistis[side]?.normal ?? 0)}
                {(view.pistis[side]?.vale ?? 0) > 0 ? t.valePisti(view.pistis[side]?.vale ?? 0) : ""}
              </span>
            </li>
          ))}
        </ul>

        {view.lastHand ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm tabular-nums text-secondary" data-testid="last-hand">
              <caption className="mb-1 text-left text-xs text-muted">
                {t.handBreakdown(view.lastHand.handNumber)}
              </caption>
              <thead>
                <tr className="text-xs text-muted">
                  <th scope="col" className="px-2 py-1 text-left">
                    {t.side}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right">
                    {t.cardsCol}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right">
                    {t.pointCards}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right">
                    {t.majority}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right">
                    {t.pistiCol}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right">
                    {t.total}
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.lastHand.sides.map((row, side) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: sides are positional and stable
                  <tr key={side} className="border-t border-line">
                    <th scope="row" className="px-2 py-1 text-left font-normal text-fg">
                      {sideName(view, side, nameOf)}
                    </th>
                    <Breakdown row={row} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </ScorePanel>
    </div>
  );
}
