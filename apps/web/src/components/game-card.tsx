import type { GameListItem } from "@magdurlar/shared";
import { Dices, LayoutGrid, Spade } from "lucide-react";
import type { ReactNode } from "react";
import { CATEGORY_LABEL, playerRange } from "@/lib/games.ts";
import { Badge } from "./ui/badge.tsx";

const ICON = { tile: LayoutGrid, board: Dices, card: Spade } as const;

export function GameCard({ game, action }: { game: GameListItem; action?: ReactNode }) {
  const Icon = ICON[game.category];
  return (
    <article
      className="flex h-full flex-col gap-4 rounded-lg border border-line bg-felt-800 p-5"
      data-testid={`game-${game.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-10 place-items-center rounded-md bg-felt-700 text-brass-300">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        {game.available ? (
          <Badge tone="ok">{game.testOnly ? "Test oyunu" : "Oynanabilir"}</Badge>
        ) : (
          <Badge tone="brass">Yakında</Badge>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <h3 className="font-display text-xl text-cream-50">{game.name}</h3>
        <p className="text-sm text-cream-300">{game.description}</p>
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-cream-500">
        <div>
          <dt className="sr-only">Tür</dt>
          <dd>{CATEGORY_LABEL[game.category]}</dd>
        </div>
        <div>
          <dt className="sr-only">Oyuncu sayısı</dt>
          <dd>{playerRange(game.minPlayers, game.maxPlayers)}</dd>
        </div>
        {game.teams ? (
          <div>
            <dt className="sr-only">Takım</dt>
            <dd>Eşli</dd>
          </div>
        ) : null}
      </dl>
      {action}
    </article>
  );
}
