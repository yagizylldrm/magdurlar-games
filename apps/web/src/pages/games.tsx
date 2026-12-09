import { Link } from "react-router";
import { GameCard } from "@/components/game-card.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { useT } from "@/i18n/index.ts";
import { gameName, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

export function GamesPage() {
  const t = useT();
  usePageTitle(t.app.gamesPage.title);
  const games = useGames();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl">{t.app.gamesPage.title}</h1>
        <p className="max-w-2xl text-secondary">{t.app.gamesPage.lead}</p>
      </div>
      {games.isPending ? <Spinner /> : null}
      {games.isError ? <Notice tone="error">{t.app.gamesPage.failed}</Notice> : null}
      {games.data ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4">
          {games.data.map((game) => (
            <li key={game.id}>
              <GameCard
                game={game}
                action={
                  <div className="flex flex-col gap-1.5">
                    <Link
                      to={`/lobi?oyun=${encodeURIComponent(game.id)}`}
                      aria-label={t.app.gamesPage.createFor(gameName(t, game))}
                      className={buttonVariants({ variant: "secondary", size: "sm", className: "w-full" })}
                    >
                      {t.app.gamesPage.create}
                    </Link>
                    <Link
                      to={`/nasil-oynanir#${game.id}`}
                      aria-label={t.app.gamesPage.howToLabel(gameName(t, game))}
                      className="text-center text-xs text-accent underline underline-offset-4"
                    >
                      {t.app.gamesPage.howTo}
                    </Link>
                  </div>
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
