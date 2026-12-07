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
