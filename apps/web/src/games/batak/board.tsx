import {
  type BatakPlayerView,
  type BatakView,
  isBatakPlayerView,
  isBatakView,
  mustBid,
  nextMinBid,
} from "@magdurlar/shared/games/batak";
import { type CardCode, SUIT_LABEL, SUIT_SYMBOL, SUITS, type Suit } from "@magdurlar/shared/games/cards";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { PlayingCard } from "../cards/playing-card.tsx";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";

const PHASE_LABEL = {
  bidding: "İhale",
  trump: "Koz seçimi",
  playing: "Oyun",
  handOver: "El bitti",
  complete: "Oyun bitti",
} as const;

/** Seats sit counter-clockwise around the table: me at the bottom, then right, top, left. */
const POSITION = ["right", "top", "left"] as const;
const POSITION_CLASS = {
  bottom: "col-start-2 row-start-3",
  top: "col-start-2 row-start-1",
  left: "col-start-1 row-start-2",
  right: "col-start-3 row-start-2",
} as const;

function suitText(suit: Suit): string {
  return `${SUIT_SYMBOL[suit]} ${SUIT_LABEL[suit]}`;
}

function SeatPanel({
  seat,
  view,
  nameOf,
  mySeat,
  className,
}: {
  seat: number;
  view: BatakView;
  nameOf: (seat: number) => string;
  mySeat: number | null;
  className?: string;
}) {
  const active = view.turn === seat;
  const team = view.teams[seat];
  return (
    <li
      data-testid="seat-panel"
      data-seat={seat}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex flex-col items-center gap-0.5 rounded-md border bg-felt-900 px-3 py-2 text-center text-sm",
        active ? "border-brass-400" : "border-line",
        className,
      )}
    >
      <span className={active ? "font-medium text-brass-300" : "text-cream-100"}>
        {nameOf(seat)}
        {seat === mySeat ? " (sen)" : ""}
      </span>
      <span className="text-xs text-cream-500">
        {view.handCounts[seat] ?? 0} kart · {view.tricksWon[seat] ?? 0} el
        {team !== null && team !== undefined ? ` · Takım ${team + 1}` : ""}
      </span>
      <span className="text-xs text-cream-500">
        {view.dealer === seat ? "Dağıtıcı" : ""}
        {view.contract?.seat === seat ? `${view.dealer === seat ? " · " : ""}İhale: ${view.contract.bid}` : ""}
      </span>
    </li>
  );
}

