import { type CardCode, cardLabel } from "@magdurlar/shared/games/cards";
import { isPistiPlayerView, isPistiView, type PistiHandBreakdown, type PistiView } from "@magdurlar/shared/games/pisti";
import { cn } from "@/lib/cn.ts";
import { CardRow, FaceDownRow } from "../cards/card-row.tsx";
import { PlayingCard } from "../cards/playing-card.tsx";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";

/** Seats of one side, e.g. [0, 2] with partners. */
function sideSeats(view: PistiView, side: number): number[] {
  return view.sideOfSeat.flatMap((s, seat) => (s === side ? [seat] : []));
}

function sideName(view: PistiView, side: number, nameOf: (seat: number) => string): string {
  return sideSeats(view, side).map(nameOf).join(" & ");
}

function announcement(view: PistiView, nameOf: (seat: number) => string): string {
  const capture = view.lastCapture;
  if (!capture || capture.pisti === 0) return "";
  return capture.pisti === 20 ? `Vale piştisi! ${nameOf(capture.seat)} +20` : `Pişti! ${nameOf(capture.seat)} +10`;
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
  top: "col-start-2 row-start-1 justify-self-center",
  left: "col-start-1 row-start-2 self-center",
  right: "col-start-3 row-start-2 self-center justify-self-end",
} as const;

function SeatBox({
  view,
  seat,
  nameOf,
  className,
}: {
  view: PistiView;
  seat: number;
  nameOf: (seat: number) => string;
  className?: string;
}) {
  const active = view.turn === seat;
  const count = view.handCounts[seat] ?? 0;
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1 rounded-md border border-line bg-felt-900 px-3 py-2 text-sm",
        active && "border-brass-400",
        className,
      )}
      aria-current={active ? "true" : undefined}
      data-testid={`seat-${seat}`}
    >
      <span className={active ? "font-medium text-brass-300" : "text-cream-100"}>
        {nameOf(seat)}
        {view.dealer === seat ? " · dağıtan" : ""}
      </span>
      <FaceDownRow count={count} label={`${nameOf(seat)}: ${count} kapalı kart`} testId={`seat-${seat}-hand`} />
    </div>
  );
}

function Breakdown({ row }: { row: PistiHandBreakdown }) {
  return (
    <>
      <td className="px-2 py-1 text-right">{row.cards}</td>
      <td className="px-2 py-1 text-right">{row.aces + row.vales + row.clubTwo + row.diamondTen}</td>
      <td className="px-2 py-1 text-right">{row.majority}</td>
      <td className="px-2 py-1 text-right">{row.pisti + row.valePisti}</td>
      <td className="px-2 py-1 text-right font-medium text-cream-50">{row.total}</td>
    </>
  );
}

