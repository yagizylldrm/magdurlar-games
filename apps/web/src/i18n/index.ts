import { useMemo, useSyncExternalStore } from "react";
import { prefsStore } from "@/lib/prefs.ts";
import { INTL_TAG, type Locale } from "./locale.ts";
import { MESSAGES, type Messages } from "./messages/index.ts";

export type { Locale } from "./locale.ts";
export { LOCALE_NAME, LOCALES } from "./locale.ts";
export type { Messages } from "./messages/index.ts";

/** The language in effect now: the saved choice, else the derived default. */
export function currentLocale(): Locale {
  return prefsStore.language();
}

/** Messages in the current language. For code outside React (error mapping, event text); components use `useT`. */
export function msg(): Messages {
  return MESSAGES[currentLocale()];
}

export function setLocale(locale: Locale): void {
  prefsStore.set({ language: locale });
}

export function useLocale(): Locale {
  return useSyncExternalStore(prefsStore.subscribe, prefsStore.language, () => "tr" as const);
}

/** Messages in the current language; re-renders the component when the language changes. */
export function useT(): Messages {
  return MESSAGES[useLocale()];
}

export interface Format {
  locale: Locale;
  date(value: Date | string | number, options?: Intl.DateTimeFormatOptions): string;
  time(value: Date | string | number, options?: Intl.DateTimeFormatOptions): string;
  dateTime(value: Date | string | number): string;
  number(value: number, options?: Intl.NumberFormatOptions): string;
}

/** Locale-aware formatting through Intl. */
export function formatterFor(locale: Locale): Format {
  const tag = INTL_TAG[locale];
  const asDate = (v: Date | string | number) => (v instanceof Date ? v : new Date(v));
  return {
    locale,
    date: (v, o = { dateStyle: "long" }) => new Intl.DateTimeFormat(tag, o).format(asDate(v)),
    time: (v, o = { hour: "2-digit", minute: "2-digit" }) => new Intl.DateTimeFormat(tag, o).format(asDate(v)),
    dateTime: (v) => new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(asDate(v)),
    number: (v, o) => new Intl.NumberFormat(tag, o).format(v),
  };
}

export function useFormat(): Format {
  const locale = useLocale();
  return useMemo(() => formatterFor(locale), [locale]);
}

// The document language follows the interface language (also for screen readers and hyphenation).
if (typeof document !== "undefined") {
  const apply = () => {
    document.documentElement.lang = currentLocale();
  };
  apply();
  prefsStore.subscribe(apply);
}
