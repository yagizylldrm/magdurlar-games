import { z } from "zod";

/** Envelope for every player action. The action body is validated by the game's own schema on the server. */
export const GameActionEnvelopeSchema = z.strictObject({
  /** The session the client is acting in; protects against delayed actions landing in a rematch. */
  gameSessionId: z.uuid(),
  actionId: z.uuid(),
  expectedVersion: z.number().int().min(0),
  action: z.unknown(),
});
export type GameActionEnvelope = z.input<typeof GameActionEnvelopeSchema>;

export type GameSessionStatus = "ACTIVE" | "COMPLETED" | "ABORTED";

export interface GameOutcome {
  /** Winning seats (all seats of the winning team in team games). Empty for a draw/abort. */
  winnerSeats: number[];
  /** Final score per seat. */
  scores: Record<number, number>;
  /** Final score per team id, for team games. */
  teamScores?: Record<number, number>;
  reason?: string;
}

/** What a client receives: a projection for its own seat (or spectator view), never raw state. */
export interface GameStateMessage<View = unknown> {
  gameSessionId: string;
  gameId: string;
  /** When the session started (ISO 8601); a newer session always supersedes an older one on the client. */
  startedAt: string;
  version: number;
  status: GameSessionStatus;
  /** Recipient's seat, or null for spectators. */
  seat: number | null;
  /** Public seating: game seat → user (display names come from the room snapshot). */
  players: { seat: number; userId: string }[];
  view: View;
  outcome: GameOutcome | null;
}

export interface GameActionResult {
  version: number;
}
