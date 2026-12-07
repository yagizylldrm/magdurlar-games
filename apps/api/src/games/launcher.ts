import type { Prisma } from "@magdurlar/database";
import type { GameListItem } from "@magdurlar/shared";

export interface GamePlayer {
  seat: number;
  userId: string;
}

export interface GameLimits {
  minPlayers: number;
  maxPlayers: number;
}

/**
 * Seam between the lobby and the game layer. The lobby owns rooms and seats;
 * the launcher owns game sessions. All tx-taking methods run inside the lobby's
 * room-locked transaction so room status and game session change atomically.
 */
export interface GameLauncher {
  /** Player limits for any known game (catalog or registered test game); null if unknown. */
  limits(gameId: string): GameLimits | null;
  /** Whether a room of this capacity can be played with the game. */
  capacityAllowed(gameId: string, capacity: number): boolean;
  /** True when a server implementation is registered and the game can be started. */
  isAvailable(gameId: string): boolean;
  listGames(): GameListItem[];
  /**
   * Public team of each room seat (index = seat, length = capacity) as the game would assign them if started
   * now; null for no team or an empty seat. Never reads game state.
   */
  teamPlan(gameId: string, config: unknown, memberSeats: readonly number[], capacity: number): (number | null)[];
  /** Validate and normalize rule options for storage on the room; throws VALIDATION_ERROR. */
  normalizeConfig(gameId: string, raw: Record<string, unknown> | undefined): Prisma.InputJsonValue;
  start(
    tx: Prisma.TransactionClient,
    input: { roomId: string; gameId: string; config: unknown; players: GamePlayer[] },
  ): Promise<{ gameSessionId: string }>;
  /** Called after the start transaction commits (broadcast initial projections). */
  afterStart(gameSessionId: string): Promise<void>;
  /** Abort the room's active session, if any. Returns its id. */
  abortActive(tx: Prisma.TransactionClient, roomId: string, reason: string): Promise<string | null>;
  /** Called after the abort transaction commits. */
  afterAbort(gameSessionId: string): Promise<void>;
}
