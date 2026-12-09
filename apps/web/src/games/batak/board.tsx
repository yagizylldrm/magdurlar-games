import {
  type BatakPlayerView,
  type BatakView,
  isBatakPlayerView,
  isBatakView,
  mustBid,
  nextMinBid,
} from "@magdurlar/shared/games/batak";
import { type CardCode, isRedSuit, SUIT_SYMBOL, SUITS, type Suit } from "@magdurlar/shared/games/cards";
import { useState } from "react";
import { useConfirmedEvents, useFx } from "@/components/game/feedback.tsx";
import { ScorePanel } from "@/components/game/score-panel.tsx";
import { TeamMark } from "@/components/game/team-mark.tsx";
import { Button } from "@/components/ui/button.tsx";
import { msg, useT } from "@/i18n/index.ts";
import { cardName } from "@/lib/card-label.ts";
import { cn } from "@/lib/cn.ts";
import { FaceDownRow } from "../cards/card-row.tsx";
import { HandFan } from "../cards/hand-fan.tsx";
import { PlayingCard } from "../cards/playing-card.tsx";
import { Chip, Felt, TableSeat } from "../cards/table-seat.tsx";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import type { BoardProps } from "../common/types.ts";
import { useResetOn } from "../common/use-reset.ts";
import { type BatakChoice, batakStatus, choiceLabel, validChoice } from "./status.ts";

type Position = "bottom" | "right" | "top" | "left";

/** Seats sit counter-clockwise around the table: me at the bottom, then right, top, left. */
const ORDER: readonly Position[] = ["bottom", "right", "top", "left"];

const SEAT_CLASS = {
  top: "col-span-3 row-start-1 justify-self-center",
  left: "col-start-1 row-start-2 self-center",
  right: "col-start-3 row-start-2 self-center",
  bottom: "col-span-3 row-start-3 justify-self-center",
} as const;

const TRICK_CLASS = {
  top: "col-start-2 row-start-1",
  left: "col-start-1 row-start-2",
  right: "col-start-3 row-start-2",
  bottom: "col-start-2 row-start-3",
} as const;

/** A small fixed tilt per seat so the trick looks like cards thrown on a table. */
const TILT = {
  top: "rotate-[-4deg]",
  left: "rotate-[5deg]",
  right: "rotate-[-6deg]",
  bottom: "rotate-[3deg]",
} as const;

function suitText(suit: Suit): string {
  return `${SUIT_SYMBOL[suit]} ${msg().cards.suits[suit]}`;
}

/** The trump suit as a printed index: paper chip, big suit, written name. */
function TrumpBadge({ suit, broken }: { suit: Suit; broken: boolean }) {
  const fresh = useFx("trump");
  const t = useT().batak;
  return (
    <span
      key={fresh?.token ?? 0}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md bg-paper px-2 py-0.5 text-sm font-semibold text-ink",
        fresh && "fx-pop",
      )}
    >
      <span className={cn(isRedSuit(suit) && "text-red-700")}>
        {t.trumpLabel(suitText(suit))}
        <span className="ml-1 text-xs font-normal">{broken ? t.broken : t.unbroken}</span>
      </span>
    </span>
  );
}

function seatPosition(seat: number, bottomSeat: number): Position {
  return ORDER[(seat - bottomSeat + 4) % 4] ?? "bottom";
}

