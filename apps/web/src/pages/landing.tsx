import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { GameCard } from "@/components/game-card.tsx";
import { useMe } from "@/lib/auth.ts";
import { useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

const STEPS = [
  { title: "Hesabını aç", text: "Bir kullanıcı adı ve şifre yeterli. E-posta istemiyoruz." },
  { title: "Masanı kur", text: "Oyunu seç, odayı herkese açık ya da yalnızca kodla katılınabilir yap." },
  { title: "Kodu paylaş", text: "Arkadaşların altı haneli kodla oturur; herkes hazır olunca el dağıtılır." },
];

export function LandingPage() {
  usePageTitle("Arkadaşlarla masa oyunları");
  const me = useMe();
  const games = useGames();
  const signedIn = Boolean(me.data);

  return (
    <div className="flex flex-col gap-16 sm:gap-20">
      <section className="grid gap-10 pt-4 lg:grid-cols-[1.2fr_1fr] lg:items-end">
        <div className="flex flex-col gap-6">
          <p className="text-sm font-medium tracking-wide text-brass-300 uppercase">Okey · Tavla · Batak · Pişti</p>
          <h1 className="font-display text-4xl leading-tight text-cream-50 sm:text-6xl">
            Masaya otur,
            <br />
            el dağıtılsın.
          </h1>
          <p className="max-w-xl text-lg text-cream-300">
            Mağdurlar; okey, tavla, batak ve pişti gibi sevdiğimiz oyunları arkadaşlarla çevrim içi oynamak için
            kurduğumuz açık kaynak bir masa. Reklam yok, takip yok, kendi sunucumuzda.
          </p>
          <div className="flex flex-wrap gap-3">
            {signedIn ? (
              <Link
                to="/lobi"
                className="inline-flex h-12 items-center gap-2 rounded-md bg-brass-400 px-6 font-medium text-felt-950 hover:bg-brass-300"
              >
                Lobiye git <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  to="/kayit"
                  className="inline-flex h-12 items-center rounded-md bg-brass-400 px-6 font-medium text-felt-950 hover:bg-brass-300"
                >
                  Hesap oluştur
                </Link>
                <Link
                  to="/giris"
                  className="inline-flex h-12 items-center rounded-md border border-line bg-felt-800 px-6 font-medium text-cream-50 hover:bg-felt-700"
                >
                  Giriş yap
                </Link>
              </>
            )}
          </div>
        </div>
        <ol className="grid gap-px overflow-hidden rounded-lg border border-line bg-line">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 bg-felt-800 p-5">
              <span className="font-display text-2xl text-brass-300" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <h2 className="font-medium text-cream-50">{step.title}</h2>
                <p className="mt-1 text-sm text-cream-300">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="oyunlar-baslik" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="oyunlar-baslik" className="font-display text-2xl text-cream-50 sm:text-3xl">
            Masadaki oyunlar
          </h2>
          <p className="text-sm text-cream-500">Oyunlar hazır oldukça açılıyor. Altyapı ve lobi şimdiden çalışıyor.</p>
        </div>
        {games.data ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {games.data
              .filter((g) => !g.testOnly)
              .map((game) => (
                <li key={game.id}>
                  <GameCard game={game} />
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-cream-500">{games.isError ? "Oyun listesi yüklenemedi." : "Oyunlar yükleniyor…"}</p>
        )}
      </section>
    </div>
  );
}
