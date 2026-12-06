import { Link } from "react-router";
import { HeroArt } from "@/components/art/hero-art.tsx";
import { GameCard } from "@/components/game-card.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { useMe } from "@/lib/auth.ts";
import { useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

export function LandingPage() {
  usePageTitle("Arkadaşlarla masa oyunları");
  const me = useMe();
  const games = useGames();
  const signedIn = Boolean(me.data);

  return (
    <div className="flex flex-col gap-14 sm:gap-20">
      <section className="grid items-center gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
        <div className="flex flex-col gap-6">
          <p className="text-sm font-medium tracking-wide text-accent uppercase">Okey · Tavla · Batak · Pişti</p>
          <h1 className="text-5xl leading-[1.05] font-black tracking-tight text-fg sm:text-7xl">
            Masaya otur,
            <br />
            el dağıtılsın.
          </h1>
          <p className="max-w-lg text-lg text-secondary">
            Sekiz klasik masa oyunu, arkadaşlarınla aynı odada. Hesap aç, masa kur, altı haneli kodu paylaş; herkes
            hazır olunca oyun başlar.
          </p>
          <div className="flex flex-wrap gap-3">
            {signedIn ? (
              <Link to="/lobi" className={buttonVariants({ size: "lg" })}>
                Lobiye git
              </Link>
            ) : (
              <>
                <Link to="/kayit" className={buttonVariants({ size: "lg" })}>
                  Hesap oluştur
                </Link>
                <Link to="/giris" className={buttonVariants({ size: "lg", variant: "secondary" })}>
                  Giriş yap
                </Link>
              </>
            )}
          </div>
        </div>
        <HeroArt className="mx-auto w-full max-w-xl" />
      </section>

      <section aria-labelledby="oyunlar-baslik" className="flex flex-col gap-6">
        <h2 id="oyunlar-baslik" className="text-2xl sm:text-3xl">
          Masadaki oyunlar
        </h2>
        {games.data ? (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4">
            {games.data
              .filter((g) => !g.testOnly)
              .map((game) => (
                <li key={game.id}>
                  <GameCard game={game} />
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-muted">{games.isError ? "Oyun listesi yüklenemedi." : "Oyunlar yükleniyor…"}</p>
        )}
      </section>
    </div>
  );
}
