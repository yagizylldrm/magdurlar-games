import { Link } from "react-router";
import { cn } from "@/lib/cn.ts";

/**
 * Brand mark: a tile bearing an "M" whose two legs are the posts of a table and whose diamond pip is a card suit. Drawn on a 48-unit grid. public/favicon.svg is the same drawing with literal Midnight colours.
 */
export function BrandMark({ className = "size-8", title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect x="2" y="2" width="44" height="44" rx="8" className="fill-accent" />
      <path
        d="M12.5 35V17.5l11.5 11 11.5-11V35"
        className="fill-none stroke-canvas"
        strokeWidth="5"
        strokeLinejoin="miter"
        strokeLinecap="butt"
      />
      <path d="M24 7.5 28.2 12 24 16.5 19.8 12Z" className="fill-canvas" />
    </svg>
  );
}

/** Wordmark: Roboto Slab at 900 for the name, 500 for the descriptor. */
export function Wordmark({ className, withGames = false }: { className?: string; withGames?: boolean }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 leading-none text-fg", className)}>
      <span className="font-black tracking-tight">Mağdurlar</span>
      {withGames ? <span className="font-medium text-muted">Games</span> : null}
    </span>
  );
}

export function Brand({ withGames = false, className }: { withGames?: boolean; className?: string }) {
  return (
    <Link
      to="/"
      className={cn("flex items-center gap-2.5 rounded-md text-fg", className)}
      aria-label="Mağdurlar Games, ana sayfa"
    >
      <BrandMark />
      <Wordmark className="text-xl" withGames={withGames} />
    </Link>
  );
}
