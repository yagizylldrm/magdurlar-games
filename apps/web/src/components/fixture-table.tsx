import type { GameStateMessage } from "@magdurlar/shared";
import { Button } from "./ui/button.tsx";

/**
 * Client-side shape of the test fixture game's player view. Declared here on purpose:
 * apps/web never imports game packages.
 */
interface FixtureView {
  phase: "bidding" | "playing" | "complete";
  round: number;
  rounds: number;
  turn: number | null;
  handCounts: number[];
  trick: { seat: number; card: number }[];
  tricksWon: number[];
  scores: number[];
  auction: {
    activeSeat: number | null;
    highestBid: number | null;
    highestSeat: number | null;
    passed: number[];
  } | null;
  contract: { seat: number; bid: number } | null;
  hand?: number[];
}

export function isFixtureView(view: unknown): view is FixtureView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return typeof v.phase === "string" && Array.isArray(v.handCounts) && Array.isArray(v.scores);
}

export function FixtureTable({
  message,
  view,
  nameOf,
  onAction,
  pending,
}: {
  message: GameStateMessage;
  view: FixtureView;
  nameOf: (seat: number) => string;
  onAction: (action: Record<string, unknown>) => void;
  pending: boolean;
}) {
  const mySeat = message.seat;
  const hand = view.hand ?? [];
  const biddingSeat = view.phase === "bidding" ? (view.auction?.activeSeat ?? null) : null;
  const activeSeat = biddingSeat ?? (view.phase === "playing" ? view.turn : null);
  const myTurn = mySeat !== null && activeSeat === mySeat && message.status === "ACTIVE";
  const minBid = Math.max(1, (view.auction?.highestBid ?? 0) + 1);
  const maxBid = hand.length;

  return (
    <div className="flex flex-col gap-5" data-testid="fixture-table">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span>
          El {view.round}/{view.rounds} ·{" "}
          {view.phase === "bidding" ? "İhale" : view.phase === "playing" ? "Oyun" : "Bitti"}
        </span>
        <span role="status" aria-live="polite" data-testid="turn-indicator">
          {message.status !== "ACTIVE"
            ? "Oyun bitti"
            : myTurn
              ? "Sıra sende"
              : activeSeat !== null
                ? `Sıra: ${nameOf(activeSeat)}`
                : ""}
        </span>
      </div>

      <ul className="grid gap-2 sm:grid-cols-2">
        {view.handCounts.map((count, seat) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
            key={seat}
            className="flex items-center justify-between rounded-md border border-line bg-felt-900 px-3 py-2 text-sm"
            aria-current={activeSeat === seat ? "true" : undefined}
          >
            <span className={activeSeat === seat ? "font-medium text-brass-300" : "text-cream-100"}>
              {nameOf(seat)}
              {seat === mySeat ? " (sen)" : ""}
            </span>
            <span className="text-cream-500">
              {count} kart · {view.tricksWon[seat] ?? 0} el · {view.scores[seat] ?? 0} puan
            </span>
          </li>
        ))}
      </ul>

      <div className="rounded-lg border border-line bg-felt-950 p-4">
        <h3 className="text-sm text-cream-500">Ortadaki kartlar</h3>
        <ul className="mt-2 flex min-h-12 flex-wrap gap-2">
          {view.trick.map((t) => (
            <li key={`${t.seat}-${t.card}`} className="rounded border border-line bg-felt-800 px-3 py-2 text-sm">
              <span className="font-mono text-cream-50">{t.card}</span>
              <span className="ml-2 text-cream-500">{nameOf(t.seat)}</span>
            </li>
          ))}
        </ul>
        {view.contract ? (
          <p className="mt-2 text-xs text-cream-500">
            Kontrat: {nameOf(view.contract.seat)} · {view.contract.bid}
          </p>
        ) : null}
      </div>

      {mySeat !== null ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm text-cream-500">Elindeki kartlar</h3>
          <ul className="flex flex-wrap gap-2" data-testid="my-hand">
            {hand.map((card) => (
              <li key={card}>
                <Button
                  variant="secondary"
                  className="h-14 w-12 font-mono text-base"
                  disabled={!myTurn || view.phase !== "playing" || pending}
                  onClick={() => onAction({ type: "play", card })}
                  aria-label={`Kart ${card} oyna`}
                  data-testid="hand-card"
                >
                  {card}
                </Button>
              </li>
            ))}
          </ul>
          {myTurn && view.phase === "bidding" ? (
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">İhale</legend>
              {Array.from({ length: Math.max(0, maxBid - minBid + 1) }, (_, i) => minBid + i).map((amount) => (
                <Button key={amount} size="sm" onClick={() => onAction({ type: "bid", amount })} disabled={pending}>
                  {amount} de
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => onAction({ type: "pass" })} disabled={pending}>
                Pas
              </Button>
            </fieldset>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
