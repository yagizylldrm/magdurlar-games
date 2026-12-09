import type { GameCategory, GameListItem } from "@magdurlar/shared";
import { useQuery } from "@tanstack/react-query";
import type { Messages } from "@/i18n/index.ts";
import { api } from "./api.ts";

export function useGames() {
  return useQuery({
    queryKey: ["games"],
    queryFn: async () => (await api.games()).games,
    staleTime: 5 * 60_000,
  });
}

export function findGame(games: GameListItem[] | undefined, id: string): GameListItem | undefined {
  return games?.find((g) => g.id === id);
}

/** Display name in the current language. The catalogue's own (Turkish) name is the fallback for unknown ids. */
export function gameName(m: Messages, game: { id: string; name: string }): string {
  return Object.hasOwn(m.app.games.names, game.id)
    ? m.app.games.names[game.id as keyof typeof m.app.games.names]
    : game.name;
}

export function gameNameById(m: Messages, id: string, fallback = id): string {
  return gameName(m, { id, name: fallback });
}

export function gameDescription(m: Messages, game: { id: string; description: string }): string {
  return Object.hasOwn(m.app.games.descriptions, game.id)
    ? m.app.games.descriptions[game.id as keyof typeof m.app.games.descriptions]
    : game.description;
}

export function playerRange(m: Messages, min: number, max: number): string {
  return m.app.catalog.players(min, max);
}

export function categoryLabel(m: Messages, category: GameCategory): string {
  return m.app.catalog.category[category];
}
