import type { GameCatalogEntry, GameOutcome } from "@magdurlar/shared";
import type { z } from "zod";
import type { Rng } from "./rng.ts";

export type { GameOutcome };

export interface SeatInfo {
  seat: number;
  /** Team id for team games, otherwise null. */
  team: number | null;
}

export type RuleErrorCode = "NOT_YOUR_TURN" | "ILLEGAL_ACTION" | "INVALID_STATE";

export type RuleCheck = { ok: true } | { ok: false; code: RuleErrorCode; message: string };

export const ALLOWED: RuleCheck = Object.freeze({ ok: true });

export function reject(code: RuleErrorCode, message: string): RuleCheck {
  return { ok: false, code, message };
}

/**
 * Server-side history record produced by an accepted action. Persisted with the action,
 * may contain hidden information, and is never sent to clients as-is.
 */
export interface EngineEvent {
  type: string;
  payload: Record<string, unknown>;
}

export type GameMeta = Pick<GameCatalogEntry, "name" | "description" | "category" | "teams">;

/**
 * A game's rules: pure functions over JSON-serializable state. No I/O, no clocks, no global randomness
 * (use the injected `rng`). Method syntax keeps definitions assignable to `AnyGameDefinition`.
 */
export interface GameDefinition<Config, State, Action, PlayerView, SpectatorView> {
  readonly id: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  /** Metadata for games outside the shared catalog (e.g. test games). */
  readonly meta?: GameMeta;
  readonly configSchema: z.ZodType<Config>;
  readonly actionSchema: z.ZodType<Action>;

  /** Extra seat-count checks that depend on config (e.g. team games need 4 players). Returns an error message or null. */
  checkSeats?(config: Config, seatCount: number): string | null;
  /** Team assignment for the given seat count and config; null entries mean no team. */
  assignTeams?(config: Config, seatCount: number): (number | null)[];

  setup(ctx: { seats: readonly SeatInfo[]; config: Config; rng: Rng }): State;
  /** Seats allowed to act in this state (turn handling). Empty when the game is over. */
  activeSeats(state: State): readonly number[];
  validate(state: State, seat: number, action: Action): RuleCheck;
  /** Apply a validated action. Receives a private working copy that it may mutate. */
  apply(state: State, seat: number, action: Action, ctx: { rng: Rng }): { state: State; events: EngineEvent[] };
  /** Non-null once the game is complete. */
  outcome(state: State): GameOutcome | null;
  /** Everything `seat` may know. Must not contain other players' hidden information. */
  projectForPlayer(state: State, seat: number): PlayerView;
  /** Public information only. */
  projectForSpectator(state: State): SpectatorView;
}

export type AnyGameDefinition = GameDefinition<unknown, unknown, unknown, unknown, unknown>;

/** Identity helper that keeps full type inference when defining a game. */
export function defineGame<Config, State, Action, PlayerView, SpectatorView>(
  definition: GameDefinition<Config, State, Action, PlayerView, SpectatorView>,
): GameDefinition<Config, State, Action, PlayerView, SpectatorView> {
  return definition;
}
