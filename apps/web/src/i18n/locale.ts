/** Supported interface languages. Adding one: extend this list, then add the language to every message file. */
export const LOCALES = ["tr", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** BCP 47 tags handed to Intl. English uses the British conventions (day-month order, 24-hour clock). */
export const INTL_TAG: Record<Locale, string> = { tr: "tr-TR", en: "en-GB" };

/** Name of each language in itself, for the selector. Never translated. */
export const LOCALE_NAME: Record<Locale, string> = { tr: "Türkçe", en: "English" };

export const FALLBACK_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** The first supported language among the browser's preferences, matched by primary subtag; null if none. */
export function matchBrowserLanguage(languages: readonly string[]): Locale | null {
  for (const tag of languages) {
    if (typeof tag !== "string") continue;
    const primary = tag.toLowerCase().split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return null;
}

/**
 * The language used when no explicit choice was saved.
 * - A browser that already has a saved preferences record from before language support is an existing
 *   installation: it keeps Turkish, the only language it ever saw.
 * - Otherwise the browser's language, and English when it is not supported.
 */
export function defaultLocale(input: { hadPreferencesRecord: boolean; browserLanguages: readonly string[] }): Locale {
  if (input.hadPreferencesRecord) return "tr";
  return matchBrowserLanguage(input.browserLanguages) ?? FALLBACK_LOCALE;
}
