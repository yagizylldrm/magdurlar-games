import { GAME_CATALOG, type GameListItem } from "@magdurlar/shared";
import { DomainError } from "../errors.ts";
import type { GameLauncher, GameLimits } from "./launcher.ts";

/** Launcher with no playable games: rooms can be created for catalog games, but not started. */
export class CatalogOnlyLauncher implements GameLauncher {
  limits(gameId: string): GameLimits | null {
    const entry = GAME_CATALOG.find((g) => g.id === gameId);
    return entry ? { minPlayers: entry.minPlayers, maxPlayers: entry.maxPlayers } : null;
  }

  isAvailable(): boolean {
    return false;
  }

  listGames(): GameListItem[] {
    return GAME_CATALOG.map((g) => ({ ...g, available: false, testOnly: false }));
  }

  async start(): Promise<{ gameSessionId: string }> {
    throw new DomainError("GAME_NOT_AVAILABLE", "Bu oyun henüz oynanabilir değil.");
  }

  async afterStart(): Promise<void> {}

  async abortActive(): Promise<string | null> {
    return null;
  }

  async afterAbort(): Promise<void> {}
}
