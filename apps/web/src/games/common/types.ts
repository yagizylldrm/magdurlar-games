import type { GameStateMessage } from "@magdurlar/shared";

/**
 * Props every game board receives. `message.view` is the server projection for this browser (or a
 * spectator view); boards narrow it with their own type guard over `@magdurlar/shared/games/<pkg>` types.
 */
export interface BoardProps {
  message: GameStateMessage;
  /** Display name for a game seat (from the room snapshot). */
  nameOf(seat: number): string;
  /**
   * Sends an action body. The room page adds `gameSessionId`, a fresh `actionId` and `expectedVersion`;
   * boards never send identity, seat or session fields.
   */
  onAction(action: Record<string, unknown>): void;
  /** True while an action is in flight or the socket is not live: disable controls. */
  pending: boolean;
  /** An action of this browser is in flight (a subset of `pending`). */
  sending?: boolean;
  /** This browser's socket is live and synced. */
  connected?: boolean;
}

/** Room-creation options for a game. Emits only keys accepted by the game's strict config schema. */
export interface OptionsProps {
  gameId: string;
  capacity: number;
  value: Record<string, unknown>;
  onChange(value: Record<string, unknown>): void;
  disabled: boolean;
}
