import type { GameListItem } from "@magdurlar/shared";
import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { categoryLabel, gameDescription, gameName, playerRange } from "@/lib/games.ts";
import { GameArt, hasGameArt } from "./art/game-art.tsx";

/**
 * Catalog entry: its own illustration, name and one line of facts. No border and no nested panel; the artwork
 * sits on a single flat surface. A "Yakında" label appears only when the server reports the game unavailable.
 */
export function GameCard({ game, action }: { game: GameListItem; action?: ReactNode }) {
  const t = useT();
  const facts = [
    categoryLabel(t, game.category),
    playerRange(t, game.minPlayers, game.maxPlayers),
    game.teams ? t.app.catalog.teams : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="flex h-full flex-col gap-3" data-testid={`game-${game.id}`}>
      <div className="overflow-hidden rounded-lg bg-surface p-2 sm:p-3">
        {hasGameArt(game.id) ? <GameArt id={game.id} className="w-full" /> : <div className="aspect-4/3" />}
      </div>
      <div className="flex flex-1 flex-col gap-1">
        <h3 className="flex items-baseline gap-2 text-base sm:text-lg">
          {gameName(t, game)}
          {game.available ? null : <span className="text-xs font-medium text-warning">{t.app.catalog.soon}</span>}
        </h3>
        <p className="text-xs text-muted sm:text-sm">{facts}</p>
        <p className="hidden text-sm text-secondary sm:block">{gameDescription(t, game)}</p>
      </div>
      {action}
    </article>
  );
}
