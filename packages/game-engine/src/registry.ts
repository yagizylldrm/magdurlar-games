import type { AnyGameDefinition, SeatInfo } from "./types.ts";

export interface RegisteredGame {
  definition: AnyGameDefinition;
  testOnly: boolean;
}

export class GameRegistry {
  private readonly games = new Map<string, RegisteredGame>();

  register(definition: AnyGameDefinition, options: { testOnly?: boolean } = {}): void {
    if (this.games.has(definition.id)) throw new Error(`game already registered: ${definition.id}`);
    if (definition.minPlayers < 1 || definition.maxPlayers < definition.minPlayers) {
      throw new Error(`invalid player limits for ${definition.id}`);
    }
    this.games.set(definition.id, { definition, testOnly: options.testOnly ?? false });
  }

  get(id: string): RegisteredGame | undefined {
    return this.games.get(id);
  }

  has(id: string): boolean {
    return this.games.has(id);
  }

  list(): RegisteredGame[] {
    return [...this.games.values()];
  }
}

export function createRegistry(options: {
  production: boolean;
  games: AnyGameDefinition[];
  testGames?: AnyGameDefinition[];
  includeTestGames: boolean;
}): GameRegistry {
  if (options.production && options.includeTestGames) throw new Error("test games cannot be registered in production");
  const registry = new GameRegistry();
  for (const game of options.games) registry.register(game);
  if (options.includeTestGames) for (const game of options.testGames ?? []) registry.register(game, { testOnly: true });
  return registry;
}

/** Seat infos with team assignment for a definition and config. */
export function buildSeats(definition: AnyGameDefinition, config: unknown, seats: readonly number[]): SeatInfo[] {
  const teams = definition.assignTeams?.(config, seats.length) ?? seats.map(() => null);
  return seats.map((seat, index) => ({ seat, team: teams[index] ?? null }));
}