function SeatPlate({
  seat,
  view,
  nameOf,
  mySeat,
  className,
  wide = false,
}: {
  seat: number;
  view: BatakView;
  nameOf: (seat: number) => string;
  mySeat: number | null;
  className?: string;
  wide?: boolean;
}) {
  const t = useT().batak;
  const active = view.turn === seat && view.phase !== "complete";
  const team = view.teams[seat];
  const auction = view.phase === "bidding" ? view.auction : null;
  const count = view.handCounts[seat] ?? 0;
  const bid =
    view.contract?.seat === seat
      ? t.contractChip(view.contract.bid)
      : auction?.highestSeat === seat && auction.highestBid !== null
        ? t.offer(auction.highestBid)
        : null;
  return (
    <TableSeat
      testId="seat-panel"
      seat={seat}
      name={nameOf(seat)}
      isSelf={seat === mySeat}
      isTurn={active}
      team={team ?? null}
      score={view.scores[seat] ?? 0}
      className={className}
      wide={wide}
      chips={
        <>
          {view.dealer === seat ? <Chip>{t.dealer}</Chip> : null}
          {bid ? <Chip tone="accent">{bid}</Chip> : null}
          {auction?.passed.includes(seat) ? <Chip>{t.pass}</Chip> : null}
          <Chip>
            <span className="tabular-nums">{view.tricksWon[seat] ?? 0}</span> {t.tricks}
          </Chip>
        </>
      }
    >
      {seat === mySeat ? null : (
        <FaceDownRow count={count} label={t.hiddenCards(nameOf(seat), count)} testId={`seat-${seat}-hand`} />
      )}
    </TableSeat>
  );
}

