import { currentLocale } from "@/i18n/index.ts";
import { INTL_TAG } from "@/i18n/locale.ts";

/** Initials for a display name: first letters of up to two words, upper-cased by the current language (Turkish dotted/dotless i). */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = words[0] ?? "?";
  const letters =
    words.length > 1 ? [Array.from(first)[0], Array.from(words[1] ?? "")[0]] : Array.from(first).slice(0, 2);
  return letters.join("").toLocaleUpperCase(INTL_TAG[currentLocale()]);
}
