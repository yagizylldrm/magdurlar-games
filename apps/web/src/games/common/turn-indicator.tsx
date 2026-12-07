import type { GameStateMessage } from "@magdurlar/shared";
import { useFx } from "@/components/game/feedback.tsx";

/** Polite live region announcing whose turn it is. Keep `data-testid="turn-indicator"` (e2e relies on it). */
export function TurnIndicator({
  message,
  activeSeat,
  nameOf,
  announce = true,
}: {
  message: GameStateMessage;
  /** Seat expected to act now, or null when nobody is (e.g. between hands). */
  activeSeat: number | null;
  nameOf: (seat: number) => string;
  /** False when the board has its own live status region, so the turn is not read out twice. */
  announce?: boolean;
}) {
  const turnFx = useFx("turn");
  const myTurn = message.seat !== null && activeSeat === message.seat && message.status === "ACTIVE";
  return (
    <span
      role={announce ? "status" : undefined}
      aria-live={announce ? "polite" : undefined}
      data-testid="turn-indicator"
      className={turnFx?.event.mine ? "fx-ring -mx-1 rounded-full px-1" : undefined}
    >
      {message.status !== "ACTIVE"
        ? "Oyun bitti"
        : myTurn
          ? "Sıra sende"
          : activeSeat !== null
            ? `Sıra: ${nameOf(activeSeat)}`
            : ""}
    </span>
  );
}
