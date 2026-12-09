import { describe, expect, test } from "bun:test";
import { ERROR_CODES, PRIVACY_CONTACT } from "@magdurlar/shared";
import { plural } from "../src/i18n/define.ts";
import { formatterFor } from "../src/i18n/index.ts";
import { defaultLocale, FALLBACK_LOCALE, isLocale, LOCALES, matchBrowserLanguage } from "../src/i18n/locale.ts";
import { MESSAGES } from "../src/i18n/messages/index.ts";
import { createPrefsStore, PREFS_KEY } from "../src/lib/prefs.ts";

type Leaf = { path: string; value: unknown };

/** Every leaf (string, function or string array) of a message tree with its dotted path. */
function leaves(node: unknown, path = ""): Leaf[] {
  if (typeof node === "string" || typeof node === "function" || Array.isArray(node)) return [{ path, value: node }];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [];
}

/** Segments named `...Before` / `...After` may be empty: the text around a link inside one sentence. */
const EMPTY_ON_PURPOSE = { has: (path: string) => /(Before|After)$/.test(path) };

const TR = leaves(MESSAGES.tr);
const EN = leaves(MESSAGES.en);
const enByPath = new Map(EN.map((l) => [l.path, l.value]));

/** Sample arguments: numbers read well in every template and work as names, counts and places. */
function sample(fn: (...args: never[]) => string): string {
  const args = Array.from({ length: fn.length }, () => 3);
  return (fn as (...a: unknown[]) => string)(...args);
}

