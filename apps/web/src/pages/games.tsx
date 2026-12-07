import { Link } from "react-router";
import { GameCard } from "@/components/game-card.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

export function GamesPage() {
  usePageTitle("Oyunlar");
  const games = useGames();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl">Oyunlar</h1>
        <p className="max-w-2xl text-secondary">Bir oyun seç, masayı kur, kodu arkadaşlarınla paylaş.</p>
      </div>
      {games.isPending ? <Spinner /> : null}
      {games.isError ? <Notice tone="error">Oyun listesi yüklenemedi.</Notice> : null}
      {games.data ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4">
          {games.data.map((game) => (
            <li key={game.id}>
              <GameCard
                game={game}
                action={
                  <Link
                    to={`/lobi?oyun=${encodeURIComponent(game.id)}`}
                    aria-label={`${game.name} için oda kur`}
                    className={buttonVariants({ variant: "secondary", size: "sm", className: "w-full" })}
                  >
                    Oda kur
                  </Link>
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
