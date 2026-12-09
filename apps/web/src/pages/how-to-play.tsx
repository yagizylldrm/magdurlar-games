import { useEffect } from "react";
import { useLocation } from "react-router";
import { useT } from "@/i18n/index.ts";
import { gameNameById } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";

/** Order of the games on the page. The ids are the stable catalogue ids. */
export const HOW_TO_GAMES = [
  "pisti",
  "satranc",
  "dama",
  "tavla",
  "okey",
  "okey-101",
  "ihaleli-batak",
  "esli-batak",
] as const;

function List({ items }: { items: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-secondary">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** Public, no account: concise rules of every game, in the current language. Each game has an anchor. */
export function HowToPlayPage() {
  const t = useT();
  const h = t.howto;
  const { hash } = useLocation();
  usePageTitle(h.title);
  // The page is loaded lazily, so the browser's own hash scrolling has nothing to land on yet.
  useEffect(() => {
    if (!hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: "start" });
  }, [hash]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8" data-testid="how-to-play">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl sm:text-4xl">{h.title}</h1>
        <p className="text-secondary">{h.lead}</p>
        <nav aria-label={h.jump}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {HOW_TO_GAMES.map((id) => (
              <li key={id}>
                <a href={`#${id}`} className="rounded-sm text-accent underline underline-offset-4">
                  {gameNameById(t, id)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      {HOW_TO_GAMES.map((id) => {
        const g = h.games[id];
        const name = gameNameById(t, id);
        return (
          <section
            key={id}
            id={id}
            aria-labelledby={`${id}-title`}
            data-testid={`howto-${id}`}
            className="flex scroll-mt-20 flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:p-5"
          >
            <h2 id={`${id}-title`} className="text-2xl">
              {name}
            </h2>
            <Block title={h.sections.goal}>
              <p className="text-secondary">{g.goal}</p>
            </Block>
            <Block title={h.sections.players}>
              <p className="text-secondary">{g.players}</p>
            </Block>
            <Block title={h.sections.turn}>
              <List items={g.turn} />
            </Block>
            <Block title={h.sections.rules}>
              <List items={g.rules} />
            </Block>
            <Block title={h.sections.scoring}>
              <List items={g.scoring} />
            </Block>
            <Block title={h.sections.options}>
              <List items={g.options} />
            </Block>
            <Block title={h.sections.controls}>
              <List items={g.controls} />
            </Block>
            <a href="#top" className="self-start text-sm text-accent underline underline-offset-4">
              {h.backToTop}
            </a>
          </section>
        );
      })}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </div>
  );
}
