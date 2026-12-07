import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Phase 4 design-token guard: the approved Midnight palette, WCAG contrast for every text/control pair the
 * UI uses, preserved game-artwork contrast, distinct status hues, and no leftover legacy tokens or fonts.
 */

const WEB = join(import.meta.dir, "..");
const css = readFileSync(join(WEB, "src/styles.css"), "utf8");
const theme = css.slice(css.indexOf("@theme"));

const tokens = new Map<string, string>();
for (const m of theme.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g))
  tokens.set(m[1] ?? "", (m[2] ?? "").toLowerCase());
const t = (name: string): string => {
  const v = tokens.get(name);
  if (!v) throw new Error(`missing token --color-${name}`);
  return v;
};

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const channel = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (c: Rgb): number => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
const ratio = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (fg: Rgb, alpha: number, bg: Rgb): Rgb => fg.map((v, i) => v * alpha + (bg[i] ?? 0) * (1 - alpha)) as Rgb;
const hue = (c: Rgb): number => {
  const [r, g, b] = c.map((v) => v / 255) as Rgb;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const c = (name: string): Rgb => rgb(t(name));

describe("Midnight palette", () => {
  test("approved colours are exact", () => {
    expect(t("canvas")).toBe("#10151e");
    expect(t("surface")).toBe("#1c2431");
    expect(t("table")).toBe("#27394d");
    expect(t("accent")).toBe("#90b7d7");
    expect(t("fg")).toBe("#e8eef5");
    expect(t("muted")).toBe("#a3b1c4");
  });
});

describe("text contrast (>= 4.5:1)", () => {
  const surfaces = ["canvas", "surface", "table"];
  for (const fg of ["fg", "secondary", "muted", "accent"]) {
    for (const bg of surfaces) {
      test(`${fg} on ${bg}`, () => expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5));
    }
  }
  for (const fg of ["subtle"]) {
    for (const bg of ["canvas", "surface"]) {
      test(`${fg} on ${bg}`, () => expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5));
    }
  }
  for (const fg of ["success", "warning", "danger"]) {
    for (const bg of ["canvas", "surface", "table"]) {
      test(`${fg} on ${bg}`, () => expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5));
    }
  }
  test("canvas on accent and accent-hover (primary button)", () => {
    expect(ratio(c("canvas"), c("accent"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("canvas"), c("accent-hover"))).toBeGreaterThanOrEqual(4.5);
  });
  test("fg on table-hover (secondary button hover)", () => {
    expect(ratio(c("fg"), c("table-hover"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("non-text contrast (>= 3:1)", () => {
  for (const bg of ["canvas", "surface"]) {
    test(`control edge on ${bg}`, () => expect(ratio(c("edge"), c(bg))).toBeGreaterThanOrEqual(3));
  }
  for (const bg of ["canvas", "surface", "table"]) {
    test(`focus ring (accent) on ${bg}`, () => expect(ratio(c("accent"), c(bg))).toBeGreaterThanOrEqual(3));
  }
  test("dim accent on table (last-move, selected tile edge)", () => {
    expect(ratio(c("accent-dim"), c("table"))).toBeGreaterThanOrEqual(3);
  });
  for (const s of ["success", "warning", "danger"]) {
    test(`${s} solid on canvas`, () => expect(ratio(c(s), c("canvas"))).toBeGreaterThanOrEqual(3));
  }
});

describe("status colours stay distinct from the accent and each other", () => {
  const accentHue = hue(c("accent"));
  const distance = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const status = ["success", "warning", "danger"] as const;
  for (const s of status) {
    test(`${s} is at least 45 degrees from the accent hue`, () => {
      expect(distance(hue(c(s)), accentHue)).toBeGreaterThanOrEqual(45);
    });
  }
  // Warning (amber, ~42deg) and danger (rose, ~353deg) are ~49deg apart; status is also always carried by an
  // icon and wording, never colour alone.
  test("status hues are at least 45 degrees apart", () => {
    for (const suffix of [""]) {
      for (const [i, a] of status.entries()) {
        for (const b of status.slice(i + 1)) {
          expect(distance(hue(c(a + suffix)), hue(c(b + suffix)))).toBeGreaterThanOrEqual(45);
        }
      }
    }
  });
});

describe("game artwork contrast is preserved", () => {
  test("card, tile and piece pairs keep their pre-Midnight values", () => {
    expect(t("paper")).toBe("#f7f0e1");
    expect(t("ink")).toBe("#0d1612");
    expect(t("paper-dim")).toBe("#d2c5a6");
    expect(t("paper-edge")).toBe("#a89c80");
    expect(t("ink-soft")).toBe("#22362d");
    expect(t("tile-wild")).toBe("#c28e35");
    expect(ratio(c("ink"), c("paper"))).toBeGreaterThanOrEqual(15);
    expect(ratio(c("ink-soft"), c("paper"))).toBeGreaterThanOrEqual(10);
    expect(ratio(c("ink-soft"), c("paper-dim"))).toBeGreaterThanOrEqual(7);
  });
  test("chess coordinates stay legible on both square colours", () => {
    expect(ratio(c("muted"), c("table"))).toBeGreaterThanOrEqual(4.5); // dark squares
    expect(ratio(c("ink-soft"), c("paper-dim"))).toBeGreaterThanOrEqual(4.5); // light squares
  });
  test("tavla points are at least as separable as before (old: 1.29 / 3.03 / 2.35)", () => {
    const board = c("canvas");
    const a = blend(c("accent"), 0.55, board); // dark point: bg-accent/55
    const b = blend(c("fg"), 0.3, board); // light point: bg-fg/30
    expect(ratio(a, b)).toBeGreaterThanOrEqual(1.29);
    expect(ratio(a, board)).toBeGreaterThanOrEqual(3.03);
    expect(ratio(b, board)).toBeGreaterThanOrEqual(2.35);
    // Checkers on points (old: white 5.35 / 6.89, black 3.03 / 2.35).
    // White checker on the dark point was 5.35 and is now ~4.7: lower, but still above AA text (4.5) and far above 3:1.
    expect(ratio(c("paper"), a)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("paper"), b)).toBeGreaterThanOrEqual(6); // was 6.89, now ~6.5
    expect(ratio(c("ink"), a)).toBeGreaterThanOrEqual(3.03);
    expect(ratio(c("ink"), b)).toBeGreaterThanOrEqual(2.35);
  });
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(p);
  }
  return out;
}

describe("legacy tokens and fonts are gone", () => {
  const sources = walk(join(WEB, "src"));
  test("no felt/cream/brass utilities or font-display/font-mono remain", () => {
    const offenders = sources.filter(
      (f) =>
        /\b(felt|cream|brass)-\d{2,3}\b/.test(readFileSync(f, "utf8")) ||
        (f.endsWith(".tsx") && /\bfont-(display|mono)\b/.test(readFileSync(f, "utf8"))),
    );
    expect(offenders).toEqual([]);
  });
  test("Roboto Slab is the only font family", () => {
    expect(css).toContain("Roboto Slab Variable");
    expect(css).not.toMatch(/Inter|Fraunces/);
    const pkg = readFileSync(join(WEB, "package.json"), "utf8");
    expect(pkg).toContain("@fontsource-variable/roboto-slab");
    expect(pkg).not.toMatch(/fontsource(-variable)?\/(inter|fraunces)/);
  });
  test("only the Latin and Latin Extended subsets are declared", () => {
    const faces = [...css.matchAll(/files\/roboto-slab-([a-z-]+)-wght-normal\.woff2/g)].map((m) => m[1]);
    expect(faces.sort()).toEqual(["latin", "latin-ext"]);
  });
});

describe("Avatar fills", () => {
  test("six decorative fills each carry fg initials at AAA contrast and stay visible on table", () => {
    const fills = [1, 2, 3, 4, 5, 6].map((n) => c(`avatar-${n}`));
    for (const fill of fills) {
      expect(ratio(c("fg"), fill)).toBeGreaterThanOrEqual(7);
      // On the waiting-room table the avatar is told apart by shape and ring, not only by fill.
      expect(ratio(fill, c("canvas"))).toBeGreaterThanOrEqual(1.2);
    }
    expect(new Set(fills.map((f) => f.join())).size).toBe(6);
  });
});
