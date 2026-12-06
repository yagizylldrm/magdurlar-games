import type { GameStateMessage } from "@magdurlar/shared";
import { useFx } from "@/components/game/feedback.tsx";

/** Polite live region announcing whose turn it is. Keep `data-testid="turn-indicator"` (e2e relies on it). */
export function TurnIndicator({
  message,
  activeSeat,
  nameOf,
}: {
  message: GameStateMessage;
  /** Seat expected to act now, or null when nobody is (e.g. between hands). */
  activeSeat: number | null;
  nameOf: (seat: number) => string;
}) {
  const turnFx = useFx("turn");
  const myTurn = message.seat !== null && activeSeat === message.seat && message.status === "ACTIVE";
  return (
    <span
      key={turnFx?.token ?? 0}
      role="status"
      aria-live="polite"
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