describe("message dictionaries", () => {
  test("both languages have exactly the same keys", () => {
    const tr = new Set(TR.map((l) => l.path));
    const en = new Set(EN.map((l) => l.path));
    expect([...tr].filter((p) => !en.has(p))).toEqual([]);
    expect([...en].filter((p) => !tr.has(p))).toEqual([]);
  });

  test("a key has the same kind in both languages, and functions the same number of parameters", () => {
    for (const { path, value } of TR) {
      const other = enByPath.get(path);
      expect(Array.isArray(value), path).toBe(Array.isArray(other));
      expect(typeof value, path).toBe(typeof other);
      if (typeof value === "function" && typeof other === "function") expect(other.length, path).toBe(value.length);
      if (Array.isArray(value) && Array.isArray(other)) expect(other.length, path).toBe(value.length);
    }
  });

  test("functions return text without leftovers; plain strings are not empty and carry no markup", () => {
    for (const locale of LOCALES) {
      for (const { path, value } of leaves(MESSAGES[locale])) {
        const texts =
          typeof value === "function"
            ? [sample(value as (...a: never[]) => string)]
            : Array.isArray(value)
              ? (value as string[])
              : [value as string];
        for (const text of texts) {
          expect(typeof text, `${locale}.${path}`).toBe("string");
          // A few segments are empty on purpose: the text that comes before a link or after it in a sentence.
          if (!EMPTY_ON_PURPOSE.has(path)) expect(text.trim().length, `${locale}.${path}`).toBeGreaterThan(0);
          expect(text, `${locale}.${path}`).not.toMatch(/undefined|\[object|\$\{|<\/?[a-z]/i);
          expect(text, `${locale}.${path}`).not.toMatch(/\bNaN\b/);
        }
      }
    }
  });

  test("an English text equal to its Turkish source is a proper name, a technical term or a symbol", () => {
    // Explicit exceptions: brand and traditional game names, codes and symbols that are not translated.
    const allowed = new Set([
      PRIVACY_CONTACT, // an address
      "Okey",
      "Okey:",
      "101 Okey",
      "Pişti",
      "Mağdurlar Games",
      "TR",
      "EN",
      "–",
      "·",
      "✕",
    ]);
    const same = TR.filter(({ path, value }) => {
      const other = enByPath.get(path);
      if (typeof value === "string" && typeof other === "string") {
        return value === other && !allowed.has(value) && !/^[\d\s.,:/–·-]*$/.test(value);
      }
      if (Array.isArray(value) && Array.isArray(other))
        return value.length > 0 && value.every((v, i) => v === other[i]);
      return false;
    }).map((l) => l.path);
    expect(same).toEqual([]);
  });

  test("every error code has its own message in both languages", () => {
    for (const locale of LOCALES) {
      const errors = MESSAGES[locale].app.errors as Record<string, unknown>;
      for (const code of ERROR_CODES) expect(typeof errors[code], `${locale}:${code}`).toBe("string");
    }
  });
});

describe("plural forms", () => {
  test("English chooses one for 1 and other otherwise", () => {
    const f = { one: "tile", other: "tiles" };
    expect(plural("en", 1, f)).toBe("tile");
    expect(plural("en", 0, f)).toBe("tiles");
    expect(plural("en", 2, f)).toBe("tiles");
  });

  test("Turkish rules come from Intl", () => {
    const f = { one: "taş", other: "taş" };
    expect(plural("tr", 1, f)).toBe("taş");
  });

  test("English message functions pluralise", () => {
    expect(MESSAGES.en.okey.tileCount(1)).toBe("1 tile");
    expect(MESSAGES.en.okey.tileCount(14)).toBe("14 tiles");
    expect(MESSAGES.en.tavla.status.diceLeft(1)).toContain("1 die");
    expect(MESSAGES.en.tavla.status.diceLeft(2)).toContain("2 dice");
  });
});

describe("language choice", () => {
  test("matches the browser's language by primary subtag, in order", () => {
    expect(matchBrowserLanguage(["tr-TR", "en-US"])).toBe("tr");
    expect(matchBrowserLanguage(["de-DE", "en-GB"])).toBe("en");
    expect(matchBrowserLanguage(["EN"])).toBe("en");
    expect(matchBrowserLanguage(["de", "fr"])).toBeNull();
    expect(matchBrowserLanguage([])).toBeNull();
  });

  test("a first visit follows the browser; unsupported falls back to English", () => {
    expect(defaultLocale({ hadPreferencesRecord: false, browserLanguages: ["tr-TR"] })).toBe("tr");
    expect(defaultLocale({ hadPreferencesRecord: false, browserLanguages: ["en-US"] })).toBe("en");
    expect(defaultLocale({ hadPreferencesRecord: false, browserLanguages: ["ja"] })).toBe(FALLBACK_LOCALE);
    expect(FALLBACK_LOCALE).toBe("en");
  });

  test("an installation with an older saved record keeps Turkish", () => {
    expect(defaultLocale({ hadPreferencesRecord: true, browserLanguages: ["en-US"] })).toBe("tr");
  });

  test("isLocale accepts only supported languages", () => {
    expect(isLocale("tr")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});

function memoryStorage(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[PREFS_KEY, initial]]);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("language preference storage", () => {
  test("a saved choice wins over the browser", () => {
    const s = memoryStorage(JSON.stringify({ language: "en" }));
    expect(createPrefsStore(s, ["tr-TR"]).language()).toBe("en");
  });

  test("a record from before language support means Turkish", () => {
    const s = memoryStorage(JSON.stringify({ volume: 0.5 }));
    expect(createPrefsStore(s, ["en-US"]).language()).toBe("tr");
  });

  test("a first write pins the detected language and uses only the existing key", () => {
    const s = memoryStorage();
    const store = createPrefsStore(s, ["en-US"]);
    expect(store.language()).toBe("en");
    store.set({ volume: 0.3 });
    expect(JSON.parse(s.data.get(PREFS_KEY) ?? "{}").language).toBe("en");
    expect([...s.data.keys()]).toEqual([PREFS_KEY]);
    // The next load keeps English instead of treating the record as an old Turkish installation.
    expect(createPrefsStore(s, ["tr-TR"]).language()).toBe("en");
  });

  test("changing the language keeps the other preferences", () => {
    const s = memoryStorage(JSON.stringify({ language: "tr", volume: 0.25, confirmMoves: true }));
    const store = createPrefsStore(s, []);
    store.set({ language: "en" });
    const saved = JSON.parse(s.data.get(PREFS_KEY) ?? "{}");
    expect(saved).toMatchObject({ language: "en", volume: 0.25, confirmMoves: true });
  });

  test("an unsupported stored value is ignored", () => {
    const s = memoryStorage(JSON.stringify({ language: "xx" }));
    expect(createPrefsStore(s, ["en"]).language()).toBe("tr");
  });
});

describe("formatting", () => {
  const when = new Date(Date.UTC(2026, 2, 5, 14, 30));
  test("dates and numbers follow the language", () => {
    expect(formatterFor("tr").date(when, { dateStyle: "long", timeZone: "UTC" })).toContain("Mart");
    expect(formatterFor("en").date(when, { dateStyle: "long", timeZone: "UTC" })).toContain("March");
    expect(formatterFor("tr").number(1234.5)).toBe("1.234,5");
    expect(formatterFor("en").number(1234.5)).toBe("1,234.5");
  });
});

describe("how to play", () => {
  const ids = Object.keys(MESSAGES.en.app.games.names);

  test("every game has instructions in both languages", () => {
    expect(ids.sort()).toEqual(Object.keys(MESSAGES.tr.howto.games).sort());
    expect(ids.length).toBe(8);
    for (const locale of LOCALES) {
      const games = MESSAGES[locale].howto.games as unknown as Record<
        string,
        Record<string, string | readonly string[]>
      >;
      for (const id of ids) {
        const g = games[id];
        expect(g, `${locale}:${id}`).toBeDefined();
        for (const key of ["goal", "players", "turn", "rules", "scoring", "options", "controls"]) {
          const v = g?.[key];
          expect(v && v.length > 0, `${locale}:${id}:${key}`).toBe(true);
        }
      }
    }
  });
});