function TrickArea({
  view,
  nameOf,
  bottomSeat,
}: {
  view: BatakView;
  nameOf: (seat: number) => string;
  bottomSeat: number;
}) {
  const t = useT().batak.trick;
  const played = useFx("play");
  const won = useFx("trick");
  const showLast = view.trick.length === 0 && view.lastTrick !== null;
  const cards = showLast ? (view.lastTrick?.cards ?? []) : view.trick;
  const winner = showLast ? (view.lastTrick?.winner ?? null) : null;
  return (
    <section
      key={won?.token ?? 0}
      aria-label={t.label}
      data-testid="trick"
      className={cn(
        "col-start-2 row-start-2 flex flex-col items-center gap-1 self-center rounded-lg",
        won && "fx-ring",
      )}
    >
      <p className="min-h-4 text-center text-xs text-secondary">
        {showLast && winner !== null ? t.last(nameOf(winner)) : cards.length === 0 ? t.empty : ""}
      </p>
      <div className="grid grid-cols-[repeat(3,auto)] grid-rows-[repeat(3,auto)] items-center justify-items-center gap-0.5">
        {cards.map((t, i) => {
          const position = seatPosition(t.seat, bottomSeat);
          const fresh = played && !showLast && i === cards.length - 1;
          return (
            <figure
              key={fresh ? `${t.seat}-${played.token}` : t.seat}
              data-seat={t.seat}
              className={cn(TRICK_CLASS[position], TILT[position], showLast && "opacity-75", "m-0", fresh && "fx-pop")}
            >
              <PlayingCard
                code={t.card}
                size="sm"
                testId={showLast ? "last-trick-card" : "trick-card"}
                className={cn(winner === t.seat && "rounded-md outline outline-2 outline-offset-1 outline-accent")}
              />
              <figcaption className="sr-only">{nameOf(t.seat)}</figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}

function ScoreTable({ view, nameOf }: { view: BatakView; nameOf: (seat: number) => string }) {
  const t = useT().batak.scores;
  const seats = view.scores.map((_, seat) => seat);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums" data-testid="score-table">
        <caption className="mb-1 text-left text-sm text-muted">{t.caption}</caption>
        <thead>
          <tr className="text-muted">
            <th scope="col" className="px-2 py-1 text-left font-normal">
              {t.player}
            </th>
            {view.handResults.map((r) => (
              <th key={r.hand} scope="col" className="px-2 py-1 text-right font-normal">
                {t.hand(r.hand)}
              </th>
            ))}
            <th scope="col" className="px-2 py-1 text-right font-normal">
              {t.total}
            </th>
          </tr>
        </thead>
        <tbody>
          {seats.map((seat) => (
            <tr key={seat} data-testid="score-row" data-seat={seat} className="border-t border-line">
              <th scope="row" className="max-w-[8rem] truncate px-2 py-1 text-left font-normal text-fg">
                {nameOf(seat)}
              </th>
              {view.handResults.map((r) => (
                <td key={r.hand} className="px-2 py-1 text-right text-secondary">
                  {r.points[seat] ?? 0}
                </td>
              ))}
              <td className="px-2 py-1 text-right font-medium text-fg" data-testid="score-total">
                {view.scores[seat] ?? 0}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What the last finished hand did: who bid, whether it was made, and the points. */
function HandRecap({ view, nameOf }: { view: BatakView; nameOf: (seat: number) => string }) {
  const t = useT().batak;
  const last = view.handResults.at(-1);
  if (!last) return null;
  const bidderTricks = last.tricks[last.contract.seat] ?? 0;
  return (
    <p
      className={cn(
        "rounded-lg bg-canvas/70 px-3 py-2 text-center text-sm",
        last.made ? "text-success" : "text-danger",
      )}
      data-testid="hand-recap"
    >
      {t.recap(last.hand, nameOf(last.contract.seat), last.contract.bid, bidderTricks, last.made)}
    </p>
  );
}

/** The unsent choice with its two ways out. Nothing is sent until "Onayla". */
function ConfirmBar({
  choice,
  pending,
  onConfirm,
  onCancel,
}: {
  choice: BatakChoice | null;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT().batak.confirm;
  if (!choice) return <p className="text-xs text-muted">{t.hint}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      <Button disabled={pending} data-testid="batak-confirm" onClick={onConfirm}>
        {t.confirm(choiceLabel(choice))}
      </Button>
      <Button
        variant="ghost"
        data-testid="batak-cancel"
        onClick={(e) => {
          // This button disappears: hand focus back to the choice that was pressed.
          e.currentTarget.closest("section")?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
          onCancel();
        }}
      >
        {t.cancel}
      </Button>
    </div>
  );
}

interface ChoiceProps {
  choice: BatakChoice | null;
  pending: boolean;
  onChoose: (choice: BatakChoice | null) => void;
  onConfirm: () => void;
}

function AuctionBar({
  view,
  nameOf,
  canBid,
  choice,
  pending,
  onChoose,
  onConfirm,
}: ChoiceProps & {
  view: BatakView;
  nameOf: (seat: number) => string;
  canBid: boolean;
}) {
  const bt = useT().batak;
  const t = bt.auction;
  const auction = view.auction;
  const bid = useFx("bid");
  const min = nextMinBid(view);
  const amounts = Array.from({ length: Math.max(0, 13 - min + 1) }, (_, i) => min + i);
  return (
    <section
      key={bid?.token ?? 0}
      aria-label={t.label}
      data-testid="auction-bar"
      className={cn("flex flex-col gap-2 rounded-xl bg-surface p-3", bid && "fx-ring")}
    >
      <p className="text-sm text-secondary">
        {auction?.highestBid != null && auction.highestSeat !== null
          ? t.highest(auction.highestBid, nameOf(auction.highestSeat))
          : t.none}
        {auction && auction.passed.length > 0 ? t.passed(auction.passed.map((s) => nameOf(s)).join(", ")) : ""}
      </p>
      {canBid ? (
        <div className="flex flex-wrap gap-2">
          {amounts.map((amount) => {
            const chosen = choice?.type === "bid" && choice.amount === amount;
            return (
              <Button
                key={amount}
                disabled={pending}
                variant={chosen ? "primary" : "secondary"}
                className={cn("min-w-11 tabular-nums", chosen && "ring-2 ring-fg")}
                aria-pressed={chosen}
                aria-label={t.chooseBid(amount)}
                data-testid={`bid-${amount}`}
                onClick={() => onChoose(chosen ? null : { type: "bid", amount })}
              >
                {amount}
              </Button>
            );
          })}
          <Button
            variant={choice?.type === "pass" ? "primary" : "secondary"}
            className={cn(choice?.type === "pass" && "ring-2 ring-fg")}
            disabled={pending || mustBid(view)}
            aria-pressed={choice?.type === "pass"}
            aria-label={t.choosePass}
            aria-describedby={mustBid(view) ? "batak-pass-reason" : undefined}
            data-testid="bid-pass"
            onClick={() => onChoose(choice?.type === "pass" ? null : { type: "pass" })}
          >
            {bt.pass}
          </Button>
        </div>
      ) : null}
      {canBid && mustBid(view) ? (
        <p id="batak-pass-reason" className="text-xs text-warning">
          {t.mustBid}
        </p>
      ) : null}
      {canBid ? (
        <ConfirmBar choice={choice} pending={pending} onConfirm={onConfirm} onCancel={() => onChoose(null)} />
      ) : null}
    </section>
  );
}

function TrumpPicker({ choice, pending, onChoose, onConfirm }: ChoiceProps) {
  const t = useT().batak;
  const suits = useT().cards.suits;
  return (
    <section
      aria-label={t.trumpPicker.label}
      data-testid="trump-picker"
      className="flex flex-col gap-2 rounded-xl bg-surface p-3"
    >
      <span className="text-sm text-secondary">{t.trumpPicker.prompt}</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SUITS.map((suit) => {
          const chosen = choice?.type === "trump" && choice.suit === suit;
          return (
            <Button
              key={suit}
              size="lg"
              variant="secondary"
              className={cn(chosen && "bg-table-hover ring-2 ring-accent")}
              disabled={pending}
              aria-pressed={chosen}
              aria-label={t.trumpPicker.choose(suits[suit])}
              data-testid={`trump-${suit}`}
              onClick={() => onChoose(chosen ? null : { type: "trump", suit })}
            >
              <span className={cn("text-2xl leading-none", isRedSuit(suit) && "text-danger")} aria-hidden="true">
                {SUIT_SYMBOL[suit]}
              </span>
              {suits[suit]}
            </Button>
          );
        })}
      </div>
      <ConfirmBar choice={choice} pending={pending} onConfirm={onConfirm} onCancel={() => onChoose(null)} />
    </section>
  );
}

function Hand({
  view,
  myTurn,
  pending,
  onAction,
  onSelectionChange,
}: {
  view: BatakPlayerView;
  myTurn: boolean;
  pending: boolean;
  onAction: BoardProps["onAction"];
  onSelectionChange: (card: CardCode | null) => void;
}) {
  const t = useT().batak;
  const legal = new Set<CardCode>(view.legalCards);
  return (
    <HandFan
      cards={view.hand}
      label={t.hand}
      legal={legal}
      active={myTurn && view.phase === "playing"}
      pending={pending}
      onPlay={(card) => onAction({ type: "play", card })}
      onSelectionChange={onSelectionChange}
      testId="my-hand"
      cardTestId="hand-card"
    />
  );
}

export default function BatakBoard(props: BoardProps) {
  const view = props.message.view;
  const t = useT().batak;
  if (!isBatakView(view)) {
    return <p className="text-secondary">{t.loadFailed}</p>;
  }
  return <BatakTable {...props} view={view} />;
}

function BatakTable(props: BoardProps & { view: BatakView }) {
  const { message, nameOf, onAction, pending, view, connected = true } = props;
  const t = useT().batak;
  const [picked, setPicked] = useState<BatakChoice | null>(null);
  const [card, setCard] = useState<CardCode | null>(null);
  const { events } = useConfirmedEvents(message);
  // A new projection, session or connection state drops the unsent choice.
  useResetOn(`${message.gameSessionId}:${message.version}:${connected}`, () => setPicked(null));
  const mySeat = message.seat;
  const active = message.status === "ACTIVE" && view.phase !== "complete";
  const myTurn = active && mySeat !== null && view.turn === mySeat;
  const bottomSeat = mySeat ?? 0;
  const seats = [0, 1, 2, 3];
  const teamEntries = view.teamScores ? Object.entries(view.teamScores) : [];
  const choice = validChoice(picked, view, myTurn);
  const confirm = () => {
    if (!choice || pending) return;
    setPicked(null);
    onAction({ ...choice });
  };
  const trick = events.find((e) => e.type === "trick");
  const status = useGameStatus(
    props,
    batakStatus(view, mySeat, nameOf, {
      choice,
      card: myTurn && card ? cardName(card) : null,
      trickWinner: trick?.type === "trick" ? trick.winner : null,
    }),
    active ? view.turn : null,
  );

  return (
    <div className="flex flex-col gap-3" data-testid="batak-table" data-phase={view.phase}>
      <Felt className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
          <span className="flex flex-wrap items-center gap-1.5" data-testid="batak-status">
            <Chip>{t.handChip(view.handNumber, view.hands)}</Chip>
            <Chip tone={view.phase === "playing" ? "plain" : "accent"}>{t.phases[view.phase]}</Chip>
            {view.trump ? <TrumpBadge suit={view.trump} broken={view.trumpBroken} /> : null}
            {view.contract && view.phase !== "bidding" ? (
              <Chip>
                {t.contractChip(view.contract.bid)} ·{" "}
                <span className="inline-block max-w-[9rem] truncate align-bottom" title={nameOf(view.contract.seat)}>
                  {nameOf(view.contract.seat)}
                </span>
              </Chip>
            ) : null}
          </span>
        </div>

        {teamEntries.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2" data-testid="team-scores">
            {teamEntries.map(([team, total]) => (
              <span key={team} className="flex items-center gap-2 rounded-lg bg-canvas/70 px-3 py-1.5 text-sm">
                <TeamMark team={Number(team)} />
                <span className="text-lg font-semibold tabular-nums text-fg">{total}</span>
              </span>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-3">
          <ul aria-label={t.seats} className="contents">
            {seats.map((seat) => (
              <SeatPlate
                key={seat}
                seat={seat}
                view={view}
                nameOf={nameOf}
                mySeat={mySeat}
                className={SEAT_CLASS[seatPosition(seat, bottomSeat)]}
                wide={["top", "bottom"].includes(seatPosition(seat, bottomSeat))}
              />
            ))}
          </ul>
          <TrickArea view={view} nameOf={nameOf} bottomSeat={bottomSeat} />
        </div>

        {view.phase === "handOver" || view.phase === "complete" ? <HandRecap view={view} nameOf={nameOf} /> : null}

        <GameStatus line={status} turn={{ message, activeSeat: active ? view.turn : null, nameOf }} />

        {isBatakPlayerView(view) ? (
          <Hand view={view} myTurn={myTurn} pending={pending} onAction={onAction} onSelectionChange={setCard} />
        ) : null}
      </Felt>

      {view.phase === "bidding" ? (
        <AuctionBar
          view={view}
          nameOf={nameOf}
          canBid={myTurn}
          choice={choice}
          pending={pending}
          onChoose={setPicked}
          onConfirm={confirm}
        />
      ) : null}
      {view.phase === "trump" ? (
        myTurn ? (
          <TrumpPicker choice={choice} pending={pending} onChoose={setPicked} onConfirm={confirm} />
        ) : (
          <p className="rounded-xl bg-surface p-3 text-sm text-secondary" data-testid="trump-wait">
            {view.contract ? t.chooses(nameOf(view.contract.seat)) : ""}
          </p>
        )
      ) : null}

      <ScorePanel
        title={t.scorePanel}
        summary={seats.map((seat) => t.scoreSummary(nameOf(seat), view.scores[seat] ?? 0)).join(" · ")}
      >
        <ScoreTable view={view} nameOf={nameOf} />
      </ScorePanel>
    </div>
  );
}
