import type { Locale } from "./locale.ts";

/** A message is a string or a function from typed parameters to a string. Functions carry plurals and values. */
export type Message = string | ((...args: never[]) => string);
export type Tree = { readonly [key: string]: Message | readonly string[] | Tree };

/** The shape of a tree with literal strings widened, so every language must supply the same keys and parameters. */
export type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : T extends readonly string[]
      ? readonly string[]
      : { -readonly [K in keyof T]: Widen<T[K]> };

/**
 * Declares one group of messages. Turkish is the source (its literal shape is the contract); every other
 * language is checked against it at compile time: a missing key, an extra key or a different parameter list
 * is a type error. Translations are plain text: no markup is interpolated anywhere.
 */
export function define<T extends Tree>(
  messages: { tr: T } & Record<Exclude<Locale, "tr">, Widen<T>>,
): {
  readonly [L in Locale]: Widen<T>;
} {
  return messages as unknown as { readonly [L in Locale]: Widen<T> };
}

/** Plural form for a count in the given language (CLDR rules through Intl.PluralRules). */
export function plural(locale: Locale, count: number, forms: { one: string; other: string }): string {
  return new Intl.PluralRules(locale).select(count) === "one" ? forms.one : forms.other;
}