function ScoreTable({ view, nameOf }: { view: BatakView; nameOf: (seat: number) => string }) {
  const seats = view.scores.map((_, seat) => seat);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="score-table">
        <caption className="mb-1 text-left text-sm text-cream-500">Puan tablosu</caption>
        <thead>
          <tr className="text-cream-500">
            <th scope="col" className="px-2 py-1 text-left font-normal">
              Oyuncu
            </th>
            {view.handResults.map((r) => (
              <th key={r.hand} scope="col" className="px-2 py-1 text-right font-normal">
                {r.hand}. el
              </th>
            ))}
            <th scope="col" className="px-2 py-1 text-right font-normal">
              Toplam
            </th>
          </tr>
        </thead>
        <tbody>
          {seats.map((seat) => (
            <tr key={seat} data-testid="score-row" data-seat={seat} className="border-t border-line">
              <th scope="row" className="px-2 py-1 text-left font-normal text-cream-100">
                {nameOf(seat)}
              </th>
              {view.handResults.map((r) => (
                <td key={r.hand} className="px-2 py-1 text-right text-cream-300">
                  {r.points[seat] ?? 0}
                </td>
              ))}
              <td className="px-2 py-1 text-right font-medium text-cream-50" data-testid="score-total">
                {view.scores[seat] ?? 0}
              </td>
            </tr>
          ))}
          {view.teamScores ? (
            <tr className="border-t border-line text-cream-300" data-testid="team-scores">
              <th scope="row" className="px-2 py-1 text-left font-normal">
                Takımlar
              </th>
              <td colSpan={view.handResults.length + 1} className="px-2 py-1 text-right">
                {Object.entries(view.teamScores)
                  .map(([team, total]) => `Takım ${Number(team) + 1}: ${total}`)
                  .join(" · ")}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function AuctionBar({
  view,
  nameOf,
  canBid,
  pending,
  onAction,
}: {
  view: BatakView;
  nameOf: (seat: number) => string;
  canBid: boolean;
  pending: boolean;
  onAction: BoardProps["onAction"];
}) {
  const auction = view.auction;
  const min = nextMinBid(view);
  const amounts = Array.from({ length: Math.max(0, 13 - min + 1) }, (_, i) => min + i);
  return (
    <section aria-label="İhale" data-testid="auction-bar" className="flex flex-col gap-2">
      <p className="text-sm text-cream-300">
        {auction?.highestBid != null && auction.highestSeat !== null
          ? `En yüksek ihale: ${auction.highestBid} (${nameOf(auction.highestSeat)})`
          : "Henüz ihale verilmedi."}
        {auction && auction.passed.length > 0 ? ` · Pas: ${auction.passed.map((s) => nameOf(s)).join(", ")}` : ""}
      </p>
      {canBid ? (
        <div className="flex flex-wrap gap-2">
          {amounts.map((amount) => (
            <Button
              key={amount}
              size="sm"
              disabled={pending}
              aria-label={`${amount} ihale ver`}
              data-testid={`bid-${amount}`}
              onClick={() => onAction({ type: "bid", amount })}
            >
              {amount}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || mustBid(view)}
            aria-label="Pas geç"
            data-testid="bid-pass"
            onClick={() => onAction({ type: "pass" })}
          >
            Pas
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function TrumpPicker({ pending, onAction }: { pending: boolean; onAction: BoardProps["onAction"] }) {
  return (
    <section aria-label="Koz seçimi" data-testid="trump-picker" className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-cream-300">Kozu seçin:</span>
      {SUITS.map((suit) => (
        <Button
          key={suit}
          size="sm"
          variant="secondary"
          disabled={pending}
          aria-label={`Koz: ${SUIT_LABEL[suit]}`}
          data-testid={`trump-${suit}`}
          onClick={() => onAction({ type: "trump", suit })}
        >
          {suitText(suit)}
        </Button>
      ))}
    </section>
  );
}

function Hand({
  view,
  myTurn,
  pending,
  onAction,
}: {
  view: BatakPlayerView;
  myTurn: boolean;
  pending: boolean;
  onAction: BoardProps["onAction"];
}) {
  const legal = new Set<CardCode>(view.legalCards);
  const canPlay = myTurn && view.phase === "playing" && !pending;
  return (
    <section aria-label="Elindeki kartlar" className="flex flex-col gap-2">
      <h3 className="text-sm text-cream-500">Elindeki kartlar</h3>
      <ul className="flex min-h-20 flex-wrap gap-2" data-testid="my-hand">
        {view.hand.map((card) => (
          <li key={card}>
            <PlayingCard
              code={card}
              testId="hand-card"
              onSelect={() => onAction({ type: "play", card })}
              disabled={!canPlay || !legal.has(card)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function BatakBoard({ message, nameOf, onAction, pending }: BoardProps) {
  const view = message.view;
  if (!isBatakView(view)) {
    return <p className="text-cream-300">Masa verisi okunamadı.</p>;
  }
  const mySeat = message.seat;
  const active = message.status === "ACTIVE" && view.phase !== "complete";
  const myTurn = active && mySeat !== null && view.turn === mySeat;
  const bottom = mySeat ?? 0;
  const around = [
    ...POSITION.map((position, i) => ({ position, seat: (bottom + 1 + i) % 4 })),
    { position: "bottom" as const, seat: bottom },
  ];
  const title = view.variant === "esli" ? "Eşli Batak" : "İhaleli Batak";

  return (
    <div className="flex flex-col gap-5" data-testid="batak-table" data-phase={view.phase}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span data-testid="batak-status">
          {title} · El {view.handNumber}/{view.hands} · {PHASE_LABEL[view.phase]}
          {view.trump ? ` · Koz: ${suitText(view.trump)}` : ""}
          {view.trump ? (view.trumpBroken ? " (kırıldı)" : " (kırılmadı)") : ""}
        </span>
        <TurnIndicator message={message} activeSeat={active ? view.turn : null} nameOf={nameOf} />
      </div>

      <div className="grid grid-cols-3 grid-rows-[auto_auto_auto] items-center gap-3">
        <ul className="contents" aria-label="Oyuncular">
          {around.map(({ position, seat }) => (
            <SeatPanel
              key={seat}
              seat={seat}
              view={view}
              nameOf={nameOf}
              mySeat={mySeat}
              className={POSITION_CLASS[position]}
            />
          ))}
        </ul>
        <section
          aria-label="Ortadaki kartlar"
          data-testid="trick"
          className="col-start-2 row-start-2 flex min-h-28 flex-wrap items-center justify-center gap-2 rounded-lg border border-line bg-felt-950 p-3"
        >
          {view.trick.length === 0 ? (
            view.lastTrick ? (
              <>
                <span className="w-full text-center text-xs text-cream-500">
                  Son el: {nameOf(view.lastTrick.winner)} aldı
                </span>
                {view.lastTrick.cards.map((t) => (
                  <figure key={t.seat} className="flex flex-col items-center gap-1 opacity-70" data-seat={t.seat}>
                    <PlayingCard code={t.card} size="sm" testId="last-trick-card" />
                    <figcaption className="text-xs text-cream-500">{nameOf(t.seat)}</figcaption>
                  </figure>
                ))}
              </>
            ) : (
              <span className="text-xs text-cream-500">Masa boş</span>
            )
          ) : (
            view.trick.map((t) => (
              <figure key={t.seat} className="flex flex-col items-center gap-1" data-seat={t.seat}>
                <PlayingCard code={t.card} size="sm" testId="trick-card" />
                <figcaption className="text-xs text-cream-500">{nameOf(t.seat)}</figcaption>
              </figure>
            ))
          )}
        </section>
      </div>

      {view.phase === "bidding" ? (
        <AuctionBar view={view} nameOf={nameOf} canBid={myTurn} pending={pending} onAction={onAction} />
      ) : null}
      {view.phase === "trump" ? (
        myTurn ? (
          <TrumpPicker pending={pending} onAction={onAction} />
        ) : (
          <p className="text-sm text-cream-300" data-testid="trump-wait">
            {view.contract ? `${nameOf(view.contract.seat)} kozu seçiyor.` : ""}
          </p>
        )
      ) : null}

      {isBatakPlayerView(view) ? <Hand view={view} myTurn={myTurn} pending={pending} onAction={onAction} /> : null}

      <ScoreTable view={view} nameOf={nameOf} />
    </div>
  );
}
