import { Link } from "react-router";
import { GameCard } from "@/components/game-card.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

export function GamesPage() {
  usePageTitle("Oyunlar");
  const games = useGames();
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl text-cream-50">Oyunlar</h1>
        <p className="max-w-2xl text-cream-300">
          “Yakında” işaretli oyunlar için oda kurup arkadaşlarını toplayabilirsin; kurallar tamamlandığında aynı odadan
          başlatabileceksin.
        </p>
      </div>
      {games.isPending ? <Spinner /> : null}
      {games.isError ? <Notice tone="error">Oyun listesi yüklenemedi.</Notice> : null}
      {games.data ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {games.data.map((game) => (
            <li key={game.id}>
              <GameCard
                game={game}
                action={
                  <Link
                    to={`/lobi?oyun=${encodeURIComponent(game.id)}`}
                    className="inline-flex h-9 items-center justify-center rounded-md border border-line bg-felt-700 px-3 text-sm font-medium text-cream-50 hover:bg-felt-600"
                  >
                    {game.name} için oda kur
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
