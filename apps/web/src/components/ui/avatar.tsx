import { cn } from "@/lib/cn.ts";

/** Initials for a display name: first letters of up to two words, Turkish-aware upper-casing. */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = words[0] ?? "?";
  const letters =
    words.length > 1 ? [Array.from(first)[0], Array.from(words[1] ?? "")[0]] : Array.from(first).slice(0, 2);
  return letters.join("").toLocaleUpperCase("tr-TR");
}

/** Six fixed hue pairs on the Midnight scale; picked by a stable hash so a player keeps their colour. */
const TONES = [
  "bg-avatar-1 text-fg",
  "bg-avatar-2 text-fg",
  "bg-avatar-3 text-fg",
  "bg-avatar-4 text-fg",
  "bg-avatar-5 text-fg",
  "bg-avatar-6 text-fg",
] as const;

function tone(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return TONES[h % TONES.length] ?? TONES[0];
}

const SIZES = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-14 text-lg" } as const;

/** Rounded-square initials avatar. Decorative by default: the name is always written next to it. */
export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-lg font-semibold tracking-tight",
        SIZES[size],
        tone(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
