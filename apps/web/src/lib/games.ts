import type { GameCategory, GameListItem } from "@magdurlar/shared";
import { useQuery } from "@tanstack/react-query";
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

export function playerRange(min: number, max: number): string {
  return min === max ? `${min} oyuncu` : `${min}–${max} oyuncu`;
}

export const CATEGORY_LABEL: Record<GameCategory, string> = {
  tile: "Taş oyunu",
  board: "Tahta oyunu",
  card: "Kart oyunu",
};
