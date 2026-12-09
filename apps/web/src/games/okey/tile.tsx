import { isFalseJoker, isWild, type TileFace, tileFace } from "@magdurlar/shared/games/okey";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";

// Tile faces are game artwork: ink colours are fixed and independent of the theme tokens, and each colour
// also has its own shape so the four colours never rely on hue alone.
const COLOR_TEXT = ["text-amber-700", "text-sky-700", "text-neutral-900", "text-red-700"] as const;

/** Colour mark: circle, triangle, square, diamond for Sarı, Mavi, Siyah, Kırmızı. */
function ColorMark({ color }: { color: number }) {
  return (
    <svg viewBox="0 0 12 12" className="w-[34%]" fill="currentColor" aria-hidden="true">
      {color === 0 ? <circle cx="6" cy="6" r="5" /> : null}
      {color === 1 ? <path d="M6 1 11.5 11H.5Z" /> : null}
      {color === 2 ? <rect x="1" y="1" width="10" height="10" rx="1" /> : null}
      {color === 3 ? <path d="M6 .5 11.5 6 6 11.5.5 6Z" /> : null}
    </svg>
  );
}

function Star({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={className} fill="currentColor" aria-hidden="true">
      <path d="m6 .6 1.5 3.4 3.7.3-2.8 2.4.9 3.6L6 8.4 2.7 10.3l.9-3.6L.8 4.3 4.5 4Z" />
    </svg>
  );
}

/**
 * A tile drawn in CSS. Width comes from the caller (`className`); height follows from the aspect ratio and the
 * face scales with the tile through container units, so one component serves the rack, piles and melds.
 */
export function TileFaceView({
  id,
  okey,
  className,
  labelled = false,
}: {
  id: number;
  okey: TileFace;
  className?: string;
  /** Spell out "SAHTE" / "FAKE" under the joker mark (only legible on large tiles). */
  labelled?: boolean;
}) {
  const fake = useT().okey.tile.fake;
  const face = tileFace(id);
  const wild = isWild(id, okey);
  const falseJoker = isFalseJoker(id);
  return (
    <span
      style={{ containerType: "inline-size" }}
      className={cn(
        "relative inline-flex aspect-[5/7] shrink-0 select-none flex-col items-center justify-center rounded-[14%] border border-b-[3px] font-bold leading-none shadow-sm",
        falseJoker
          ? "border-paper-edge border-b-paper-edge bg-paper-dim"
          : wild
            ? "border-tile-wild border-b-tile-wild bg-paper ring-2 ring-tile-wild"
            : "border-paper-dim border-b-paper-edge bg-paper",
        className,
      )}
    >
      {falseJoker ? (
        <span aria-hidden="true" className="flex flex-col items-center gap-[6%] text-ink-soft">
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="w-[52cqw]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <circle cx="8" cy="8" r="6.2" />
            <path d="M8 3.4v9.2M3.4 8h9.2M4.8 4.8l6.4 6.4M11.2 4.8l-6.4 6.4" />
          </svg>
          {labelled ? (
            <span className="tracking-wide" style={{ fontSize: "17cqw" }}>
              {fake}
            </span>
          ) : null}
        </span>
      ) : (
        <>
          <span
            aria-hidden="true"
            className={cn("tabular-nums", face ? COLOR_TEXT[face.color] : "text-ink-soft")}
            style={{ fontSize: "56cqw" }}
          >
            {face?.n ?? "?"}
          </span>
          <span
            aria-hidden="true"
            className={cn("mt-[8%] flex justify-center", wild ? "text-tile-wild" : face ? COLOR_TEXT[face.color] : "")}
          >
            {wild ? <Star className="w-[34cqw]" /> : face ? <ColorMark color={face.color} /> : null}
          </span>
        </>
      )}
    </span>
  );
}

/** Face-down tile. */
export function TileBack({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <span
      aria-hidden="true"
      style={style}
      className={cn(
        "inline-block aspect-[5/7] shrink-0 rounded-[14%] border border-b-[3px] border-paper-edge bg-paper-dim shadow-sm",
        className,
      )}
    >
      <span className="m-[18%] block h-[64%] rounded-[20%] border border-paper-edge" />
    </span>
  );
}

/** Face-down stack that grows with the number of tiles left. */
export function TileStack({ count, className }: { count: number; className?: string }) {
  const layers = count <= 0 ? 0 : count < 8 ? 1 : count < 30 ? 2 : 3;
  return (
    <span className={cn("relative inline-block", className)} aria-hidden="true">
      {layers === 0 ? (
        <span className="block aspect-[5/7] rounded-[14%] border border-dashed border-edge" />
      ) : (
        Array.from({ length: layers }, (_, i) => (
          <TileBack
            // biome-ignore lint/suspicious/noArrayIndexKey: layers are positional
            key={i}
            className={cn("w-full", i === 0 ? "relative" : "absolute top-0 left-0")}
            // Older layers peek out above and to the side, like a stack of tiles seen from the front.
            style={i === 0 ? undefined : { transform: `translate(${i * 3}px, ${-i * 3}px)` }}
          />
        ))
      )}
    </span>
  );
}