export default function PistiBoard({ message, nameOf, onAction, pending }: BoardProps) {
  const view = message.view;
  if (!isPistiView(view)) return <p className="text-cream-300">Masa yükleniyor…</p>;
  const mine = isPistiPlayerView(view) ? view : null;
  const mySeat = mine ? mine.seat : null;
  const myTurn = mySeat !== null && view.turn === mySeat && message.status === "ACTIVE";
  const sides = view.scores.map((_, side) => side);
  const said = announcement(view, nameOf);

  const play = (card: CardCode) => onAction({ type: "play", card });

  return (
    <div className="flex flex-col gap-5" data-testid="pisti-board" data-version={message.version}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span>
          {view.handNumber}. el · Hedef {view.targetScore} · Dağıtan {nameOf(view.dealer)}
          {view.seatCount === 4 ? (view.partners ? " · Eşli" : " · Tekli") : ""}
        </span>
        <TurnIndicator message={message} activeSeat={view.turn} nameOf={nameOf} />
      </div>

      <p
        role="status"
        aria-live="polite"
        className="min-h-6 text-center text-lg font-semibold text-brass-300"
        data-testid="pisti-announcement"
      >
        {said ? <span className="inline-block motion-safe:animate-pulse">{said}</span> : null}
      </p>

      {mySeat === null ? (
        <div className="flex flex-wrap justify-center gap-2">
          {view.handCounts.map((_, seat) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
            <SeatBox key={seat} view={view} seat={seat} nameOf={nameOf} />
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-3 grid-rows-2 items-center gap-3">
        {opponentSlots(view, mySeat).map(({ seat, slot }) => (
          <SeatBox key={seat} view={view} seat={seat} nameOf={nameOf} className={SLOT_CLASS[slot]} />
        ))}

        <section
          aria-label="Yerdeki kartlar"
          className="col-start-2 row-start-2 flex flex-col items-center gap-2 rounded-lg border border-line bg-felt-950 p-4"
          data-testid="pile"
          data-count={view.tableCount}
        >
          <div className="flex items-end gap-2">
            {view.faceDownCount > 0 ? (
              <PlayingCard faceDown size="md" label={`${view.faceDownCount} kapalı kart`} testId="pile-face-down" />
            ) : null}
            {view.tableTop ? (
              <PlayingCard
                code={view.tableTop}
                size="lg"
                label={`Yerdeki üst kart: ${cardLabel(view.tableTop)}`}
                testId="table-top"
              />
            ) : (
              <span className="flex h-24 w-16 items-center justify-center rounded-md border border-dashed border-line text-xs text-cream-500">
                Boş
              </span>
            )}
          </div>
          <p className="text-xs text-cream-500">
            Yerde <span data-testid="table-count">{view.tableCount}</span> kart · Destede{" "}
            <span data-testid="stock-count">{view.stockCount}</span> kart
          </p>
        </section>
      </div>

      {mine ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm text-cream-500">Elindeki kartlar</h3>
          <CardRow
            cards={mine.hand}
            label="Elindeki kartlar"
            size="lg"
            onPlay={play}
            disabled={!myTurn || pending}
            testId="my-hand"
            cardTestId="hand-card"
          />
        </div>
      ) : null}

      <section aria-label="Puan durumu" className="rounded-lg border border-line bg-felt-900 p-4" data-testid="scores">
        <h3 className="mb-2 text-sm font-medium text-cream-100">Puanlar</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {sides.map((side) => (
            <li
              key={side}
              className="flex items-center justify-between rounded-md bg-felt-800 px-3 py-2 text-sm"
              data-testid={`side-${side}`}
            >
              <span className="text-cream-100">
                {sideName(view, side, nameOf)}
                {mySeat !== null && view.sideOfSeat[mySeat] === side ? " (sen)" : ""}
              </span>
              <span className="text-cream-300">
                <span className="font-semibold text-cream-50" data-testid={`side-${side}-score`}>
                  {view.scores[side] ?? 0}
                </span>{" "}
                puan · {view.capturedCounts[side] ?? 0} kart · {view.pistis[side]?.normal ?? 0} pişti
                {(view.pistis[side]?.vale ?? 0) > 0 ? ` · ${view.pistis[side]?.vale} vale piştisi` : ""}
              </span>
            </li>
          ))}
        </ul>

        {view.lastHand ? (
          <table className="mt-4 w-full text-sm text-cream-300" data-testid="last-hand">
            <caption className="mb-1 text-left text-xs text-cream-500">{view.lastHand.handNumber}. elin dökümü</caption>
            <thead>
              <tr className="text-xs text-cream-500">
                <th scope="col" className="px-2 py-1 text-left">
                  Taraf
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  Kart
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  As/Vale/♣2/♦10
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  Çoğunluk
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  Pişti
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  Toplam
                </th>
              </tr>
            </thead>
            <tbody>
              {view.lastHand.sides.map((row, side) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: sides are positional and stable
                <tr key={side} className="border-t border-line">
                  <th scope="row" className="px-2 py-1 text-left font-normal text-cream-100">
                    {sideName(view, side, nameOf)}
                  </th>
                  <Breakdown row={row} />
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </div>
  );
}
