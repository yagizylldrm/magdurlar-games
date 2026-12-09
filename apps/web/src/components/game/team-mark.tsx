import { useT } from "@/i18n/index.ts";
/** Team 1 draws a square, team 2 a diamond: the pair is recognisable without colour. */
export function TeamMark({ team }: { team: number }) {
  const t = useT().room.seat;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-secondary">
      <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
        {team === 0 ? (
          <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" className="fill-accent" />
        ) : (
          <path d="M6 1 11 6 6 11 1 6Z" className="fill-none stroke-accent" strokeWidth="1.8" />
        )}
      </svg>
      {t.team(team + 1)}
    </span>
  );
}
